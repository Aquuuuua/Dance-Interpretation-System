"""Linux GPU workers for Kimodo (including GEM-X keyframes) and InfiniteDance."""

import hmac
import io
import json
import os
from pathlib import Path
import shutil
import subprocess
import tempfile

from fastapi import FastAPI, File, Form, Header, UploadFile
from fastapi.responses import JSONResponse
import numpy as np

from videoPose import read_profile, to_bvh


app = FastAPI()
ROOT = Path(os.environ.get("MOTION_CODE_DIR", ".")).resolve()
STYLES = {"Popular", "Ballet", "Latin", "Modern", "Folk", "Classic"}
MUSIC_MAX_SECONDS = 600


def execute(args, cwd, env=None, timeout=780):
    subprocess.run([str(arg) for arg in args], cwd=cwd, env=env, timeout=timeout, check=True)


def required_resource(name):
    value = os.environ.get(name)
    if not value:
        raise ValueError(f"模型主机缺少配置 {name}")
    path = Path(value).resolve()
    if not path.exists():
        raise ValueError(f"模型主机上的 {name} 不可用")
    return path


def authorized(header):
    token = os.environ.get("MOTION_WORKER_TOKEN", "")
    return not token or hmac.compare_digest(header or "", "Bearer " + token)


def load_input(raw, expected_source):
    data = json.loads(raw)
    maximum = MUSIC_MAX_SECONDS if expected_source == "music" else 10
    if data.get("model") != expected_source or not 1 <= float(data.get("duration", 0)) <= maximum:
        raise ValueError("生成方式或时长无效")
    return data


def clip_text(data):
    common = data.get("prompt", "").replace(".", "，").strip()
    base = common or "Continue the movement naturally."
    base = base.replace(".", "")
    duration = float(data["duration"])
    sections, last = [], 0
    for segment in sorted(data.get("textSegments", []), key=lambda part: part["start"]):
        start, end = float(segment["start"]), float(segment["end"])
        if not last <= start < end <= duration or end - start < .1:
            raise ValueError("文字动作时间段无效")
        if start > last:
            sections.append((base, start - last))
        description = segment["text"].replace(".", "，").strip()
        sections.append((f"{description}，{common}" if common else description, end - start))
        last = end
    if last < duration:
        sections.append((base, duration - last))
    if any(span < 1 / 30 for _, span in sections):
        raise ValueError("Kimodo 需要每个动作段至少包含一帧，请合并过短的片段")
    return ". ".join(text or base for text, _ in sections), " ".join(str(span) for _, span in sections)


def photo_constraints(inputs, images, work, project, duration):
    if len(inputs) != len(images) or len(images) > 8:
        raise ValueError("关键帧图片与时间列表不一致")
    if not images:
        return None
    infer = os.environ.get("MOTION_GEM_INFER", "gem-infer")
    convert = os.environ.get("MOTION_GEM_CONVERT", "gem-convert-pose")
    checkout = project / "GEM-X_lbq"
    assets = required_resource("MOTION_GEM_SOMA_ASSETS")
    detector = required_resource("MOTION_GEM_DETECTOR")
    checkpoint = required_resource("MOTION_GEM_BODY_CHECKPOINT")
    constraints = []
    for i, (metadata, image) in enumerate(zip(inputs, images, strict=True)):
        moment = float(metadata["time"])
        if not 0 <= moment <= duration:
            raise ValueError("关键帧须在动作时长内")
        suffix = Path(image.filename or "").suffix.lower()
        if suffix not in {".jpg", ".jpeg", ".png", ".webp"}:
            suffix = ".jpg"
        source, pose, target = work / f"image{i}{suffix}", work / f"photo{i}.pt", work / f"constraints{i}.json"
        with source.open("wb") as output:
            shutil.copyfileobj(image.file, output)
        execute([infer, "pose-image", "--task", "body", "--input", source, "--release", "body", "--checkpoint", checkpoint,
                 "--body-detector", detector, "--soma-assets", assets, "--device", "cuda", "--output", pose], checkout)
        execute([convert, "--target", "soma", "--input", pose, "--kimodo-root", project, "--soma-assets", assets,
                 "--frame-index", min(round(moment * 30), max(0, int(duration * 30) - 1)), "--output", target], checkout)
        constraints.extend(json.loads(target.read_text(encoding="utf8")))
    result = work / "constraints.json"
    result.write_text(json.dumps(constraints), encoding="utf8")
    return result


