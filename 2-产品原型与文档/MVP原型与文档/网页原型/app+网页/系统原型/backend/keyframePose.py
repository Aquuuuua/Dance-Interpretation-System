import argparse
import io
import json
import math
import sys
from pathlib import Path

import mediapipe as mp
import numpy as np
from PIL import Image, ImageOps, UnidentifiedImageError


def input_image():
    try:
        with Image.open(io.BytesIO(sys.stdin.buffer.read())) as source:
            if source.format not in {"PNG", "JPEG", "WEBP"}:
                raise ValueError("请使用 PNG、JPG 或 WebP 图片。")
            if source.width * source.height > 16_000_000:
                raise ValueError("图片尺寸过大，请缩小后重试。")
            corrected = ImageOps.exif_transpose(source)
            corrected.thumbnail((768, 768))
            return np.array(corrected.convert("RGB"))
    except (UnidentifiedImageError, OSError, Image.DecompressionBombError) as error:
        raise ValueError("无法读取图片，请换一张图。") from error


def serialize_joints(poses):
    if not poses:
        return []

    joints = []
    for point in poses[0]:
        values = (point.x, point.y, point.z, point.visibility)
        if all(value is not None and math.isfinite(value) for value in values):
            joints.append({"x": round(point.x, 5), "y": round(point.y, 5), "z": round(point.z, 5),
                           "visibility": round(point.visibility, 4)})
        else:
            joints.append(None)
    return joints


def detect_pose(pixels, model):
    options = mp.tasks.vision.PoseLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_buffer=model.read_bytes()),
        running_mode=mp.tasks.vision.RunningMode.IMAGE,
        num_poses=1,
        min_pose_detection_confidence=.35,
        min_pose_presence_confidence=.35,
    )
    with mp.tasks.vision.PoseLandmarker.create_from_options(options) as detector:
        result = detector.detect(mp.Image(image_format=mp.ImageFormat.SRGB, data=pixels))

    height, width = pixels.shape[:2]
    return {
        "width": width, "height": height,
        "joints": serialize_joints(result.pose_landmarks),
        "worldJoints": serialize_joints(result.pose_world_landmarks),
    }


def main():
    parser = argparse.ArgumentParser(description="Extract joint positions from a keyframe image.")
    parser.add_argument("--model", type=Path, required=True)
    args = parser.parse_args()
    try:
        result = detect_pose(input_image(), args.model)
        print(json.dumps(result, ensure_ascii=False, allow_nan=False))
    except ValueError as error:
        print(json.dumps({"error": str(error)}, ensure_ascii=False))


if __name__ == "__main__":
    main()
