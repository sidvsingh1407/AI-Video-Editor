import lottie, { type AnimationItem } from 'lottie-web';
import type { SynthesizedScene } from '../types';
import type { AnimePalette } from './animeVrmRenderer';

interface CachedLottie {
  key: string;
  canvas: HTMLCanvasElement;
  anim: AnimationItem;
  totalFrames: number;
  frameRate: number;
}

const lottieCache = new Map<string, CachedLottie>();

/**
 * Built-in minimal valid Lottie v5 JSON (rotating cel-shaded star & pulsing ring)
 * so Lottie Vector Animation works out of the box with zero external files.
 */
export function createDefaultAnimeLottieData(): Record<string, unknown> {
  return {
    v: '5.9.0',
    fr: 30,
    ip: 0,
    op: 90,
    w: 512,
    h: 512,
    nm: 'NovaCutAnimePulse',
    ddd: 0,
    assets: [],
    layers: [
      {
        ddd: 0,
        ind: 1,
        ty: 4,
        nm: 'RotatingStar',
        sr: 1,
        ks: {
          o: { a: 0, k: 95 },
          r: {
            a: 1,
            k: [
              { t: 0, s: [0], e: [360] },
              { t: 90, s: [360] },
            ],
          },
          p: { a: 0, k: [256, 256, 0] },
          a: { a: 0, k: [0, 0, 0] },
          s: {
            a: 1,
            k: [
              { t: 0, s: [85, 85, 100], e: [115, 115, 100] },
              { t: 45, s: [115, 115, 100], e: [85, 85, 100] },
              { t: 90, s: [85, 85, 100] },
            ],
          },
        },
        shapes: [
          {
            ty: 'sr',
            sy: 1,
            d: 1,
            pt: { a: 0, k: 6 },
            p: { a: 0, k: [0, 0] },
            r: { a: 0, k: 0 },
            ir: { a: 0, k: 56 },
            is: { a: 0, k: 0 },
            or: { a: 0, k: 120 },
            os: { a: 0, k: 12 },
          },
          {
            ty: 'fl',
            c: { a: 0, k: [0.22, 0.74, 0.97, 0.25] },
            o: { a: 0, k: 100 },
          },
          {
            ty: 'st',
            c: { a: 0, k: [0.22, 0.74, 0.97, 1] },
            o: { a: 0, k: 100 },
            w: { a: 0, k: 6 },
          },
        ],
        ip: 0,
        op: 90,
        st: 0,
      },
      {
        ddd: 0,
        ind: 2,
        ty: 4,
        nm: 'OuterOrbitRing',
        sr: 1,
        ks: {
          o: { a: 0, k: 85 },
          r: {
            a: 1,
            k: [
              { t: 0, s: [360], e: [0] },
              { t: 90, s: [0] },
            ],
          },
          p: { a: 0, k: [256, 256, 0] },
          a: { a: 0, k: [0, 0, 0] },
          s: { a: 0, k: [100, 100, 100] },
        },
        shapes: [
          {
            ty: 'el',
            d: 1,
            s: { a: 0, k: [320, 320] },
            p: { a: 0, k: [0, 0] },
          },
          {
            ty: 'st',
            c: { a: 0, k: [0.96, 0.25, 0.37, 0.9] },
            o: { a: 0, k: 100 },
            w: { a: 0, k: 8 },
            d: [{ n: 'd', nm: 'dash', v: { a: 0, k: 24 } }, { n: 'g', nm: 'gap', v: { a: 0, k: 18 } }],
          },
        ],
        ip: 0,
        op: 90,
        st: 0,
      },
    ],
  };
}

function getOrCreateLottie(scene: SynthesizedScene): CachedLottie | null {
  if (typeof document === 'undefined') return null;
  const customData = scene.customAsset?.kind === 'lottie' ? scene.customAsset.lottieData : undefined;
  const key = customData ? `${scene.id}:${scene.customAsset?.fileName}` : `${scene.id}:default`;

  const existing = lottieCache.get(key);
  if (existing) return existing;

  const animationData = customData || createDefaultAnimeLottieData();
  const w = typeof animationData.w === 'number' && animationData.w > 0 ? animationData.w : 512;
  const h = typeof animationData.h === 'number' && animationData.h > 0 ? animationData.h : 512;

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const offCtx = canvas.getContext('2d');
  if (!offCtx) return null;

  try {
    const anim = lottie.loadAnimation<'canvas'>({
      container: canvas,
      renderer: 'canvas',
      loop: true,
      autoplay: false,
      animationData: JSON.parse(JSON.stringify(animationData)),
      rendererSettings: {
        context: offCtx,
        clearCanvas: true,
      },
    });
    const entry: CachedLottie = {
      key,
      canvas,
      anim,
      totalFrames: Math.max(1, anim.totalFrames || 90),
      frameRate: Math.max(1, anim.frameRate || 30),
    };
    lottieCache.set(key, entry);
    return entry;
  } catch {
    return null;
  }
}

export function drawLottieScene(
  ctx: CanvasRenderingContext2D,
  scene: SynthesizedScene,
  width: number,
  height: number,
  progress: number,
  palette: AnimePalette,
  localTime: number,
  audioEnergy: number
): void {
  const isPortrait = height > width;
  const entry = getOrCreateLottie(scene);

  const boxSize = Math.min(width, height) * (isPortrait ? 0.62 : 0.52);
  const cx = isPortrait ? width * 0.5 : width * 0.34;
  const cy = isPortrait ? height * 0.38 : height * 0.52;

  if (entry) {
    const frame = (localTime * entry.frameRate) % entry.totalFrames;
    entry.anim.goToAndStop(frame, true);
    const pulse = 1 + audioEnergy * 0.08;
    const drawW = boxSize * pulse;
    const drawH = (boxSize * (entry.canvas.height / Math.max(1, entry.canvas.width))) * pulse;
    ctx.drawImage(entry.canvas, cx - drawW / 2, cy - drawH / 2, drawW, drawH);
  } else {
    // Minimal fallback ring if canvas context unavailable
    ctx.save();
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(cx, cy, boxSize * 0.35, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }

  // Render visualElements badges alongside Lottie animation
  const items = scene.visualElements.slice(0, 4);
  const startX = isPortrait ? width * 0.1 : width * 0.58;
  const cardW = isPortrait ? width * 0.8 : width * 0.34;
  const startY = isPortrait ? height * 0.66 : height * 0.28;
  const gap = isPortrait ? 52 : 70;

  items.forEach((label, idx) => {
    const enter = Math.min(1, Math.max(0, (progress - idx * 0.12) / 0.25));
    if (enter <= 0.01) return;
    const y = startY + idx * gap + (1 - enter) * 14;

    ctx.save();
    ctx.globalAlpha = enter;
    ctx.fillStyle = palette.cardBg;
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(startX, y, cardW, isPortrait ? 42 : 52, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = palette.text;
    ctx.font = `600 ${isPortrait ? 15 : 17}px "Space Grotesk", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, startX + 18, y + (isPortrait ? 21 : 26), cardW - 32);
    ctx.restore();
  });
}
