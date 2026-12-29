import argparse
import asyncio
import json
import math
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Dict, List, Tuple

import numpy as np
import soundfile as sf
from PIL import Image, ImageDraw, ImageFont

REPO_ROOT = Path(__file__).resolve().parent.parent.parent
BACKEND_DIR = REPO_ROOT / "backend"
FONTS_DIR = BACKEND_DIR / "assets" / "fonts"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

from services.audio_pipeline import EarshotService, _build_env_with_ffmpeg  # noqa: E402
from services.video_qa import _find_tool, inspect_video_qa  # noqa: E402

SAMPLE_RATE = 48000
FPS = 30

NAVY = (15, 23, 42)
IVORY = (247, 245, 240)
STONE = (239, 236, 228)
TERRACOTTA = (200, 75, 49)
FOREST = (27, 67, 50)
WHITE = (255, 255, 255)
MUTED = (71, 85, 105)
BORDER = (214, 209, 199)

SCENES_SPEC = [
    {
        "id": 1,
        "title": "The Acceleration",
        "headline": "AI IS EVERYWHERE.",
        "vo": "AI is moving into every part of business. Every team. Every workflow. Every decision.",
        "min_dur": 7.5,
    },
    {
        "id": 2,
        "title": "The Growing Complexity",
        "headline": "MORE AI. MORE COMPLEXITY.",
        "vo": "But adoption is not the same as understanding. As AI grows, so does the complexity of managing it.",
        "min_dur": 9.0,
    },
    {
        "id": 3,
        "title": "The Real Problem",
        "headline": "VISIBILITY · WORKFLOW INTELLIGENCE · RISK · GOVERNANCE",
        "vo": "Businesses need to know where AI creates value, where workflows break down, what risks emerge, and what needs to happen next.",
        "min_dur": 10.0,
    },
    {
        "id": 4,
        "title": "The Shift",
        "headline": "FROM AI ADOPTION TO AI INTELLIGENCE.",
        "vo": "The next stage of AI adoption isn't simply building more. It's building with clarity, control and accountability.",
        "min_dur": 9.0,
    },
    {
        "id": 5,
        "title": "Introducing Tarkaya",
        "headline": "DISCOVER.  DIAGNOSE.  PLAN.  GOVERN.",
        "vo": "Introducing Tarkaya. The all-in-one workspace to build and govern AI. Bringing AI opportunities, workflow intelligence, strategic planning and governance into a more connected view.",
        "min_dur": 14.0,
    },
    {
        "id": 6,
        "title": "The Brand Statement",
        "headline": "TARKAYA",
        "vo": "Because the future of AI isn't just about what businesses can build. It's about how intelligently they build it.",
        "min_dur": 10.0,
    },
]

NODE_LABELS = [
    "LLM-01", "CRM-BOT", "RISK-ENG", "ETL-AI", "SUPPORT", "FIN-OPS",
    "HR-FLOW", "COPILOT", "DOC-GEN", "RAG-01", "AGENT-A", "SQL-AI",
    "QA-BOT", "API-GW",
]


def _load_font(size: int, bold: bool = False, mono: bool = False) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    if mono:
        p = FONTS_DIR / ("IBMPlexMono-SemiBold.ttf" if bold else "IBMPlexMono-Regular.ttf")
        if p.exists():
            return ImageFont.truetype(str(p), size=size)
        fallback = r"C:\Windows\Fonts\consolab.ttf" if bold else r"C:\Windows\Fonts\consola.ttf"
        return ImageFont.truetype(fallback, size=size) if os.path.exists(fallback) else ImageFont.load_default()

    plex_sans = FONTS_DIR / "IBMPlexSans-Regular.ttf"
    if plex_sans.exists():
        f = ImageFont.truetype(str(plex_sans), size=size)
        if bold:
            try:
                f.set_variation_by_axes([700, 100])
            except Exception:
                pass
        return f
    fallback = r"C:\Windows\Fonts\seguisb.ttf" if bold else r"C:\Windows\Fonts\segoeui.ttf"
    return ImageFont.truetype(fallback, size=size) if os.path.exists(fallback) else ImageFont.load_default()


