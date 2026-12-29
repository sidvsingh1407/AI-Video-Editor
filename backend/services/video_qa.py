import argparse
import json
import os
import re
import shutil
import subprocess
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple


YOUTUBE_PROFILES: Dict[str, Dict[str, Any]] = {
    "youtube_1080p": {
        "width": 1920,
        "height": 1080,
        "video_codecs": ("h264", "vp9", "av1"),
        "pix_fmts": ("yuv420p",),
        "audio_codecs": ("aac", "opus"),
        "sample_rate": 48000,
        "channels": 2,
        "target_lufs": -14.0,
        "lufs_tolerance": 1.5,
        "max_true_peak_dbtp": -1.0,
    },
    "youtube_720p": {
        "width": 1280,
        "height": 720,
        "video_codecs": ("h264", "vp9", "av1"),
        "pix_fmts": ("yuv420p",),
        "audio_codecs": ("aac", "opus"),
        "sample_rate": 48000,
        "channels": 2,
        "target_lufs": -14.0,
        "lufs_tolerance": 1.5,
        "max_true_peak_dbtp": -1.0,
    },
    "youtube_shorts_1080p": {
        "width": 1080,
        "height": 1920,
        "video_codecs": ("h264", "vp9", "av1"),
        "pix_fmts": ("yuv420p",),
        "audio_codecs": ("aac", "opus"),
        "sample_rate": 48000,
        "channels": 2,
        "target_lufs": -14.0,
        "lufs_tolerance": 1.5,
        "max_true_peak_dbtp": -1.0,
    },
    "youtube_4k": {
        "width": 3840,
        "height": 2160,
        "video_codecs": ("h264", "vp9", "av1"),
        "pix_fmts": ("yuv420p",),
        "audio_codecs": ("aac", "opus"),
        "sample_rate": 48000,
        "channels": 2,
        "target_lufs": -14.0,
        "lufs_tolerance": 1.5,
        "max_true_peak_dbtp": -1.0,
    },
}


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


def _parse_frame_rate(rate_str: str | None) -> float:
    if not rate_str:
        return 0.0
    if "/" in rate_str:
        num_s, den_s = rate_str.split("/", 1)
        try:
            num, den = float(num_s), float(den_s)
            return round(num / den, 3) if den > 0 else 0.0
        except ValueError:
            return 0.0
    try:
        return round(float(rate_str), 3)
    except ValueError:
        return 0.0


def compute_contact_sheet_fps(video_duration_sec: float, cols: int = 5, rows: int = 2) -> float:
    """Compute sampling fps so a cols x rows contact sheet spans the entire video (never capped at 80s)."""
    target_frames = max(1, cols * rows)
    safe_dur = max(1.0, video_duration_sec)
    return round(min(2.0, target_frames / safe_dur), 6)


def compute_safe_margins(width: int, height: int) -> Dict[str, Any]:
    """Compute YouTube action/title-safe and lower-third caption margin metadata in pixels."""
    return {
        "width": width,
        "height": height,
        "title_safe_x": round(width * 0.05),
        "title_safe_y": round(height * 0.05),
        "caption_safe_bottom_px": round(height * 0.12),
        "recommended_caption_center_y": round(height * 0.92),
    }


def _parse_loudnorm_json(stderr: str) -> Dict[str, Optional[float]]:
    """Extract EBU R128 loudness metrics from FFmpeg loudnorm=print_format=json output."""
    result: Dict[str, Optional[float]] = {
        "integrated_lufs": None,
        "true_peak_dbtp": None,
        "lra_lu": None,
        "threshold_lufs": None,
    }
    matches = re.findall(r"\{[^{}]*\"input_i\"[^{}]*\}", stderr, re.DOTALL)
    if not matches:
        return result
    try:
        data = json.loads(matches[-1])
    except json.JSONDecodeError:
        return result

    def _to_float(val: Any) -> Optional[float]:
        if val is None:
            return None
        s = str(val).strip().lower()
        if s in ("-inf", "inf", "nan", ""):
            return None
        try:
            return round(float(s), 2)
        except ValueError:
            return None

    result["integrated_lufs"] = _to_float(data.get("input_i"))
    result["true_peak_dbtp"] = _to_float(data.get("input_tp"))
    result["lra_lu"] = _to_float(data.get("input_lra"))
    result["threshold_lufs"] = _to_float(data.get("input_thresh"))
    return result


