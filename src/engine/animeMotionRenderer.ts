import { createTimeline, type Timeline } from 'animejs';
import type { SynthesizedScene } from '../types';
import type { AnimePalette } from './animeVrmRenderer';

interface AnimeMotionState {
  burstScale: number;
  slashAngle: number;
  cardOffset: number;
  ringAlpha: number;
}

const timelineCache = new Map<string, { state: AnimeMotionState; tl: Timeline; durationMs: number }>();

function getOrCreateAnimeTimeline(sceneId: string, durationSec: number) {
  const durationMs = Math.max(1500, Math.round(durationSec * 1000));
  const key = `${sceneId}:${durationMs}`;
  const existing = timelineCache.get(key);
  if (existing) return existing;

  const state: AnimeMotionState = {
    burstScale: 0.4,
    slashAngle: -0.6,
    cardOffset: 40,
    ringAlpha: 0.2,
  };

  const tl = createTimeline({
    autoplay: false,
    defaults: { ease: 'outExpo' },
  });

  tl.add(state, {
    burstScale: [0.35, 1.08, 0.96],
    slashAngle: [-0.8, 0.35],
    cardOffset: [48, 0],
    ringAlpha: [0.15, 0.95],
    duration: Math.min(1800, durationMs * 0.55),
  }).add(state, {
    burstScale: [0.96, 1.05, 0.98],
    slashAngle: [0.35, 0.55],
    duration: Math.max(400, durationMs * 0.45),
  });

  const entry = { state, tl, durationMs };
  timelineCache.set(key, entry);
  return entry;
}

export function drawAnimeMotionScene(
  ctx: CanvasRenderingContext2D,
  scene: SynthesizedScene,
  width: number,
  height: number,
  progress: number,
  palette: AnimePalette,
  timeSec: number,
  localTime: number,
  audioEnergy: number
): void {
  const isPortrait = height > width;
  const cx = width * 0.5;
  const cy = isPortrait ? height * 0.39 : height * 0.48;

  const { state, tl } = getOrCreateAnimeTimeline(scene.id, scene.actualDurationSec || 4);
  tl.seek(Math.max(0, localTime * 1000));

  ctx.save();

  // 1. Manga / Anime radial speedlines
  const lineCount = 36;
  const outerR = Math.hypot(width, height) * 0.65;
  const innerR = Math.min(width, height) * (0.24 + audioEnergy * 0.05);
  ctx.strokeStyle = palette.accent;
  for (let i = 0; i < lineCount; i++) {
    const a = (i / lineCount) * Math.PI * 2 + timeSec * 0.18;
    const wobble = Math.sin(timeSec * 8 + i * 1.7) * 0.015;
    ctx.globalAlpha = 0.14 + ((i % 3) * 0.08);
    ctx.lineWidth = i % 4 === 0 ? 3 : 1.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a + wobble) * innerR, cy + Math.sin(a + wobble) * innerR);
    ctx.lineTo(cx + Math.cos(a) * outerR, cy + Math.sin(a) * outerR);
    ctx.stroke();
  }

  // 2. Cel-shaded energy core + anime slash arcs driven by Anime.js timeline state
  const coreR = Math.min(width, height) * 0.16 * state.burstScale * (1 + audioEnergy * 0.14);
  ctx.globalAlpha = state.ringAlpha;
  ctx.fillStyle = palette.cardBg;
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, coreR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Dynamic cel-shaded katana/energy arcs
  for (let arc = 0; arc < 2; arc++) {
    const r = coreR * (1.28 + arc * 0.28);
    const startA = state.slashAngle + arc * Math.PI + timeSec * (arc === 0 ? 1.4 : -1.1);
    ctx.strokeStyle = arc === 0 ? palette.accent : palette.text;
    ctx.lineWidth = arc === 0 ? 6 : 3;
    ctx.beginPath();
    ctx.arc(cx, cy, r, startA, startA + Math.PI * 0.68);
    ctx.stroke();
  }

  // Center impact star
  ctx.fillStyle = palette.accent;
  ctx.beginPath();
  const spikes = 8;
  for (let i = 0; i < spikes * 2; i++) {
    const rad = i % 2 === 0 ? coreR * 0.62 : coreR * 0.25;
    const ang = (i / (spikes * 2)) * Math.PI * 2 + timeSec * 0.8;
    const sx = cx + Math.cos(ang) * rad;
    const sy = cy + Math.sin(ang) * rad;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.closePath();
  ctx.fill();

  ctx.restore();

  // 3. Manga-styled skewed action callout panels from visualElements
  const labels = scene.visualElements.slice(0, 3);
  labels.forEach((label, idx) => {
    const enter = Math.min(1, Math.max(0, (progress - idx * 0.14) / 0.24));
    if (enter <= 0.01) return;

    const bw = isPortrait ? width * 0.76 : width * 0.26;
    const bx = isPortrait
      ? width * 0.12
      : width * (0.09 + idx * 0.28);
    const by =
      (isPortrait ? height * (0.64 + idx * 0.085) : height * 0.72) +
      state.cardOffset * (1 - enter);

    ctx.save();
    ctx.globalAlpha = enter;
    ctx.translate(bx + bw / 2, by + 24);
    ctx.transform(1, 0, -0.14, 1, 0, 0); // Manga skew
    ctx.fillStyle = palette.cardBg;
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.rect(-bw / 2, -24, bw, 48);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = palette.text;
    ctx.font = '800 17px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label.toUpperCase(), 0, 0, bw - 24);
    ctx.restore();
  });
}