def generate_text(data, images, work):
    project = (ROOT / "Kimodo-BDCA-1109/repo").resolve()
    executable = os.environ.get("MOTION_KIMODO_PYTHON", "python")
    count = int(data.get("count", 1))
    if not 1 <= count <= 4:
        raise ValueError("候选数量须为 1–4")
    prompt, durations = clip_text(data)
    parameters = data.get("parameters", {})
    seed = parameters.get("seed")
    diffusion_steps = parameters.get("diffusionSteps", 100)
    if not isinstance(diffusion_steps, int) or not 1 <= diffusion_steps <= 200:
        raise ValueError("推理步数须为 1–200")
    if seed not in (None, "") and (not isinstance(seed, int) or not 0 <= seed <= 4294967295):
        raise ValueError("随机种子超出范围")
    constraints = photo_constraints(data.get("keyframes", []), images, work, project, float(data["duration"]))
    stem = work / "candidate"
    command = [executable, "-m", "kimodo.scripts.generate", "--model", "Kimodo-SOMA-RP-v1.2",
               "--duration", durations, "--num_samples", count, "--output", stem, "--bvh", "--bvh_standard_tpose"]
    command += ["--diffusion_steps", diffusion_steps]
    if constraints:
        command += ["--constraints", constraints]
    if seed not in (None, ""):
        command += ["--seed", int(seed)]
    command += ["--", prompt]
    execute(command, project)
    candidates = sorted(work.rglob("*.bvh"))
    return [{"bvh": item.read_text(encoding="utf8"), "skeleton": "human"} for item in candidates]


def from_infinitedance(joints):
    if joints.ndim != 3 or joints.shape[1:] != (22, 3) or not np.isfinite(joints).all():
        raise ValueError("InfiniteDance 没有输出有效的 22 关节轨迹")
    points = np.zeros((len(joints), 33, 3))
    points[:, [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 31, 32]] = joints[:, [15, 16, 17, 18, 19, 20, 21, 1, 2, 4, 5, 7, 8, 10, 11]]
    points[:, 19] = points[:, 15] + .2 * (points[:, 15] - points[:, 13])
    points[:, 20] = points[:, 16] + .2 * (points[:, 16] - points[:, 14])
    return points


def generate_music(data, media, work):
    project = (ROOT / "InfiniteDance_1203").resolve()
    executable = os.environ.get("INFINITEDANCE_PYTHON", "python")
    parameters = data["parameters"]
    style = parameters.get("style", "Popular")
    threshold, retained = float(parameters["turnThreshold"]), float(parameters["retainedTurn"])
    if not 0 <= retained < threshold <= 360 or style not in STYLES:
        raise ValueError("舞种或转身修正参数无效")
    source, audio = work / "original.audio", work / "selected.wav"
    with source.open("wb") as output:
        shutil.copyfileobj(media.file, output)
    selection = data["music"]
    start, end = float(selection["from"]), float(selection["to"])
    if start < 0 or abs(end - start - float(data["duration"])) > .02:
        raise ValueError("音乐选段与生成时长不一致")
    execute(["ffmpeg", "-hide_banner", "-loglevel", "error", "-ss", start, "-i", source,
             "-t", end - start, "-vn", "-ac", 1, "-ar", 44100, audio], project)
    raw, processed = work / "raw", work / "processed"
    execute(["bash", "inference/run.sh", audio, "--style", style, "--output", raw], project,
            timeout=max(780, 120 + (end - start) * 8))
    execute([executable, "-m", "inference.process_turns", raw, "--output", processed,
             "--turn-threshold", threshold, "--retained-turn", retained], project)
    metrics = json.loads((processed / "metrics.json").read_text(encoding="utf8"))
    joints = np.load(processed / "motion/joints.npy", allow_pickle=False)
    profile = read_profile(ROOT / "bvh_refine_1112/examples/J_ShortDance16_JazzWalk.bvh")
    header, rows = to_bvh(from_infinitedance(joints), None, profile, float(metrics["fps"]), root_positions=joints[:, 0])
    output = io.StringIO()
    output.write(header)
    np.savetxt(output, rows, fmt="%.6f")
    return [{"bvh": output.getvalue(), "skeleton": "human"}]


def handle(raw, source, authorization, function, media):
    if not authorized(authorization):
        return JSONResponse({"error": "模型服务鉴权失败"}, status_code=401)
    try:
        data = load_input(raw, source)
        with tempfile.TemporaryDirectory(prefix="motion-model-") as directory:
            candidates = function(data, media, Path(directory))
        if not candidates:
            return JSONResponse({"error": "模型未生成可用 BVH"}, status_code=502)
        return {"candidates": candidates}
    except (ValueError, KeyError) as error:
        return JSONResponse({"error": str(error)}, status_code=400)
    except (OSError, subprocess.SubprocessError):
        return JSONResponse({"error": "GPU 模型或依赖执行失败，请检查模型主机日志"}, status_code=502)


@app.post("/kimodo")
def kimodo(input: str = Form(...), images: list[UploadFile] = File(default=[]), authorization: str | None = Header(default=None)):
    return handle(input, "text", authorization, generate_text, images)


@app.post("/infinitedance")
def infinitedance(input: str = Form(...), media: UploadFile = File(...), authorization: str | None = Header(default=None)):
    return handle(input, "music", authorization, generate_music, media)