def _trim_silence(pcm: np.ndarray, sr: int, threshold: float = 0.008, pad_sec: float = 0.04) -> np.ndarray:
    active = np.where(np.abs(pcm) >= threshold)[0]
    if len(active) == 0:
        return np.zeros(0, dtype=np.float32)
    pad = int(pad_sec * sr)
    start = max(0, int(active[0]) - pad)
    end = min(len(pcm), int(active[-1]) + 1 + pad)
    return pcm[start:end]


def _resample_linear(pcm: np.ndarray, src_sr: int, dst_sr: int) -> np.ndarray:
    if src_sr == dst_sr or len(pcm) == 0:
        return pcm.astype(np.float32)
    n_out = max(1, int(round(len(pcm) * dst_sr / src_sr)))
    x_old = np.linspace(0.0, 1.0, len(pcm), endpoint=False)
    x_new = np.linspace(0.0, 1.0, n_out, endpoint=False)
    return np.interp(x_new, x_old, pcm).astype(np.float32)


def synthesize_continuous_narration(work_dir: Path) -> Tuple[np.ndarray, List[Dict[str, Any]]]:
    """Synthesizes continuous 48kHz master narration via edge-tts with 40ms edge pads & 160ms gaps."""
    import edge_tts

    ffmpeg = _find_tool("ffmpeg")
    gap_samples = int(0.16 * SAMPLE_RATE)
    parts: List[Tuple[int, np.ndarray]] = []

    async def _gen_all() -> None:
        for sc in SCENES_SPEC:
            mp3_path = work_dir / f"vo_{sc['id']}.mp3"
            wav_path = work_dir / f"vo_{sc['id']}.wav"
            comm = edge_tts.Communicate(sc["vo"], voice="en-GB-RyanNeural", rate="-4%", pitch="-2Hz")
            await comm.save(str(mp3_path))
            proc = subprocess.run(
                [ffmpeg, "-y", "-i", str(mp3_path), "-ar", str(SAMPLE_RATE), "-ac", "1", str(wav_path)],
                capture_output=True,
                text=True,
                check=False,
            )
            if proc.returncode != 0 or not wav_path.exists():
                raise RuntimeError(f"BLOCKED_TTS_REQUIRED: Audio conversion failed for scene {sc['id']}")

    asyncio.run(_gen_all())

    for sc in SCENES_SPEC:
        wav_path = work_dir / f"vo_{sc['id']}.wav"
        data, sr = sf.read(str(wav_path), dtype="float32")
        if data.ndim > 1:
            data = data.mean(axis=1)
        resampled = _resample_linear(data, sr, SAMPLE_RATE)
        trimmed = _trim_silence(resampled, SAMPLE_RATE, threshold=0.008, pad_sec=0.04)
        if len(trimmed) < int(0.5 * SAMPLE_RATE):
            raise RuntimeError(f"TTS produced empty narration for scene {sc['id']}")
        parts.append((sc["id"], trimmed))

    total_samples = sum(len(p[1]) for p in parts) + gap_samples * max(0, len(parts) - 1)
    master = np.zeros(total_samples, dtype=np.float32)
    segments: List[Dict[str, Any]] = []
    cursor = 0
    for idx, (sid, pcm) in enumerate(parts):
        start_sec = cursor / SAMPLE_RATE
        master[cursor : cursor + len(pcm)] = pcm
        cursor += len(pcm)
        end_sec = cursor / SAMPLE_RATE
        segments.append({"id": sid, "startSec": start_sec, "endSec": end_sec})
        if idx < len(parts) - 1:
            cursor += gap_samples

    return master, segments


def build_scene_timeline(segments: List[Dict[str, Any]]) -> Tuple[List[Dict[str, Any]], float]:
    """Maps visual scenes directly to the continuous master narration."""
    seg_by_id = {s["id"]: s for s in segments}
    timeline: List[Dict[str, Any]] = []
    cursor = 0.0
    for idx, sc in enumerate(SCENES_SPEC):
        seg = seg_by_id[sc["id"]]
        is_last = idx == len(SCENES_SPEC) - 1
        start_sec = round(cursor, 3)
        required_end = seg["endSec"] + (2.5 if is_last else 0.16)
        end_sec = round(max(cursor + sc["min_dur"], required_end), 3)
        timeline.append(
            {
                **sc,
                "startSec": start_sec,
                "endSec": end_sec,
                "voStartSec": round(seg["startSec"], 3),
                "voEndSec": round(seg["endSec"], 3),
            }
        )
        cursor = end_sec
    return timeline, round(cursor, 3)


