"""Extract one person's motion from a video segment as a human BVH."""

import argparse
import base64
import json
from pathlib import Path
import re
import sys
import warnings

import numpy as np
from scipy.ndimage import gaussian_filter1d
from scipy.optimize import linear_sum_assignment
from scipy.spatial.transform import Rotation


def read_profile(path):
    hierarchy = path.read_text(encoding="utf-8-sig").split("MOTION", 1)[0].rstrip()
    tokens = iter(re.findall(r"[{}]|[^\s{}]+", hierarchy))
    names, parents, offsets = [], [], []

    def expect(expected):
        if next(tokens) != expected:
            raise ValueError("人体 BVH 模板格式无效")

    def node(parent):
        index = len(names)
        names.append(next(tokens))
        parents.append(parent)
        expect("{")
        expect("OFFSET")
        offsets.append([float(next(tokens)) for _ in range(3)])
        expect("CHANNELS")
        for _ in range(int(next(tokens))):
            next(tokens)
        for token in tokens:
            if token == "}":
                return
            if token == "JOINT":
                node(index)
            elif token == "End":
                expect("Site")
                expect("{")
                expect("OFFSET")
                for _ in range(3):
                    next(tokens)
                expect("}")

    expect("HIERARCHY")
    expect("ROOT")
    node(-1)
    if len(names) != 51 or names[0] != "Hips":
        raise ValueError("缺少 G1 Moves 人体骨架模板")
    return hierarchy, names, np.asarray(parents), np.asarray(offsets)


def unit(vector):
    length = np.linalg.norm(vector)
    return vector / length if length > 1e-6 else None


def aim(offset, direction):
    start = unit(offset)
    target = unit(direction)
    if start is None or target is None:
        return np.eye(3)
    axis = np.cross(start, target)
    sine = np.linalg.norm(axis)
    cosine = np.clip(start @ target, -1, 1)
    if sine > 1e-6:
        return Rotation.from_rotvec(axis / sine * np.arctan2(sine, cosine)).as_matrix()
    if cosine < 0:
        axis = unit(np.cross(start, np.eye(3)[np.argmin(np.abs(start))]))
        return Rotation.from_rotvec(axis * np.pi).as_matrix()
    return np.eye(3)


def fill_gaps(observations):
    indices = np.flatnonzero([sample is not None for sample in observations])
    if len(indices) < max(3, len(observations) * .65):
        raise ValueError("选段中没有持续检测到完整人体。请缩短选段，尽量让目标人物全身可见。")
    if np.max(np.diff(np.r_[-1, indices, len(observations)])) > max(5, len(observations) * .2):
        raise ValueError("选段有连续遮挡，请缩短选段或换用全身可见的视频。")
    samples = np.asarray([observations[index] for index in indices])
    flat = samples.reshape(len(samples), -1)
    filled = np.stack([np.interp(np.arange(len(observations)), indices, channel) for channel in flat.T], axis=1)
    return gaussian_filter1d(filled.reshape(len(observations), *samples.shape[1:]), .7, axis=0)


def pose_frames(args, num_poses, step=1):
    multi = num_poses > 1
    import cv2
    import mediapipe as mp

    options = mp.tasks.vision.PoseLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_buffer=args.model.read_bytes()),
        running_mode=mp.tasks.vision.RunningMode.IMAGE if multi else mp.tasks.vision.RunningMode.VIDEO,
        num_poses=num_poses,
        min_pose_detection_confidence=args.confidence,
        min_pose_presence_confidence=args.confidence,
        min_tracking_confidence=args.confidence,
    )
    source = cv2.VideoCapture(str(args.input))
    original_rate = source.get(cv2.CAP_PROP_FPS)
    original_length = source.get(cv2.CAP_PROP_FRAME_COUNT)
    if not source.isOpened() or original_rate <= 0 or original_length <= 0:
        source.release()
        raise ValueError("无法读取视频，请换用 MP4 或 WebM。")
    if args.start >= original_length / original_rate or args.end > original_length / original_rate + 1 / original_rate + .02:
        source.release()
        raise ValueError("所选时间超出原视频范围，请重新裁剪。")
    times = args.start + np.arange(max(1, round((args.end - args.start) * args.fps))) / args.fps
    try:
        with mp.tasks.vision.PoseLandmarker.create_from_options(options) as model:
            position, picture = -1, None
            first = int(times[0] * original_rate)
            if first > 0 and source.set(cv2.CAP_PROP_POS_FRAMES, first):
                position = first - 1
            for index in range(0, len(times), step):
                time = times[index]
                target = min(int(original_length) - 1, int(time * original_rate))
                while position < target:
                    valid, picture = source.read()
                    if not valid:
                        picture = None
                        break
                    position += 1
                if picture is None:
                    yield index, time, None, None
                    continue
                if args.crop:
                    left, top, right, bottom = args.crop
                    height, width = picture.shape[:2]
                    x, y = min(width - 1, round(left * width)), min(height - 1, round(top * height))
                    picture_for_model = picture[y:max(y + 1, round(bottom * height)), x:max(x + 1, round(right * width))]
                else:
                    picture_for_model = picture
                height, width = picture_for_model.shape[:2]
                if max(height, width) > 720:
                    picture_for_model = cv2.resize(picture_for_model, (round(width * 720 / max(height, width)), round(height * 720 / max(height, width))))
                frame = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(picture_for_model, cv2.COLOR_BGR2RGB))
                if multi:
                    result = model.detect(frame)
                    # Wide shots can leave small people below the detector's effective resolution.
                    if len(result.pose_landmarks) < 2 and picture_for_model.shape[1] >= picture_for_model.shape[0] * 1.55:
                        add_tiled_poses(model, picture_for_model, result, cv2, mp)
                else:
                    result = model.detect_for_video(frame, round(index * 1000 / args.fps))
                yield index, time, picture_for_model, result
    finally:
        source.release()


