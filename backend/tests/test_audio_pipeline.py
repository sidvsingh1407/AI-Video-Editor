import os
import sys
import tempfile
from pathlib import Path

import pytest

# Ensure backend/ is on sys.path when pytest runs from repo root
BACKEND_DIR = Path(__file__).resolve().parent.parent
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from services.audio_pipeline import AudioPipeline, EarshotService, OpenverseAudioService


@pytest.mark.asyncio
async def test_openverse_search():
    svc = OpenverseAudioService()
    results = await svc.search("footstep", page_size=3)
    assert len(results) > 0, "Openverse returned no results"
    assert all("url" in r for r in results), "Results missing URL"
    assert all("license" in r for r in results), "Results missing license"


@pytest.mark.asyncio
async def test_earshot_generates_sound():
    svc = EarshotService()
    out_path = os.path.join(tempfile.gettempdir(), "test_whoosh.ogg")
    path = await svc.generate("a short whoosh", out_path)
    assert os.path.exists(path), "earshot did not produce a file"
    assert os.path.getsize(path) > 1000, "File too small to be real audio"


@pytest.mark.asyncio
async def test_pipeline_blocks_voice_over_without_tts():
    pipeline = AudioPipeline()
    result = await pipeline.add_audio(
        "test_video.mp4",
        {"music_query": "calm", "voice_over": "Hello world"},
    )
    assert result["status"] == "BLOCKED_TTS_REQUIRED"
