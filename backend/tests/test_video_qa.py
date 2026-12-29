import json
import subprocess
import sys
from pathlib import Path

import pytest

BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from services.video_qa import (
    _find_tool,
    _parse_loudnorm_json,
    compute_contact_sheet_fps,
    inspect_video_qa,
)


def _run_ffmpeg(args: list[str]) -> None:
    ffmpeg = _find_tool("ffmpeg")
    proc = subprocess.run(
        [ffmpeg, "-y", "-hide_banner", "-loglevel", "error", *args],
        capture_output=True,
        text=True,
        check=False,
    )
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg fixture failed: {proc.stderr}")


def test_compute_contact_sheet_fps_scales_with_duration():
    # Short 5s video -> capped at 2.0 fps
    assert compute_contact_sheet_fps(5.0) == 2.0
    # 10s video -> 10 frames / 10s = 1.0 fps
    assert compute_contact_sheet_fps(10.0) == 1.0
    # 20-minute (1200s) video -> spans entire video in 10 tiles
    fps_20m = compute_contact_sheet_fps(1200.0)
    assert abs(fps_20m * 1200.0 - 10.0) < 0.01


def test_parse_loudnorm_json_handles_valid_and_inf():
    sample = """
[Parsed_loudnorm_0 @ 000001]
{
    "input_i" : "-14.12",
    "input_tp" : "-1.54",
    "input_lra" : "4.20",
    "input_thresh" : "-24.30"
}
"""
    parsed = _parse_loudnorm_json(sample)
    assert parsed["integrated_lufs"] == -14.12
    assert parsed["true_peak_dbtp"] == -1.54
    assert parsed["lra_lu"] == 4.2

    inf_sample = '{"input_i": "-inf", "input_tp": "-inf", "input_lra": "0.00", "input_thresh": "-inf"}'
    parsed_inf = _parse_loudnorm_json(inf_sample)
    assert parsed_inf["integrated_lufs"] is None
    assert parsed_inf["true_peak_dbtp"] is None


def test_youtube_720p_passing_fixture_and_contact_sheet(tmp_path: Path):
    out_mp4 = tmp_path / "good_yt_720p.mp4"
    sheet_png = tmp_path / "contact_sheet.png"
    _run_ffmpeg(
        [
            "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=24:duration=3",
            "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=3",
            "-af", "aformat=channel_layouts=stereo,loudnorm=I=-14:TP=-1.5:LRA=11",
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "192k",
            "-movflags", "+faststart",
            str(out_mp4),
        ]
    )

    report = inspect_video_qa(
        str(out_mp4),
        expected_narration_duration_sec=2.8,
        scene_count=1,
        contact_sheet_path=str(sheet_png),
        youtube_profile="youtube_720p",
    )
    assert report["status"] == "PASS", report["issues"]
    assert report["video_spec"]["width"] == 1280
    assert report["video_spec"]["height"] == 720
    assert report["video_spec"]["codec"] == "h264"
    assert report["video_spec"]["pix_fmt"] == "yuv420p"
    assert report["audio_spec"]["codec"] == "aac"
    assert report["audio_spec"]["sample_rate"] == 48000
    assert report["audio_spec"]["channels"] == 2
    assert report["loudness"]["integrated_lufs"] is not None
    assert abs(report["loudness"]["integrated_lufs"] - (-14.0)) <= 1.5
    assert sheet_png.exists() and sheet_png.stat().st_size > 1000


def test_detects_wrong_resolution_sample_rate_and_loudness(tmp_path: Path):
    out_mp4 = tmp_path / "bad_profile.mp4"
    _run_ffmpeg(
        [
            "-f", "lavfi", "-i", "testsrc2=size=640x360:rate=24:duration=2",
            "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100:duration=2",
            "-af", "volume=-18dB",
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-ar", "44100", "-ac", "1",
            str(out_mp4),
        ]
    )

    report = inspect_video_qa(
        str(out_mp4),
        expected_narration_duration_sec=1.9,
        scene_count=1,
        youtube_profile="youtube_1080p",
    )
    assert report["status"] == "FAIL"
    joined = "\n".join(report["issues"])
    assert "Resolution 640x360" in joined
    assert "44100Hz" in joined
    assert "channels 1" in joined
    assert "Integrated loudness" in joined