def add_tiled_poses(model, picture, result, cv2, mp):
    width = picture.shape[1]
    for start, end in ((0, round(.57 * width)), (round(.43 * width), width)):
        tile = np.ascontiguousarray(picture[:, start:end])
        frame = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(tile, cv2.COLOR_BGR2RGB))
        detected = model.detect(frame)
        for image, world in zip(detected.pose_landmarks, detected.pose_world_landmarks):
            for landmark in image:
                landmark.x = (landmark.x * (end - start) + start) / width
            pelvis = np.mean([(image[i].x, image[i].y) for i in (23, 24)], axis=0)
            if any(np.linalg.norm(pelvis - np.mean([(pose[i].x, pose[i].y) for i in (23, 24)], axis=0)) < .09
                   for pose in result.pose_landmarks):
                continue
            result.pose_landmarks.append(image)
            result.pose_world_landmarks.append(world)


ESSENTIAL = [11, 12, 23, 24, 25, 26, 27, 28]


def observation(image, world, aspect, confidence):
    if np.mean([image[i].visibility for i in ESSENTIAL]) < confidence:
        return None
    points = np.asarray([[p.x, -p.y, -p.z] for p in world])
    hips = np.mean([[image[i].x * aspect, -image[i].y] for i in (23, 24)], axis=0)
    shoulder = np.mean([[image[i].x * aspect, -image[i].y] for i in (11, 12)], axis=0)
    return points, np.r_[hips, np.linalg.norm(shoulder - hips)]


def extract(args):
    observations, screen = [], []
    for _, _, picture, result in pose_frames(args, 1):
        sample = None
        if result and result.pose_world_landmarks and result.pose_landmarks:
            h, w = picture.shape[:2]
            sample = observation(result.pose_landmarks[0], result.pose_world_landmarks[0], w / h, args.confidence)
        points, position = sample if sample is not None else (None, None)
        observations.append(points)
        screen.append(position)
    return fill_gaps(observations), fill_gaps(screen)