def generate_score_and_mix(
    master_vo: np.ndarray,
    timeline: List[Dict[str, Any]],
    total_dur: float,
    work_dir: Path,
) -> Path:
    """Cinematic harmonic electronic score + Earshot SFX + smoothly ducked master narration."""
    n_samples = int(math.ceil(total_dur * SAMPLE_RATE))
    t_arr = np.arange(n_samples, dtype=np.float32) / SAMPLE_RATE

    shift_t = timeline[3]["startSec"]
    reveal_t = timeline[4]["startSec"]
    # Harmonic progression: C2/G2/Eb3 -> G2/D3/B3 -> C3/G3/E4
    f_root = np.where(t_arr < shift_t, 65.41, np.where(t_arr < reveal_t, 98.00, 130.81))
    f_fifth = np.where(t_arr < shift_t, 98.00, np.where(t_arr < reveal_t, 146.83, 196.00))
    f_third = np.where(t_arr < shift_t, 155.56, np.where(t_arr < reveal_t, 246.94, 329.63))

    p1 = np.cumsum(2.0 * np.pi * f_root / SAMPLE_RATE)
    p2 = np.cumsum(2.0 * np.pi * f_fifth / SAMPLE_RATE)
    p3 = np.cumsum(2.0 * np.pi * f_third / SAMPLE_RATE)
    pulse = 0.70 + 0.30 * np.sin(2.0 * np.pi * 1.0 * t_arr)

    music_l = (0.14 * np.sin(p1) + 0.08 * np.sin(p2) + 0.04 * np.sin(p3)) * pulse
    music_r = (0.14 * np.sin(p1 + 0.2) + 0.08 * np.sin(p2 + 0.35) + 0.04 * np.sin(p3 + 0.5)) * pulse

    fade_in = np.minimum(1.0, t_arr / 0.8)
    fade_out = np.minimum(1.0, np.maximum(0.0, (total_dur - t_arr) / 2.0))
    music_l *= fade_in * fade_out
    music_r *= fade_in * fade_out

    vo_full = np.zeros(n_samples, dtype=np.float32)
    vo_len = min(n_samples, len(master_vo))
    vo_full[:vo_len] = master_vo[:vo_len]

    # Smooth ducking ramp (0.24 under speech, 0.85 in closing tail)
    duck_env = np.ones(n_samples, dtype=np.float32) * 0.85
    vo_end_sample = min(n_samples, int((timeline[-1]["voEndSec"] + 0.1) * SAMPLE_RATE))
    ramp = int(0.4 * SAMPLE_RATE)
    duck_env[:vo_end_sample] = 0.24
    if vo_end_sample + ramp < n_samples:
        duck_env[vo_end_sample : vo_end_sample + ramp] = np.linspace(0.24, 0.85, ramp, dtype=np.float32)

    earshot = EarshotService()
    sfx_mix = np.zeros(n_samples, dtype=np.float32)
    sfx_prompts = [
        (timeline[1]["startSec"], "soft digital click", 0.18),
        (timeline[3]["startSec"], "a short soft whoosh", 0.25),
        (timeline[4]["startSec"], "soft warm chime", 0.22),
    ]
    for idx, (ts, desc, gain) in enumerate(sfx_prompts):
        sfx_path = work_dir / f"sfx_{idx}.wav"
        try:
            asyncio.run(earshot.generate(desc, str(sfx_path)))
            sfx_data, sfx_sr = sf.read(str(sfx_path), dtype="float32")
            if sfx_data.ndim > 1:
                sfx_data = sfx_data.mean(axis=1)
            sfx_res = _resample_linear(sfx_data, sfx_sr, SAMPLE_RATE) * gain
            pos = int(ts * SAMPLE_RATE)
            end_pos = min(n_samples, pos + len(sfx_res))
            if end_pos > pos:
                sfx_mix[pos:end_pos] += sfx_res[: end_pos - pos]
        except Exception:
            pass

    mix_l = vo_full * 0.94 + music_l * duck_env + sfx_mix
    mix_r = vo_full * 0.94 + music_r * duck_env + sfx_mix
    stereo = np.stack([mix_l, mix_r], axis=1)

    # Avoid clipping before FFmpeg loudnorm=I=-14:TP=-1.5:LRA=11 pass during final encode
    mix_path = work_dir / "master_mix.wav"
    sf.write(str(mix_path), stereo, SAMPLE_RATE, subtype="FLOAT")
    return mix_path


