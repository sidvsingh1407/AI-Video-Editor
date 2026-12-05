import { Rive } from '@rive-app/canvas';
import type { SynthesizedScene } from '../types';
import type { AnimePalette } from './animeVrmRenderer';

interface CachedRive {
  key: string;
  canvas: HTMLCanvasElement;
  rive: Rive;
  ready: boolean;
}

const riveCache = new Map<string, CachedRive>();

function getOrCreateRive(scene: SynthesizedScene): CachedRive | null {
  if (typeof document === 'undefined') return null;
  if (scene.customAsset?.kind !== 'rive' || !scene.customAsset.riveBuffer) return null;

  const key = `${scene.id}:${scene.customAsset.fileName}`;
  const existing = riveCache.get(key);
  if (existing) return existing;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;

  const entry: CachedRive = {
    key,
    canvas,
    ready: false,
    rive: null as unknown as Rive,
  };

  try {
    const rive = new Rive({
      buffer: scene.customAsset.riveBuffer.slice(0),
      canvas,
      autoplay: true,
      onLoad: () => {
        entry.ready = true;
        rive.resizeDrawingSurfaceToCanvas();
      },
    });
    entry.rive = rive;
    riveCache.set(key, entry);
    return entry;
  } catch {
    return null;
  }
}

export function drawRiveScene(
  ctx: CanvasRenderingContext2D,
  scene: SynthesizedScene,
  width: number,
  height: number,
  progress: number,
  palette: AnimePalette,
  timeSec: number,
  audioEnergy: number
): void {
  const isPortrait = height > width;
  const cx = isPortrait ? width * 0.5 : width * 0.34;
  const cy = isPortrait ? height * 0.4 : height * 0.52;
  const boxSize = Math.min(width, height) * (isPortrait ? 0.62 : 0.52);

  const entry = getOrCreateRive(scene);
  if (entry && entry.ready) {
    ctx.drawImage(entry.canvas, cx - boxSize / 2, cy - boxSize / 2, boxSize, boxSize);
  } else {
    // Procedural Rive-style bone/node state-machine preview when no .riv file is attached
    ctx.save();
    ctx.translate(cx, cy);
    const r = boxSize * 0.28 * (1 + audioEnergy * 0.12);
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(-r, -r, r * 2, r * 2, 24);
    ctx.stroke();

    // Animated bone/joint nodes
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + timeSec * 1.3;
      const nx = Math.cos(a) * r * 0.65;
      const ny = Math.sin(a) * r * 0.65;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(nx, ny);
      ctx.stroke();

      ctx.fillStyle = palette.text;
      ctx.beginPath();
      ctx.arc(nx, ny, 7, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.fillStyle = palette.text;
    ctx.globalAlpha = 0.72;
    ctx.font = '600 13px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      scene.customAsset?.kind === 'rive' ? 'Loading .riv...' : 'Rive Rig (Upload .riv or Preview)',
      0,
      r + 28
    );
    ctx.restore();
  }

  // Visual element cards
  const items = scene.visualElements.slice(0, 4);
  const startX = isPortrait ? width * 0.1 : width * 0.58;
  const cardW = isPortrait ? width * 0.8 : width * 0.34;
  const startY = isPortrait ? height * 0.68 : height * 0.28;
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