def detect_people(args):
    import cv2

    tracks, boxes = [], {}
    aspect = 1.0
    step = max(1, round(args.fps / 12))
    frame_count = max(1, round((args.end - args.start) * args.fps))
    for index, time, picture, result in pose_frames(args, 8, step):
        if result is None or not result.pose_landmarks:
            continue
        height, width = picture.shape[:2]
        aspect = width / height
        detections = []
        for image, world in zip(result.pose_landmarks, result.pose_world_landmarks):
            visible = [point for point in image if point.visibility >= .35]
            if len(visible) < 4:
                continue
            bounds = np.clip([min(p.x for p in visible) - .035, min(p.y for p in visible) - .035,
                              max(p.x for p in visible) + .035, max(p.y for p in visible) + .035], 0, 1)
            left, top, right, bottom = bounds
            if right - left < .02 or bottom - top < .05:
                continue
            center = np.array([(left + right) / 2, (top + bottom) / 2])
            x0, x1 = int(left * width), max(1, round(right * width))
            y0, y1 = int(top * height), max(1, round(bottom * height))
            # The torso area supplies a coarse appearance cue when tracks cross.
            x_margin = (x1 - x0) // 4
            outfit = picture[y0 + (y1-y0)//4:y0 + max(1, (y1-y0)*3//5), x0+x_margin:x1-x_margin]
            appearance = np.median(outfit.reshape(-1, 3), axis=0) / 255 if outfit.size else None
            sample = observation(image, world, width / height, args.confidence)
            quality = float(np.mean([image[i].visibility for i in ESSENTIAL]))
            detections.append((center, bounds, appearance, sample, quality, (x0, y0, x1, y1)))

        nearby = [track for track in tracks if index - track["last"] <= args.fps * 1.25]
        matches = {}
        if nearby and detections:
            costs = np.full((len(nearby), len(detections)), 100.0)
            for row, track in enumerate(nearby):
                gap = index - track["last"]
                predicted = track["center"] + track["velocity"] * min(gap, args.fps * .25)
                for column, (center, bounds, appearance, *_) in enumerate(detections):
                    scale = max(.08, bounds[3] - bounds[1], track["height"])
                    distance = np.linalg.norm(center - predicted) / scale
                    if distance > .60 + min(.35, gap / args.fps * .35):
                        continue
                    color_cost = np.linalg.norm(appearance - track["appearance"]) if appearance is not None and track["appearance"] is not None else 0
                    size_cost = abs(np.log(max(.05, bounds[3] - bounds[1]) / track["height"]))
                    costs[row, column] = distance + .72 * color_cost + .21 * size_cost
            rows, columns = linear_sum_assignment(costs)
            matches = {column: nearby[row] for row, column in zip(rows, columns) if costs[row, column] < 1.2}

        frame_boxes = []
        for column, (center, bounds, appearance, sample, quality, pixels) in enumerate(detections):
            track = matches.get(column)
            if track is None:
                track = {"id": len(tracks) + 1, "center": center, "velocity": np.zeros(2), "appearance": appearance,
                         "last": index, "height": bounds[3] - bounds[1], "first": float(time), "frames": [],
                         "points": [], "screen": [], "seen": 0, "quality": -1, "thumbnail": ""}
                tracks.append(track)
            gap = max(1, index - track["last"])
            track["velocity"] = .75 * track["velocity"] + .25 * (center - track["center"]) / gap
            track["center"], track["last"], track["height"] = center, index, bounds[3] - bounds[1]
            if appearance is not None:
                track["appearance"] = appearance if track["appearance"] is None else .9 * track["appearance"] + .1 * appearance
            track["seen"] += 1
            frame_boxes.append([track["id"], *[round(float(value), 4) for value in bounds]])
            if sample is not None:
                points, position = sample
                track["frames"].append(index)
                track["points"].append(points)
                track["screen"].append(position)
            if quality > track["quality"] + .08:
                track["quality"], track["sample_time"] = quality, float(time)
                x0, y0, x1, y1 = pixels
                thumb = picture[y0:y1, x0:x1]
                if thumb.size:
                    ratio = min(1, 144 / max(thumb.shape[:2]))
                    thumb = cv2.resize(thumb, (max(1, round(thumb.shape[1] * ratio)), max(1, round(thumb.shape[0] * ratio))))
                    ok, encoded = cv2.imencode(".jpg", thumb, [cv2.IMWRITE_JPEG_QUALITY, 80])
                    if ok:
                        track["thumbnail"] = "data:image/jpeg;base64," + base64.b64encode(encoded).decode("ascii")
        if frame_boxes:
            boxes[index] = frame_boxes

    people = []
    data = {"frame_count": np.array(frame_count), "step": np.array(step),
            "start": np.array(args.start), "aspect": np.array(aspect)}
    valid = set()
    for track in tracks:
        if track["seen"] < 2:
            continue
        key = track["id"]
        valid.add(key)
        people.append({"id": key, "number": len(people) + 1, "time": round(track["sample_time"], 3),
                       "thumbnail": track["thumbnail"]})
        data[f"i{key}"] = np.asarray(track["frames"], dtype=np.int32)
        data[f"p{key}"] = np.asarray(track["points"], dtype=np.float32)
        data[f"s{key}"] = np.asarray(track["screen"], dtype=np.float32)
    np.savez_compressed(args.output, **data)
    overlay = [[index, [box for box in sample if box[0] in valid]] for index, sample in boxes.items()]
    print(json.dumps({"people": people, "overlay": overlay, "fps": args.fps, "from": args.start}))


def selected_track(args):
    person = args.person
    with np.load(args.input, allow_pickle=False) as archive:
        step = int(archive["step"])
        aspect = float(archive["aspect"])
        start = float(archive["start"])
        indices = np.arange(0, int(archive["frame_count"]), step)
        sample_times = start + indices / args.fps
        first = int(np.searchsorted(sample_times, args.start - 1e-7))
        end = int(np.searchsorted(sample_times, args.end - 1e-7))
        sample_times = sample_times[first:end]
        points = [None] * len(sample_times)
        screen = [None] * len(sample_times)
        for index, pose, position in zip(archive[f"i{person}"], archive[f"p{person}"], archive[f"s{person}"]):
            sample = int(index) // step - first
            if not 0 <= sample < len(sample_times):
                continue
            if args.crop:
                left, top, right, bottom = args.crop
                if not (left <= position[0] / aspect <= right and top <= -position[1] <= bottom):
                    continue
            points[sample], screen[sample] = pose, position
        output_times = args.start + np.arange(max(1, round((args.end - args.start) * args.fps))) / args.fps

        def restore_rate(samples):
            filled = fill_gaps(samples)
            flat = filled.reshape(len(sample_times), -1)
            expanded = np.stack([np.interp(output_times, sample_times, column) for column in flat.T], axis=1)
            return expanded.reshape(len(output_times), *filled.shape[1:])

        return restore_rate(points), restore_rate(screen)


def to_bvh(points, screen, profile, fps, root_positions=None):
    hierarchy, names, parents, offsets = profile
    ids = {name: index for index, name in enumerate(names)}
    rest_up = unit(offsets[ids["Spine"]])
    rest_side = unit(offsets[ids["LeftUpLeg"]] - offsets[ids["RightUpLeg"]])
    rotations = np.broadcast_to(np.eye(3), (len(points), len(names), 3, 3)).copy()
    root = np.zeros((len(points), 3))
    scale = np.clip(.47 / max(.06, np.median(screen[:, 2])), .5, 4.0) if screen is not None else 0

    for frame_index, pose in enumerate(points):
        hips = (pose[23] + pose[24]) / 2
        shoulders = (pose[11] + pose[12]) / 2
        side, up = unit(pose[23] - pose[24]), unit(shoulders - hips)
        local = rotations[frame_index]
        if side is not None and up is not None:
            local[0] = Rotation.align_vectors([side, up], [rest_side, rest_up], weights=[2, 1])[0].as_matrix()
        target_rays = {
            "Neck": ("Head", pose[0] - shoulders),
        }
        for word, (shoulder, elbow, wrist, finger, hip, knee, ankle, toe) in {
            "Left": (11, 13, 15, 19, 23, 25, 27, 31),
            "Right": (12, 14, 16, 20, 24, 26, 28, 32),
        }.items():
            target_rays.update({
                word + "Shoulder": (word + "Arm", pose[shoulder] - shoulders),
                word + "Arm": (word + "ForeArm", pose[elbow] - pose[shoulder]),
                word + "ForeArm": (word + "Hand", pose[wrist] - pose[elbow]),
                word + "Hand": (word + "HandIndex1", pose[finger] - pose[wrist]),
                word + "UpLeg": (word + "Leg", pose[knee] - pose[hip]),
                word + "Leg": (word + "Foot", pose[ankle] - pose[knee]),
                word + "Foot": (word + "ToeBase", pose[toe] - pose[ankle]),
            })
        world = np.empty_like(local)
        positions = np.zeros((len(names), 3))
        world[0] = local[0]
        for index, name in enumerate(names[1:], 1):
            parent = parents[index]
            if name in target_rays:
                child, direction = target_rays[name]
                local[index] = aim(offsets[ids[child]], world[parent].T @ direction)
            world[index] = world[parent] @ local[index]
            positions[index] = positions[parent] + world[parent] @ offsets[index]
        feet = positions[[ids["LeftToeBase"], ids["RightToeBase"]], 1]
        if screen is not None:
            root[frame_index, 0] = (screen[frame_index, 0] - screen[0, 0]) * scale
            root[frame_index, 1] = -np.min(feet) + .025
    if root_positions is not None:
        root[:] = root_positions
    else:
        root[:, 1] = gaussian_filter1d(root[:, 1], 1.2)
    with warnings.catch_warnings():
        warnings.filterwarnings("ignore", message="Gimbal lock detected")
        euler = Rotation.from_matrix(rotations.reshape(-1, 3, 3)).as_euler("YXZ").reshape(len(points), -1)
    euler = np.rad2deg(np.unwrap(euler, axis=0))
    rows = np.column_stack((root - offsets[0], euler))
    return f"{hierarchy}\nMOTION\nFrames: {len(points)}\nFrame Time: {1 / fps:.9f}\n", rows


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--model", type=Path)
    parser.add_argument("--profile", type=Path)
    parser.add_argument("--from", dest="start", type=float)
    parser.add_argument("--to", dest="end", type=float)
    parser.add_argument("--fps", type=int, choices=(15, 24, 30), required=True)
    parser.add_argument("--confidence", type=float, default=.5)
    parser.add_argument("--find-people", action="store_true")
    parser.add_argument("--person", type=int)
    parser.add_argument("--crop", type=float, nargs=4, metavar=("LEFT", "TOP", "RIGHT", "BOTTOM"))
    args = parser.parse_args()
    try:
        if args.find_people:
            detect_people(args)
            return
        points, screen = selected_track(args) if args.person is not None else extract(args)
        header, rows = to_bvh(points, screen, read_profile(args.profile), args.fps)
        with args.output.open("w", encoding="utf-8") as output:
            output.write(header)
            np.savetxt(output, rows, fmt="%.6f")
    except ValueError as error:
        print(f"POSE: {error}", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