def _parse_intervals(
    stderr: str,
    start_key: str,
    end_key: str,
    video_dur: float,
    cutoff_sec: Optional[float] = None,
) -> List[Dict[str, float]]:
    starts = [float(x) for x in re.findall(rf"{start_key}:\s*([\d.]+)", stderr)]
    ends = [float(x) for x in re.findall(rf"{end_key}:\s*([\d.]+)", stderr)]
    intervals: List[Dict[str, float]] = []
    for idx, st in enumerate(starts):
        en = ends[idx] if idx < len(ends) else video_dur
        if cutoff_sec is not None and st >= cutoff_sec:
            continue
        intervals.append(
            {
                "startSec": round(st, 3),
                "endSec": round(en, 3),
                "durationSec": round(max(0.0, en - st), 3),
            }
        )
    return intervals


def _validate_youtube_profile(
    profile_name: str,
    video_stream: Optional[Dict[str, Any]],
    audio_stream: Optional[Dict[str, Any]],
    loudness: Dict[str, Optional[float]],
    check_loudness: bool,
) -> Tuple[List[str], Dict[str, Any]]:
    profile = YOUTUBE_PROFILES.get(profile_name)
    if not profile:
        raise ValueError(
            f"Unknown youtube_profile '{profile_name}'. Expected one of: {sorted(YOUTUBE_PROFILES)}"
        )

    issues: List[str] = []
    if video_stream:
        codec = str(video_stream.get("codec_name") or "").lower()
        pix_fmt = str(video_stream.get("pix_fmt") or "").lower()
        w = int(video_stream.get("width") or 0)
        h = int(video_stream.get("height") or 0)
        if codec not in profile["video_codecs"]:
            issues.append(f"Video codec '{codec}' not in YouTube profile {profile['video_codecs']}")
        if pix_fmt not in profile["pix_fmts"]:
            issues.append(f"Video pixel format '{pix_fmt}' not in {profile['pix_fmts']}")
        if w != profile["width"] or h != profile["height"]:
            issues.append(
                f"Resolution {w}x{h} does not match {profile_name} ({profile['width']}x{profile['height']})"
            )

    if audio_stream:
        acodec = str(audio_stream.get("codec_name") or "").lower()
        sample_rate = int(audio_stream.get("sample_rate") or 0)
        channels = int(audio_stream.get("channels") or 0)
        if acodec not in profile["audio_codecs"]:
            issues.append(f"Audio codec '{acodec}' not in YouTube profile {profile['audio_codecs']}")
        if sample_rate != profile["sample_rate"]:
            issues.append(
                f"Audio sample rate {sample_rate}Hz != YouTube standard {profile['sample_rate']}Hz"
            )
        if channels != profile["channels"]:
            issues.append(f"Audio channels {channels} != expected {profile['channels']}")

    if check_loudness:
        lufs = loudness.get("integrated_lufs")
        tp = loudness.get("true_peak_dbtp")
        target = profile["target_lufs"]
        tol = profile["lufs_tolerance"]
        max_tp = profile["max_true_peak_dbtp"]
        if lufs is None:
            issues.append("Could not measure integrated loudness (LUFS)")
        elif abs(lufs - target) > tol:
            issues.append(
                f"Integrated loudness {lufs:.2f} LUFS outside YouTube target ({target:.1f} ± {tol:.1f} LUFS)"
            )
        if tp is not None and tp > max_tp:
            issues.append(
                f"True peak {tp:.2f} dBTP exceeds YouTube limit ({max_tp:.1f} dBTP)"
            )

    return issues, profile


