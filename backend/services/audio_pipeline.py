import asyncio
import json
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Optional

import httpx

import config


class OpenverseAudioService:
    """Search and download openly-licensed audio from Openverse."""

    BASE_URL = "https://api.openverse.org/v1/audio/"

    async def search(
        self,
        query: str,
        license_type: str = "cc0",
        source: str = "freesound,jamendo",
        page_size: int = 10,
    ) -> List[Dict[str, Any]]:
        """Search for audio. Returns list of {title, url, license, provider, attribution}."""
        params: Dict[str, Any] = {
            "q": query,
            "license": license_type,
            "page_size": page_size,
        }
        if source:
            params["source"] = source

        async with httpx.AsyncClient(timeout=20.0) as client:
            resp = await client.get(self.BASE_URL, params=params)
            resp.raise_for_status()
            payload = resp.json()

        results: List[Dict[str, Any]] = []
        for item in payload.get("results", []):
            url = item.get("url")
            if not url:
                continue
            results.append(
                {
                    "title": item.get("title") or "Untitled",
                    "url": url,
                    "license": item.get("license") or license_type,
                    "provider": item.get("provider") or item.get("source") or "openverse",
                    "attribution": item.get("attribution") or "",
                }
            )
        return results

    async def download(self, audio_url: str, output_path: str) -> str:
        """Download an audio file. Returns local path."""
        out = Path(output_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        async with httpx.AsyncClient(timeout=30.0, follow_redirects=True) as client:
            resp = await client.get(audio_url)
            resp.raise_for_status()
            out.write_bytes(resp.content)
        return str(out)


def _build_env_with_ffmpeg() -> Dict[str, str]:
    env = os.environ.copy()
    if shutil.which("ffmpeg"):
        return env
    local_app_data = os.environ.get("LOCALAPPDATA", "")
    if local_app_data:
        winget_dir = Path(local_app_data) / "Microsoft" / "WinGet" / "Packages"
        if winget_dir.exists():
            for match in winget_dir.rglob("ffmpeg.exe"):
                env["PATH"] = f"{match.parent}{os.pathsep}{env.get('PATH', '')}"
                break
    return env


class EarshotService:
    """Generate sound effects in code using earshot."""

    def _find_earshot_cmd(self) -> List[str]:
        exe = shutil.which("earshot")
        if exe:
            return [exe]
        candidate = Path(sys.executable).parent / "earshot.exe"
        if candidate.exists():
            return [str(candidate)]
        return [sys.executable, "-m", "earshot"]

    async def generate(self, description: str, output_path: str) -> str:
        """Generate a sound effect using `earshot make`. Returns local path."""
        out = Path(output_path)
        out.parent.mkdir(parents=True, exist_ok=True)
        cmd = [*self._find_earshot_cmd(), "make", description, "-o", str(out)]

        def _run() -> subprocess.CompletedProcess[str]:
            return subprocess.run(
                cmd, capture_output=True, text=True, check=False, env=_build_env_with_ffmpeg()
            )

        proc = await asyncio.to_thread(_run)
        if proc.returncode != 0:
            raise RuntimeError(
                f"earshot make failed (code {proc.returncode}): {proc.stderr.strip() or proc.stdout.strip()}"
            )
        if not out.exists() or out.stat().st_size == 0:
            raise RuntimeError(f"earshot make did not produce output file at {out}")
        return str(out)

    async def analyze(self, audio_path: str) -> Dict[str, Any]:
        """Analyze an audio file. Requires earshot[listen]. Returns description + measurements."""
        cmd = [*self._find_earshot_cmd(), "listen", audio_path]

        def _run() -> subprocess.CompletedProcess[str]:
            return subprocess.run(
                cmd, capture_output=True, text=True, check=False, env=_build_env_with_ffmpeg()
            )

        proc = await asyncio.to_thread(_run)
        if proc.returncode != 0:
            raise RuntimeError(
                f"earshot listen failed (ensure earshot[listen] is installed): {proc.stderr.strip()}"
            )
        return {"audio_path": audio_path, "analysis": proc.stdout.strip()}


class RealSFXService:
    """Place sound effects on exact frames in a video using Clipwing real-sfx."""

    def __init__(self, skill_dir: Optional[str] = None) -> None:
        default_dir = Path(__file__).resolve().parent.parent / "skills" / "real-sfx"
        self.skill_dir = Path(skill_dir) if skill_dir else default_dir

    async def sound_design(
        self,
        video_path: str,
        sfx_library_path: str,
        output_path: str,
    ) -> Dict[str, Any]:
        """Analyze video, pick SFX from library, and place on exact frames."""
        scripts_dir = self.skill_dir / "scripts"
        mix_script = scripts_dir / "mix.py"
        if not mix_script.exists():
            raise FileNotFoundError(f"real-sfx mix.py not found at {mix_script}")

        work_dir = Path(tempfile.mkdtemp(prefix="real_sfx_"))
        moments_dir = work_dir / "moments"
        cues_json = work_dir / "cues.json"
        find_moments = scripts_dir / "find_moments.py"
        suggest_cues = scripts_dir / "suggest_cues.py"

        def _run_step(args: List[str]) -> str:
            proc = subprocess.run(
                [sys.executable, *args],
                cwd=str(self.skill_dir),
                capture_output=True,
                text=True,
                check=False,
                env=_build_env_with_ffmpeg(),
            )
            if proc.returncode != 0:
                raise RuntimeError(
                    f"real-sfx step failed ({args[0]}): {proc.stderr.strip() or proc.stdout.strip()}"
                )
            return proc.stdout

        await asyncio.to_thread(
            _run_step, [str(find_moments), video_path, "--out", str(moments_dir)]
        )
        await asyncio.to_thread(
            _run_step,
            [str(suggest_cues), str(moments_dir / "moments.json"), "--out", str(cues_json)],
        )
        await asyncio.to_thread(
            _run_step, [str(mix_script), str(cues_json), "--out", output_path]
        )

        out_p = Path(output_path)
        sfx_wav = out_p.with_name(f"{out_p.stem}_sfx_track.wav")
        cue_report_path = out_p.with_name(f"{out_p.stem}_resolved_cues.json")
        cue_report: Any = {}
        if cue_report_path.exists():
            cue_report = json.loads(cue_report_path.read_text(encoding="utf-8"))

        return {
            "video_path": str(out_p),
            "sfx_wav_path": str(sfx_wav),
            "cue_report": cue_report,
            "cue_report_path": str(cue_report_path),
        }


class AudioPipeline:
    """Orchestrates Openverse + earshot + real-sfx for a single video."""

    def __init__(self) -> None:
        self.openverse = OpenverseAudioService()
        self.earshot = EarshotService()
        self.real_sfx = RealSFXService()

    async def add_audio(self, video_path: str, brief: Dict[str, Any]) -> Dict[str, Any]:
        """Source music, generate SFX, place on frames, and block if VO lacks TTS."""
        music_results: List[Dict[str, Any]] = []
        if brief.get("music_query"):
            music_results = await self.openverse.search(brief["music_query"], page_size=3)

        sfx_paths: List[str] = []
        sfx_dir = Path(tempfile.mkdtemp(prefix="tarkaya_sfx_"))
        for idx, desc in enumerate(brief.get("sfx_descriptions", [])):
            out_file = sfx_dir / f"sfx_{idx}.ogg"
            sfx_paths.append(await self.earshot.generate(desc, str(out_file)))

        sfx_placed = False
        sfx_result: Optional[Dict[str, Any]] = None
        sfx_qa: Optional[Dict[str, Any]] = None
        if video_path and os.path.exists(video_path) and sfx_paths:
            out_video = str(Path(video_path).with_name(f"{Path(video_path).stem}_sfx.mp4"))
            sfx_result = await self.real_sfx.sound_design(
                video_path, str(sfx_dir), out_video
            )
            sfx_placed = True

            verify_script = self.real_sfx.skill_dir / "scripts" / "verify.py"
            cue_report_path = sfx_result.get("cue_report_path")
            sfx_wav_path = sfx_result.get("sfx_wav_path")
            if (
                verify_script.exists()
                and cue_report_path
                and Path(cue_report_path).exists()
                and sfx_wav_path
                and Path(sfx_wav_path).exists()
            ):
                def _run_verify() -> subprocess.CompletedProcess[str]:
                    return subprocess.run(
                        [sys.executable, str(verify_script), str(cue_report_path), str(sfx_wav_path)],
                        cwd=str(self.real_sfx.skill_dir),
                        capture_output=True,
                        text=True,
                        check=False,
                        env=_build_env_with_ffmpeg(),
                    )

                try:
                    verify_proc = await asyncio.to_thread(_run_verify)
                    sfx_qa = {
                        "exit_code": verify_proc.returncode,
                        "output": (verify_proc.stdout + verify_proc.stderr).strip(),
                    }
                except Exception as exc:
                    sfx_qa = {
                        "exit_code": -1,
                        "output": str(exc),
                    }

        # Step 5: Mandatory TTS flag — never silently produce a video without narration
        if brief.get("voice_over") and config.TTS_PROVIDER == "none":
            return {
                "status": "BLOCKED_TTS_REQUIRED",
                "video_path": None,
                "reason": (
                    "Voice-over requested but no TTS provider configured. "
                    "Configure ElevenLabs, OpenAI TTS, or Google Cloud TTS."
                ),
                "music_sourced": len(music_results) > 0,
                "sfx_placed": sfx_placed or len(sfx_paths) > 0,
            }

        return {
            "status": "OK",
            "video_path": sfx_result["video_path"] if sfx_result else video_path,
            "music_results": music_results,
            "sfx_paths": sfx_paths,
            "sfx_result": sfx_result,
            "sfx_qa": sfx_qa,
        }