def test_detects_silence_during_narration(tmp_path: Path):
    out_mp4 = tmp_path / "silent_gap.mp4"
    _run_ffmpeg(
        [
            "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=24:duration=3",
            "-f", "lavfi", "-i", "anullsrc=r=48000:cl=stereo:d=3",
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-ar", "48000", "-ac", "2",
            str(out_mp4),
        ]
    )

    report = inspect_video_qa(
        str(out_mp4),
        expected_narration_duration_sec=2.8,
        scene_count=1,
        check_loudness=False,
    )
    assert report["status"] == "FAIL"
    assert report["unintended_silence_intervals"]
    assert any("too quiet" in i for i in report["issues"])


def test_detects_black_and_frozen_frames(tmp_path: Path):
    out_mp4 = tmp_path / "black_frozen.mp4"
    _run_ffmpeg(
        [
            "-f", "lavfi", "-i", "color=c=black:size=320x240:rate=24:duration=3",
            "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=3",
            "-af", "aformat=channel_layouts=stereo,volume=-14dB",
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-ar", "48000", "-ac", "2",
            str(out_mp4),
        ]
    )

    report = inspect_video_qa(
        str(out_mp4),
        expected_narration_duration_sec=2.8,
        scene_count=1,
        max_freeze_sec=2.0,
        check_loudness=False,
    )
    assert report["status"] == "FAIL"
    assert report["black_intervals"]
    assert report["freeze_intervals"]


def test_detects_truncated_audio_and_av_mismatch(tmp_path: Path):
    out_mp4 = tmp_path / "av_mismatch.mp4"
    _run_ffmpeg(
        [
            "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=24:duration=4",
            "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=1.5",
            "-af", "aformat=channel_layouts=stereo,volume=-14dB",
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-ar", "48000", "-ac", "2",
            str(out_mp4),
        ]
    )

    report = inspect_video_qa(
        str(out_mp4),
        expected_narration_duration_sec=3.0,
        scene_count=1,
        check_loudness=False,
    )
    assert report["status"] == "FAIL"
    joined = "\n".join(report["issues"])
    assert "A/V duration mismatch" in joined
    assert "truncated before narration end" in joined


def test_missing_file_and_unknown_profile_errors(tmp_path: Path):
    with pytest.raises(FileNotFoundError):
        inspect_video_qa(str(tmp_path / "nope.mp4"), 1.0, 1)

    dummy_mp4 = tmp_path / "valid.mp4"
    _run_ffmpeg(
        [
            "-f", "lavfi", "-i", "testsrc2=size=320x240:rate=24:duration=1",
            "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=1",
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-ar", "48000", "-ac", "2",
            str(dummy_mp4),
        ]
    )
    with pytest.raises(ValueError, match="Unknown youtube_profile"):
        inspect_video_qa(str(dummy_mp4), 0.9, 1, youtube_profile="bogus_profile")


def test_cli_entrypoint_pass_and_fail(tmp_path: Path):
    script = BACKEND_DIR / "services" / "video_qa.py"

    good_mp4 = tmp_path / "cli_good.mp4"
    sheet_png = tmp_path / "cli_sheet.png"
    _run_ffmpeg(
        [
            "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=24:duration=2",
            "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=2",
            "-af", "aformat=channel_layouts=stereo,loudnorm=I=-14:TP=-1.5:LRA=11",
            "-c:v", "libx264", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
            "-c:a", "aac", "-ar", "48000", "-ac", "2", "-b:a", "192k",
            str(good_mp4),
        ]
    )
    ok_proc = subprocess.run(
        [
            sys.executable,
            str(script),
            "--video", str(good_mp4),
            "--narration-sec", "1.9",
            "--scenes", "2",
            "--contact-sheet", str(sheet_png),
            "--youtube-profile", "youtube_720p",
            "--max-freeze-sec", "5.0",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert ok_proc.returncode == 0, ok_proc.stdout + ok_proc.stderr
    ok_data = json.loads(ok_proc.stdout)
    assert ok_data["status"] == "PASS"
    assert ok_data["scene_count"] == 2
    assert ok_data["contact_sheet_fps"] is not None
    assert ok_data["safe_margins"]["caption_safe_bottom_px"] > 0
    assert sheet_png.exists()

    fail_proc = subprocess.run(
        [
            sys.executable,
            str(script),
            "--video", str(good_mp4),
            "--narration-sec", "1.9",
            "--scenes", "1",
            "--youtube-profile", "youtube_1080p",
            "--no-loudness",
        ],
        capture_output=True,
        text=True,
        check=False,
    )
    assert fail_proc.returncode == 1
    fail_data = json.loads(fail_proc.stdout)
    assert fail_data["status"] == "FAIL"
    assert any("Resolution 1280x720" in i for i in fail_data["issues"])