def _draw_tarkaya_mark(draw: ImageDraw.ImageDraw, x: int, y: int, size: int) -> None:
    s = size / 32.0
    draw.rectangle([x, y, x + size, y + size], fill=NAVY)
    w = max(2, int(round(3.5 * s)))
    draw.line([(x + 4 * s, y + 4 * s), (x + 24 * s, y + 4 * s), (x + 24 * s, y + 28 * s), (x + 4 * s, y + 28 * s)], fill=WHITE, width=w)
    draw.line([(x + 8 * s, y + 11 * s), (x + 20 * s, y + 11 * s)], fill=WHITE, width=w)
    draw.line([(x + 14 * s, y + 11 * s), (x + 14 * s, y + 23 * s)], fill=WHITE, width=w)
    draw.rectangle([x + 21 * s, y + 13 * s, x + 26 * s, y + 18 * s], fill=TERRACOTTA)


def _draw_checkmark(draw: ImageDraw.ImageDraw, x: int, y: int, size: int, color: Tuple[int, int, int]) -> None:
    w = max(2, size // 5)
    draw.line([(x, y + size * 0.55), (x + size * 0.38, y + size * 0.9), (x + size, y + size * 0.15)], fill=color, width=w)


def _active_caption_phrase(t: float, timeline: List[Dict[str, Any]]) -> str:
    sc = next((s for s in timeline if s["voStartSec"] <= t <= s["voEndSec"]), None)
    if not sc:
        return ""
    words = sc["vo"].split()
    span = max(0.2, sc["voEndSec"] - sc["voStartSec"])
    idx = min(len(words) - 1, int(((t - sc["voStartSec"]) / span) * len(words)))
    chunk = idx // 8
    return " ".join(words[chunk * 8 : (chunk + 1) * 8])


def render_frame(
    t: float,
    timeline: List[Dict[str, Any]],
    fonts: Dict[str, ImageFont.ImageFont],
    width: int,
    height: int,
) -> bytes:
    sx = width / 1280.0
    sy = height / 720.0
    rx = lambda v: int(round(v * sx))
    ry = lambda v: int(round(v * sy))

    sc = next((s for s in timeline if t < s["endSec"]), timeline[-1])
    dur = max(0.1, sc["endSec"] - sc["startSec"])
    lt = max(0.0, t - sc["startSec"])
    p = min(1.0, lt / dur)

    sid = sc["id"]
    if sid == 4:
        k = min(1.0, max(0.0, (p - 0.35) / 0.55))
        bg = tuple(int(NAVY[i] + (IVORY[i] - NAVY[i]) * k) for i in range(3))
        is_light = k > 0.55
    elif sid >= 5:
        bg = IVORY
        is_light = True
    else:
        bg = NAVY
        is_light = False

    img = Image.new("RGB", (width, height), bg)
    draw = ImageDraw.Draw(img)

    # Architectural grid
    grid_col = (228, 224, 216) if is_light else (22, 32, 54)
    step = rx(64)
    for gx in range(0, width, step):
        draw.line([(gx, 0), (gx, height)], fill=grid_col, width=1)
    for gy in range(0, height, step):
        draw.line([(0, gy), (width, gy)], fill=grid_col, width=1)

    cx, cy = width // 2, height // 2

    if sid == 1:
        count = min(len(NODE_LABELS), 4 + int(p * 11))
        pts = [(rx(160 + (i * 173) % 960), ry(130 + (i * 119) % 440)) for i in range(count)]
        for i, (px, py) in enumerate(pts):
            if i > 0:
                draw.line([pts[i - 1], (px, py)], fill=(51, 65, 85), width=max(1, rx(2)))
            col = TERRACOTTA if i % 4 == 0 else WHITE
            r = rx(5)
            draw.ellipse([px - r, py - r, px + r, py + r], fill=col)
            draw.text((px, py - ry(14)), NODE_LABELS[i], fill=(148, 163, 184), font=fonts["mono_xs"], anchor="mm")
        draw.rectangle([cx - rx(300), cy - ry(46), cx + rx(300), cy + ry(46)], fill=NAVY, outline=TERRACOTTA, width=max(2, rx(2)))
        draw.text((cx, cy), "AI IS EVERYWHERE.", fill=WHITE, font=fonts["h1"], anchor="mm")

    elif sid == 2:
        # Headline cleanly above grid — zero overlap with silo cards
        draw.text((cx, ry(112)), "MORE AI. MORE COMPLEXITY.", fill=WHITE, font=fonts["h2"], anchor="mm")
        silo_titles = ["Sales Copilot", "HR Screening", "Risk Sheet", "Support Bot", "Billing Model", "Shadow API"]
        for i in range(6):
            bx = rx(150 + (i % 3) * 340)
            by = ry(190 + (i // 3) * 185)
            bw, bh = rx(280), ry(145)
            draw.rectangle([bx, by, bx + bw, by + bh], fill=(22, 32, 54), outline=TERRACOTTA if i % 2 else (51, 65, 85), width=max(1, rx(2)))
            draw.text((bx + rx(20), by + ry(34)), f"SILO_0{i+1} · UNTRACKED", fill=(148, 163, 184), font=fonts["mono_sm"])
            draw.text((bx + rx(20), by + ry(78)), silo_titles[i], fill=WHITE, font=fonts["body_bold"])

    elif sid == 3:
        pts = [(rx(180 + (i * 145) % 920), ry(145 + (i * 110) % 290)) for i in range(8)]
        for i, (px, py) in enumerate(pts):
            if i > 0 and i % 3 != 0:
                draw.line([pts[i - 1], (px, py)], fill=(51, 65, 85), width=max(1, rx(2)))
            draw.rectangle([px - rx(52), py - ry(18), px + rx(52), py + ry(18)], fill=TERRACOTTA if i % 3 == 0 else (51, 65, 85))
            draw.text((px, py), "RISK GAP" if i % 3 == 0 else f"NODE-{i+1}", fill=WHITE, font=fonts["mono_sm"], anchor="mm")
        pillars = ["VISIBILITY", "WORKFLOW INTELLIGENCE", "RISK", "GOVERNANCE"]
        draw.rectangle([0, height - ry(170), width, height - ry(80)], fill=(11, 18, 32))
        for i, pl in enumerate(pillars):
            if lt >= i * 1.8:
                draw.text((rx(185 + i * 305), height - ry(125)), pl, fill=TERRACOTTA if i == 2 else WHITE, font=fonts["mono_md"], anchor="mm")

    elif sid == 4:
        morph = min(1.0, p * 1.25)
        for i in range(12):
            ax = rx(180 + (i * 173) % 920)
            ay = ry(170 + (i * 119) % 380)
            gx = rx(240 + (i % 4) * 260)
            gy = ry(220 + (i // 4) * 145)
            nx = int(ax + (gx - ax) * morph)
            ny = int(ay + (gy - ay) * morph)
            if i % 4 < 3:
                ax2 = rx(180 + ((i + 1) * 173) % 920)
                ay2 = ry(170 + ((i + 1) * 119) % 380)
                gx2 = rx(240 + ((i + 1) % 4) * 260)
                gy2 = ry(220 + ((i + 1) // 4) * 145)
                draw.line([(nx, ny), (int(ax2 + (gx2 - ax2) * morph), int(ay2 + (gy2 - ay2) * morph))], fill=MUTED, width=max(1, rx(2)))
            r = rx(6)
            draw.ellipse([nx - r, ny - r, nx + r, ny + r], fill=TERRACOTTA if i % 4 == 3 else (NAVY if is_light else WHITE))
        draw.text((cx, ry(108)), "FROM AI ADOPTION TO AI INTELLIGENCE.", fill=NAVY if is_light else WHITE, font=fonts["h2"], anchor="mm")

    elif sid == 5:
        _draw_tarkaya_mark(draw, rx(110), ry(62), rx(42))
        draw.text((rx(168), ry(83)), "TARKAYA WORKSPACE", fill=NAVY, font=fonts["h2"], anchor="lm")
        stages = ["1. INTAKE", "2. CLASSIFY", "3. RULES MAP", "4. DPIA / DOCS", "5. RELEASE GATE"]
        active = min(4, int(p * 5.2))
        for i, st in enumerate(stages):
            sx_pos = rx(110 + i * 214)
            fill_c = TERRACOTTA if i == 4 and i <= active else (NAVY if i <= active else STONE)
            txt_c = WHITE if i <= active else MUTED
            draw.rectangle([sx_pos, ry(140), sx_pos + rx(196), ry(192)], fill=fill_c, outline=BORDER)
            draw.text((sx_pos + rx(98), ry(166)), st, fill=txt_c, font=fonts["mono_sm"], anchor="mm")

        draw.rectangle([rx(110), ry(226), rx(620), ry(505)], fill=WHITE, outline=NAVY, width=max(1, rx(2)))
        draw.text((rx(134), ry(256)), "GLOBAL AI RULES · AUTOMATIC REVIEW HOLDS", fill=TERRACOTTA, font=fonts["mono_sm"])
        for ri, row in enumerate(["EU AI Act · Annex III Risk Classifier", "Colorado AI Act & California ADMT", "Key-Masked Read-Only Repo Scans", "Human-in-the-Loop Sign-Off"]):
            draw.rectangle([rx(134), ry(302 + ri * 46), rx(142), ry(310 + ri * 46)], fill=TERRACOTTA)
            draw.text((rx(154), ry(306 + ri * 46)), row, fill=NAVY, font=fonts["body"], anchor="lm")

        draw.rectangle([rx(660), ry(226), rx(1170), ry(505)], fill=WHITE, outline=NAVY, width=max(1, rx(2)))
        draw.text((rx(684), ry(256)), "AUDIT-READY COMPLIANCE DOCUMENTS", fill=NAVY, font=fonts["mono_sm"])
        for ri, row in enumerate(["GDPR Art. 35 DPIA · Generated", "AI System Inventory & Cost Ledger", "Deterministic Release Gate Report"]):
            y0, y1 = ry(294 + ri * 64), ry(342 + ri * 64)
            draw.rectangle([rx(684), y0, rx(1146), y1], fill=IVORY, outline=BORDER)
            _draw_checkmark(draw, rx(702), y0 + ry(14), rx(16), FOREST)
            draw.text((rx(730), (y0 + y1) // 2), row, fill=NAVY, font=fonts["body"], anchor="lm")

        for pi, pl in enumerate(["DISCOVER.", "DIAGNOSE.", "PLAN.", "GOVERN."]):
            if lt >= pi * 2.4:
                draw.text((rx(230 + pi * 270), height - ry(145)), pl, fill=TERRACOTTA if pi == 3 else NAVY, font=fonts["mono_md"], anchor="mm")

    elif sid == 6:
        # Subtle connected-node motif behind centered brand lockup
        for i in range(6):
            ang = (i / 6.0) * math.pi * 2.0 + lt * 0.04
            nx = int(cx + math.cos(ang) * rx(340))
            ny = int(cy - ry(20) + math.sin(ang) * ry(180))
            draw.line([(cx, cy - ry(40)), (nx, ny)], fill=(224, 220, 212), width=1)
            r = rx(4)
            draw.ellipse([nx - r, ny - r, nx + r, ny + r], fill=TERRACOTTA if i % 2 == 0 else NAVY)

        _draw_tarkaya_mark(draw, cx - rx(36), cy - ry(175), rx(72))
        draw.text((cx, cy - ry(55)), "TARKAYA", fill=NAVY, font=fonts["h1"], anchor="mm")
        lw = rx(min(220, int(lt * 140)))
        draw.rectangle([cx - lw // 2, cy - ry(6), cx + lw // 2, cy - ry(2)], fill=TERRACOTTA)
        draw.text((cx, cy + ry(42)), "The all-in-one workspace to build and govern AI.", fill=NAVY, font=fonts["body_lg"], anchor="mm")
        draw.text((cx, cy + ry(88)), "Build with intelligence. Govern with confidence.", fill=MUTED, font=fonts["mono_md"], anchor="mm")
        draw.text((cx, cy + ry(136)), "tarkaya.com", fill=TERRACOTTA, font=fonts["mono_md"], anchor="mm")

    # Word-paced editorial captions inside bottom safe margin
    cap = _active_caption_phrase(t, timeline)
    if cap:
        cap_y = height - ry(44)
        draw.rectangle([cx - rx(430), cap_y - ry(20), cx + rx(430), cap_y + ry(20)], fill=(15, 23, 42))
        draw.text((cx, cap_y), cap, fill=WHITE, font=fonts["caption"], anchor="mm")

    # Bottom progress hairline
    draw.rectangle([0, height - ry(4), int((t / timeline[-1]["endSec"]) * width), height], fill=TERRACOTTA)
    return img.tobytes()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--width", type=int, default=1280)
    parser.add_argument("--height", type=int, default=720)
    parser.add_argument("--output", type=str, default="exports/tarkaya-brand-video-v2.mp4")
    parser.add_argument("--contact-sheet", type=str, default="exports/tarkaya-brand-video-v2-contact-sheet.png")
    args = parser.parse_args()

    out_mp4 = REPO_ROOT / args.output
    contact_sheet = REPO_ROOT / args.contact_sheet
    out_mp4.parent.mkdir(parents=True, exist_ok=True)
    if out_mp4.exists():
        out_mp4.unlink()

    scale = args.width / 1280.0
    fonts = {
        "h1": _load_font(int(round(52 * scale)), bold=True),
        "h2": _load_font(int(round(38 * scale)), bold=True),
        "body": _load_font(int(round(18 * scale)), bold=False),
        "body_bold": _load_font(int(round(20 * scale)), bold=True),
        "body_lg": _load_font(int(round(26 * scale)), bold=False),
        "caption": _load_font(int(round(18 * scale)), bold=False),
        "mono_md": _load_font(int(round(20 * scale)), bold=True, mono=True),
        "mono_sm": _load_font(int(round(14 * scale)), bold=True, mono=True),
        "mono_xs": _load_font(int(round(11 * scale)), bold=False, mono=True),
    }

    with tempfile.TemporaryDirectory(prefix="tarkaya_render_") as tmp:
        work_dir = Path(tmp)
        master_vo, segments = synthesize_continuous_narration(work_dir)
        timeline, total_dur = build_scene_timeline(segments)
        audio_wav = generate_score_and_mix(master_vo, timeline, total_dur, work_dir)

        ffmpeg = _find_tool("ffmpeg")
        total_frames = int(math.ceil(total_dur * FPS))
        cmd = [
            ffmpeg, "-y", "-f", "rawvideo", "-vcodec", "rawvideo",
            "-s", f"{args.width}x{args.height}", "-pix_fmt", "rgb24", "-r", str(FPS),
            "-i", "-", "-i", str(audio_wav),
            "-c:v", "libx264", "-pix_fmt", "yuv420p", "-preset", "fast",
            "-af", "loudnorm=I=-14:TP=-1.5:LRA=11",
            "-c:a", "aac", "-b:a", "192k", "-ar", str(SAMPLE_RATE), "-ac", "2",
            "-movflags", "+faststart", "-shortest", str(out_mp4),
        ]

        ffmpeg_log_path = work_dir / "ffmpeg_encode.log"
        ret = -1
        with open(ffmpeg_log_path, "wb") as log_file:
            proc = subprocess.Popen(
                cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=log_file, env=_build_env_with_ffmpeg()
            )
            try:
                assert proc.stdin is not None
                for f_idx in range(total_frames):
                    proc.stdin.write(render_frame(f_idx / FPS, timeline, fonts, args.width, args.height))
                proc.stdin.flush()
                proc.stdin.close()
                proc.stdin = None
                ret = proc.wait()
            except Exception:
                if proc.poll() is None:
                    proc.kill()
                    proc.wait()
                raise
            finally:
                if proc.stdin is not None:
                    try:
                        proc.stdin.close()
                    except OSError:
                        pass

        if ret != 0:
            stderr_tail = ffmpeg_log_path.read_text(encoding="utf-8", errors="replace")[-2000:]
            raise RuntimeError(f"FFmpeg encode failed ({ret}): {stderr_tail}")

        youtube_profile = (
            "youtube_720p"
            if (args.width == 1280 and args.height == 720)
            else ("youtube_1080p" if (args.width == 1920 and args.height == 1080) else None)
        )
        qa = inspect_video_qa(
            str(out_mp4),
            expected_narration_duration_sec=timeline[-1]["voEndSec"],
            scene_count=len(timeline),
            contact_sheet_path=str(contact_sheet),
            youtube_profile=youtube_profile,
        )
        print(json.dumps({
            "ffmpeg_exit_code": ret,
            "resolution": f"{args.width}x{args.height}",
            "output_bytes": out_mp4.stat().st_size,
            "timeline": timeline,
            "qa": qa,
        }, indent=2))


if __name__ == "__main__":
    main()
