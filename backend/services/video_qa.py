import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any, Dict, List


def _find_tool(name: str) -> str:
    found = shutil.which(name)
    if found:
        return found
    local_app_data = os.environ.get("LOCALAPPDATA", "")
    if local_app_data:
        winget_dir = Path(local_app_data) / "Microsoft" / "WinGet" / "Packages"
        if winget_dir.exists():
            for match in winget_dir.rglob(f"{name}.exe"):
                return str(match)
    raise FileNotFoundError(f"{name} executable not found on PATH or WinGet packages")


def inspect_video_qa(
    video_path: str,
    expected_narration_duration_sec: float,
    scene_count: int,
    contact_sheet_path: str | None = None,
) -> Dict[str, Any]:
    """
    Runs automated audio/video QA on an exported MP4/WebM using ffprobe & ffmpeg:
    - Verifies both video and audio streams exist
    - Checks A/V duration sync
    - Measures mean_volume & max_volume (clipping / digital silence)
    - Detects unintended silence intervals (> 1.1s at <= -45 dB) during narration
    - Generates a frame-sampled contact sheet for visual inspection
    """
    ffmpeg = _find_tool("ffmpeg")
    ffprobe = _find_tool("ffprobe")

    if not Path(video_path).exists():
        raise FileNotFoundError(f"Video not found: {video_path}")

    probe_proc = subprocess.run(
        [
            ffprobe,
            "-v",
            "error",
            "-show_entries",
            "stream=codec_type,codec_name,width,height,r_frame_rate,duration",
            "-of",
            "json",
            video_path,
        ],
        capture_output=True,
        text=True,
        check=True,
    )
    streams = json.loads(probe_proc.stdout).get("streams", [])
    video_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)

    video_dur = float(video_stream.get("duration", 0)) if video_stream else 0.0
    audio_dur = float(audio_stream.get("duration", 0)) if audio_stream else 0.0

    # Volume & clipping detection
    vol_proc = subprocess.run(
        [ffmpeg, "-i", video_path, "-af", "volumedetect", "-f", "null", "-"],
        capture_output=True,
        text=True,
        check=False,
    )
    mean_match = re.search(r"mean_volume:\s*([-\d.]+)\s*dB", vol_proc.stderr)
    max_match = re.search(r"max_volume:\s*([-\d.]+)\s*dB", vol_proc.stderr)
    mean_vol = float(mean_match.group(1)) if mean_match else -91.0
    max_vol = float(max_match.group(1)) if max_match else -91.0

    # Unintended silence detection (> 1.1s at <= -45 dB)
    sil_proc = subprocess.run(
        [
            ffmpeg,
            "-i",
            video_path,
            "-af",
            "silencedetect=noise=-45dB:d=1.1",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    silence_starts = [float(x) for x in re.findall(r"silence_start:\s*([\d.]+)", sil_proc.stderr)]
    silence_ends = [float(x) for x in re.findall(r"silence_end:\s*([\d.]+)", sil_proc.stderr)]
    silence_intervals: List[Dict[str, float]] = []
    for idx, st in enumerate(silence_starts):
        en = silence_ends[idx] if idx < len(silence_ends) else video_dur
        if st < expected_narration_duration_sec:
            silence_intervals.append({"startSec": round(st, 3), "endSec": round(en, 3), "durationSec": round(en - st, 3)})

    if contact_sheet_path:
        Path(contact_sheet_path).parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            [
                ffmpeg,
                "-y",
                "-i",
                video_path,
                "-vf",
                "fps=1/8,scale=320:180,tile=5x2",
                "-frames:v",
                "1",
                contact_sheet_path,
            ],
            capture_output=True,
            text=True,
            check=False,
        )

    # Unintended black-frame detection (>= 1.0s)
    blk_proc = subprocess.run(
        [
            ffmpeg,
            "-i",
            video_path,
            "-vf",
            "blackdetect=d=1.0:pix_th=0.03",
            "-f",
            "null",
            "-",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    black_starts = [float(x) for x in re.findall(r"black_start:\s*([\d.]+)", blk_proc.stderr)]
    black_ends = [float(x) for x in re.findall(r"black_end:\s*([\d.]+)", blk_proc.stderr)]
    black_intervals: List[Dict[str, float]] = [
        {"startSec": round(st, 3), "endSec": round(black_ends[idx] if idx < len(black_ends) else video_dur, 3)}
        for idx, st in enumerate(black_starts)
    ]

    issues: List[str] = []
    if not video_stream:
        issues.append("Missing video stream")
    if not audio_stream:
        issues.append("Missing audio stream")
    if abs(video_dur - audio_dur) > 0.6:
        issues.append(f"A/V duration mismatch: video={video_dur:.2f}s, audio={audio_dur:.2f}s")
    if audio_dur + 0.1 < expected_narration_duration_sec:
        issues.append(f"Audio ({audio_dur:.2f}s) truncated before narration end ({expected_narration_duration_sec:.2f}s)")
    if mean_vol < -45.0:
        issues.append(f"Audio too quiet / silent (mean_volume={mean_vol:.1f} dB)")
    if max_vol >= 0.0:
        issues.append(f"Audio clipping detected (max_volume={max_vol:.1f} dB)")
    if silence_intervals:
        issues.append(f"Unintended silence during narration: {silence_intervals}")
    if black_intervals:
        issues.append(f"Black/blank video intervals detected: {black_intervals}")

    return {
        "status": "PASS" if len(issues) == 0 else "FAIL",
        "video_path": video_path,
        "video_duration_sec": round(video_dur, 3),
        "master_narration_duration_sec": round(expected_narration_duration_sec, 3),
        "exported_audio_duration_sec": round(audio_dur, 3),
        "scene_count": scene_count,
        "mean_volume_db": mean_vol,
        "max_volume_db": max_vol,
        "unintended_silence_intervals": silence_intervals,
        "black_intervals": black_intervals,
        "contact_sheet_path": contact_sheet_path,
        "issues": issues,
    }