def inspect_video_qa(
    video_path: str,
    expected_narration_duration_sec: float,
    scene_count: int,
    contact_sheet_path: str | None = None,
    *,
    youtube_profile: Optional[str] = None,
    check_loudness: bool = True,
    max_freeze_sec: Optional[float] = 5.0,
) -> Dict[str, Any]:
    """
    Runs automated audio/video QA on an exported MP4/WebM using ffprobe & ffmpeg:
    - Verifies both video and audio streams exist and records full stream specs
    - Checks A/V duration sync and audio truncation vs expected narration
    - Measures mean_volume & max_volume (clipping / digital silence)
    - Measures EBU R128 integrated loudness (LUFS), true peak (dBTP), and LRA
    - Detects unintended silence intervals (> 1.1s at <= -45 dB) during narration
    - Detects unintended black frames (>= 1.0s) and frozen video (>= max_freeze_sec)
    - Generates a duration-scaled contact sheet spanning the full video
    - Optionally enforces a strict YouTube delivery profile (resolution, codec,
      pix_fmt, sample rate, channels, -14 LUFS +/- 1.5, TP <= -1.0 dBTP)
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
            "stream=codec_type,codec_name,pix_fmt,width,height,r_frame_rate,sample_rate,channels,duration",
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

    video_spec = {
        "codec": video_stream.get("codec_name") if video_stream else None,
        "pix_fmt": video_stream.get("pix_fmt") if video_stream else None,
        "width": int(video_stream.get("width") or 0) if video_stream else 0,
        "height": int(video_stream.get("height") or 0) if video_stream else 0,
        "fps": _parse_frame_rate(video_stream.get("r_frame_rate")) if video_stream else 0.0,
    }
    audio_spec = {
        "codec": audio_stream.get("codec_name") if audio_stream else None,
        "sample_rate": int(audio_stream.get("sample_rate") or 0) if audio_stream else 0,
        "channels": int(audio_stream.get("channels") or 0) if audio_stream else 0,
    }

    # Volume & clipping detection
    mean_vol = -91.0
    max_vol = -91.0
    silence_intervals: List[Dict[str, float]] = []
    loudness: Dict[str, Optional[float]] = {
        "integrated_lufs": None,
        "true_peak_dbtp": None,
        "lra_lu": None,
        "threshold_lufs": None,
    }

    if audio_stream:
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
        silence_intervals = _parse_intervals(
            sil_proc.stderr,
            "silence_start",
            "silence_end",
            video_dur,
            cutoff_sec=expected_narration_duration_sec,
        )

        # EBU R128 loudness & true-peak measurement via loudnorm JSON report
        if check_loudness:
            ln_proc = subprocess.run(
                [
                    ffmpeg,
                    "-i",
                    video_path,
                    "-af",
                    "loudnorm=I=-14:TP=-1.5:LRA=11:print_format=json",
                    "-f",
                    "null",
                    "-",
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            loudness = _parse_loudnorm_json(ln_proc.stderr)

    # Duration-scaled contact sheet (spans the full video, not capped at 80s)
    contact_sheet_fps: Optional[float] = None
    if contact_sheet_path and video_stream:
        Path(contact_sheet_path).parent.mkdir(parents=True, exist_ok=True)
        contact_sheet_fps = compute_contact_sheet_fps(video_dur, cols=5, rows=2)
        subprocess.run(
            [
                ffmpeg,
                "-y",
                "-i",
                video_path,
                "-vf",
                f"fps={contact_sheet_fps},scale=320:180,tile=5x2",
                "-frames:v",
                "1",
                contact_sheet_path,
            ],
            capture_output=True,
            text=True,
            check=False,
        )

    # Unintended black-frame detection (>= 1.0s)
    black_intervals: List[Dict[str, float]] = []
    freeze_intervals: List[Dict[str, float]] = []
    if video_stream:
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
        black_intervals = _parse_intervals(blk_proc.stderr, "black_start", "black_end", video_dur)

        if max_freeze_sec is not None and max_freeze_sec > 0:
            frz_proc = subprocess.run(
                [
                    ffmpeg,
                    "-i",
                    video_path,
                    "-vf",
                    f"freezedetect=n=0.003:d={max_freeze_sec}",
                    "-f",
                    "null",
                    "-",
                ],
                capture_output=True,
                text=True,
                check=False,
            )
            freeze_intervals = _parse_intervals(
                frz_proc.stderr,
                r"lavfi\.freezedetect\.freeze_start",
                r"lavfi\.freezedetect\.freeze_end",
                video_dur,
            )

    issues: List[str] = []
    if not video_stream:
        issues.append("Missing video stream")
    if not audio_stream:
        issues.append("Missing audio stream")
    if abs(video_dur - audio_dur) > 0.6:
        issues.append(f"A/V duration mismatch: video={video_dur:.2f}s, audio={audio_dur:.2f}s")
    if audio_dur + 0.1 < expected_narration_duration_sec:
        issues.append(
            f"Audio ({audio_dur:.2f}s) truncated before narration end ({expected_narration_duration_sec:.2f}s)"
        )
    if audio_stream and mean_vol < -45.0:
        issues.append(f"Audio too quiet / silent (mean_volume={mean_vol:.1f} dB)")
    if audio_stream and max_vol >= 0.0:
        issues.append(f"Audio clipping detected (max_volume={max_vol:.1f} dB)")
    if silence_intervals:
        issues.append(f"Unintended silence during narration: {silence_intervals}")
    if black_intervals:
        issues.append(f"Black/blank video intervals detected: {black_intervals}")
    if freeze_intervals:
        issues.append(f"Frozen video intervals detected (>= {max_freeze_sec}s): {freeze_intervals}")

    if youtube_profile:
        profile_issues, _ = _validate_youtube_profile(
            youtube_profile,
            video_stream,
            audio_stream,
            loudness,
            check_loudness=check_loudness,
        )
        issues.extend(profile_issues)
    elif check_loudness and audio_stream:
        tp = loudness.get("true_peak_dbtp")
        if tp is not None and tp > -0.5:
            issues.append(f"True peak {tp:.2f} dBTP near/above clipping (recommend <= -1.0 dBTP)")

    return {
        "status": "PASS" if len(issues) == 0 else "FAIL",
        "video_path": video_path,
        "video_duration_sec": round(video_dur, 3),
        "master_narration_duration_sec": round(expected_narration_duration_sec, 3),
        "exported_audio_duration_sec": round(audio_dur, 3),
        "scene_count": scene_count,
        "youtube_profile": youtube_profile,
        "video_spec": video_spec,
        "audio_spec": audio_spec,
        "mean_volume_db": mean_vol,
        "max_volume_db": max_vol,
        "loudness": loudness,
        "unintended_silence_intervals": silence_intervals,
        "black_intervals": black_intervals,
        "freeze_intervals": freeze_intervals,
        "contact_sheet_path": contact_sheet_path,
        "contact_sheet_fps": contact_sheet_fps,
        "safe_margins": compute_safe_margins(video_spec["width"], video_spec["height"]) if video_stream else None,
        "issues": issues,
    }


def main(argv: Optional[List[str]] = None) -> int:
    parser = argparse.ArgumentParser(
        description="Automated A/V & YouTube delivery profile QA for rendered videos."
    )
    parser.add_argument("--video", required=True, help="Path to rendered MP4/WebM video file.")
    parser.add_argument(
        "--narration-sec",
        type=float,
        required=True,
        help="Expected master narration duration in seconds.",
    )
    parser.add_argument(
        "--scenes",
        "--scene-count",
        dest="scenes",
        type=int,
        default=1,
        help="Number of scenes in the video.",
    )
    parser.add_argument(
        "--contact-sheet",
        default=None,
        help="Optional output path for a full-duration contact sheet PNG.",
    )
    parser.add_argument(
        "--youtube-profile",
        default=None,
        choices=sorted(YOUTUBE_PROFILES),
        help="Optional YouTube delivery profile to enforce.",
    )
    parser.add_argument(
        "--max-freeze-sec",
        type=float,
        default=5.0,
        help="Maximum allowed frozen video interval in seconds (<= 0 disables).",
    )
    parser.add_argument(
        "--no-loudness",
        action="store_true",
        help="Skip EBU R128 loudness (LUFS / true peak) measurement.",
    )
    args = parser.parse_args(argv)

    report = inspect_video_qa(
        video_path=args.video,
        expected_narration_duration_sec=args.narration_sec,
        scene_count=args.scenes,
        contact_sheet_path=args.contact_sheet,
        youtube_profile=args.youtube_profile,
        check_loudness=not args.no_loudness,
        max_freeze_sec=args.max_freeze_sec if args.max_freeze_sec > 0 else None,
    )
    print(json.dumps(report, indent=2))
    return 0 if report.get("status") == "PASS" else 1


if __name__ == "__main__":
    raise SystemExit(main())
