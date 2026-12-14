import rough from 'roughjs';
import type { SynthesizedScene, TimelineBundle } from '../types';
import {
  applyCameraTransform,
  applySceneTransition,
  drawAmbientFx,
  resolveThemePalette,
  type ThemePalette,
} from './motionFx';
import { drawStickHuman } from './stickRig';
import { drawAnimeVrmScene } from './animeVrmRenderer';
import { drawLottieScene } from './lottieRenderer';
import { drawAnimeMotionScene } from './animeMotionRenderer';
import { drawRiveScene } from './riveRenderer';

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h) || 42;
}

function easeOutCubic(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - x, 3);
}

export function getAudioEnergyAtTime(timeline: TimelineBundle, timeSec: number): number {
  const env = timeline.audioEnvelope;
  const hz = timeline.envelopeSampleRateHz || 20;
  if (!env || env.length === 0) return 0.2;
  const idx = Math.max(0, Math.min(env.length - 1, Math.floor(timeSec * hz)));
  return env[idx] ?? 0.2;
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number
): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function drawCoverMedia(
  ctx: CanvasRenderingContext2D,
  media: HTMLVideoElement | HTMLImageElement,
  width: number,
  height: number,
  zoom = 1.0
) {
  const srcW = media instanceof HTMLVideoElement ? media.videoWidth : media.naturalWidth;
  const srcH = media instanceof HTMLVideoElement ? media.videoHeight : media.naturalHeight;
  if (!srcW || !srcH) return;

  const scale = Math.max(width / srcW, height / srcH) * zoom;
  const drawW = srcW * scale;
  const drawH = srcH * scale;
  const dx = (width - drawW) / 2;
  const dy = (height - drawH) / 2;
  ctx.drawImage(media, dx, dy, drawW, drawH);
}

function drawRoughSketchElements(
  ctx: CanvasRenderingContext2D,
  scene: SynthesizedScene,
  width: number,
  height: number,
  progress: number,
  palette: ThemePalette,
  timeSec: number,
  audioEnergy: number,
  includeCornerStick = true
) {
  const rc = rough.canvas(ctx.canvas);
  const seed = hashSeed(scene.id);
  const elements = scene.visualElements.slice(0, 5);
  const count = elements.length || 1;
  const isPortrait = height > width;

  const cols = isPortrait ? 1 : Math.min(count, 3);
  const rows = Math.ceil(count / cols);
  const padX = width * 0.08;
  const startY = height * 0.24;
  const areaW = width - padX * 2;
  const areaH = height * 0.46;
  const cellW = areaW / cols;
  const cellH = areaH / rows;

  elements.forEach((label, idx) => {
    const revealStart = (idx / count) * 0.55;
    const alpha = easeOutCubic((progress - revealStart) / 0.25);
    if (alpha <= 0.01) return;

    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const boxW = isPortrait ? Math.min(cellW * 0.9, width * 0.84) : Math.min(cellW * 0.84, width * 0.42);
    const boxH = Math.min(cellH * 0.76, isPortrait ? height * 0.13 : height * 0.19);
    const cx = padX + col * cellW + cellW / 2;
    const cy = startY + row * cellH + cellH / 2;
    const x = cx - boxW / 2;
    const y = cy - boxH / 2 + (1 - alpha) * 14;

    ctx.save();
    ctx.globalAlpha = alpha;

    rc.rectangle(x, y, boxW, boxH, {
      seed: seed + idx * 17,
      roughness: 1.8,
      stroke: palette.accent,
      strokeWidth: 2.2,
      fill: palette.isLight ? 'rgba(37, 99, 235, 0.06)' : 'rgba(255,255,255,0.06)',
      fillStyle: 'hachure',
      hachureGap: 10,
    });

    if (idx < count - 1 && col < cols - 1) {
      rc.line(x + boxW + 4, cy, x + cellW - (cellW - boxW) * 0.5 - 4, cy, {
        seed: seed + idx * 31,
        stroke: palette.mutedText,
        strokeWidth: 1.8,
        roughness: 1.4,
      });
    }

    ctx.fillStyle = palette.text;
    ctx.font = `600 ${Math.round(Math.max(18, Math.min(26, boxW * 0.08)))}px "Space Grotesk", "Inter", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const lines = wrapTextLines(ctx, label, boxW * 0.86).slice(0, 2);
    const lineH = 28;
    const textStartY = y + boxH / 2 - ((lines.length - 1) * lineH) / 2;
    lines.forEach((line, lIdx) => {
      ctx.fillText(line, cx, textStartY + lIdx * lineH);
    });

    ctx.restore();
  });

  if (includeCornerStick && width >= 640) {
    drawStickHuman(ctx, {
      x: isPortrait ? width * 0.83 : width * 0.11,
      y: isPortrait ? height * 0.65 : height * 0.65,
      scale: isPortrait ? 0.62 : 0.72,
      pose: scene.stickPose || 'explain',
      timeSec,
      audioEnergy,
      strokeColor: palette.text,
      accentColor: palette.accent,
      seed: seed + 900,
    });
  }
}

function drawStickCharacterScene(
  ctx: CanvasRenderingContext2D,
  scene: SynthesizedScene,
  width: number,
  height: number,
  progress: number,
  palette: ThemePalette,
  timeSec: number,
  audioEnergy: number
) {
  const seed = hashSeed(scene.id);
  const isPortrait = height > width;
  const rc = rough.canvas(ctx.canvas);

  // Hero Stick Presenter
  drawStickHuman(ctx, {
    x: isPortrait ? width * 0.5 : width * 0.25,
    y: isPortrait ? height * 0.34 : height * 0.5,
    scale: isPortrait ? 1.15 : 1.4,
    pose: scene.stickPose || 'explain',
    timeSec,
    audioEnergy,
    strokeColor: palette.text,
    accentColor: palette.accent,
    seed,
  });

  // Right / Lower hand-drawn callout cards
  const elements = scene.visualElements.slice(0, 3);
  const startX = isPortrait ? width * 0.12 : width * 0.45;
  const cardW = isPortrait ? width * 0.76 : width * 0.46;
  const startY = isPortrait ? height * 0.52 : height * 0.25;

  elements.forEach((label, idx) => {
    const enter = easeOutCubic((progress - idx * 0.16) / 0.25);
    if (enter <= 0.01) return;

    const cardH = 68;
    const y = startY + idx * 88 + (1 - enter) * 14;
    ctx.save();
    ctx.globalAlpha = enter;
    rc.rectangle(startX, y, cardW, cardH, {
      seed: seed + 100 + idx * 19,
      roughness: 1.6,
      stroke: palette.accent,
      strokeWidth: 2,
      fill: palette.cardBg,
      fillStyle: 'solid',
    });

    ctx.fillStyle = palette.text;
    ctx.font = `600 ${Math.round(Math.max(18, width * 0.021))}px "Space Grotesk", "Inter", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, startX + 22, y + cardH / 2, cardW - 40);
    ctx.restore();
  });
}

function drawKineticElements(
  ctx: CanvasRenderingContext2D,
  scene: SynthesizedScene,
  width: number,
  height: number,
  progress: number,
  palette: ThemePalette
) {
  const isPortrait = height > width;
  const elements = scene.visualElements.slice(0, 4);
  const startY = isPortrait ? height * 0.24 : height * 0.28;
  const stepY = isPortrait ? Math.min(height * 0.12, 128) : Math.min(height * 0.13, 92);
  const fontSize = Math.round(
    isPortrait ? Math.max(26, Math.min(34, width * 0.044)) : Math.max(24, width * 0.032)
  );

  elements.forEach((item, idx) => {
    const enter = easeOutCubic((progress - idx * 0.14) / 0.28);
    if (enter <= 0.01) return;

    ctx.save();
    ctx.globalAlpha = enter;
    const xOffset = (1 - enter) * -36;
    const y = startY + idx * stepY;

    ctx.fillStyle = palette.accent;
    ctx.fillRect(width * 0.09 + xOffset, y - 16, 7, 34);

    ctx.fillStyle = palette.text;
    ctx.font = `700 ${fontSize}px "Space Grotesk", "Inter", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const lines = wrapTextLines(ctx, item, width * 0.76).slice(0, 2);
    lines.forEach((line, lIdx) => {
      ctx.fillText(line, width * 0.09 + 24 + xOffset, y + lIdx * (fontSize * 1.18));
    });
    ctx.restore();
  });
}

function drawDataChartScene(
  ctx: CanvasRenderingContext2D,
  scene: SynthesizedScene,
  width: number,
  height: number,
  progress: number,
  palette: ThemePalette
) {
  const items = scene.visualElements.slice(0, 5).map((raw, idx) => {
    const match = raw.match(/(-?\d+(?:\.\d+)?)/);
    const val = match ? Math.abs(parseFloat(match[1])) : 35 + idx * 18;
    const label = raw.replace(/:\s*-?\d+(?:\.\d+)?%?/, '').trim() || `Metric ${idx + 1}`;
    return { label, value: val, raw };
  });

  const maxVal = Math.max(10, ...items.map((d) => d.value));
  const anim = easeOutCubic(progress / 0.65);

  const chartX = width * 0.12;
  const chartY = height * 0.25;
  const chartW = width * 0.76;
  const chartH = height * 0.44;
  const colW = chartW / items.length;
  const barW = Math.min(colW * 0.54, 108);

  ctx.save();
  // Subtle horizontal reference gridlines
  ctx.strokeStyle = palette.isLight ? 'rgba(15, 23, 42, 0.08)' : 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 1;
  for (let g = 1; g <= 3; g++) {
    const gy = chartY + chartH - (chartH * g) / 3;
    ctx.beginPath();
    ctx.moveTo(chartX, gy);
    ctx.lineTo(chartX + chartW, gy);
    ctx.stroke();
  }

  // Baseline axis
  ctx.strokeStyle = palette.mutedText;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(chartX, chartY + chartH);
  ctx.lineTo(chartX + chartW, chartY + chartH);
  ctx.stroke();

  const linePts: Array<{ x: number; y: number }> = [];

  items.forEach((item, idx) => {
    const barH = (item.value / maxVal) * (chartH * 0.85) * anim;
    const bx = chartX + idx * colW + (colW - barW) / 2;
    const by = chartY + chartH - barH;
    linePts.push({ x: bx + barW / 2, y: by });

    const barGrad = ctx.createLinearGradient(0, by, 0, chartY + chartH);
    barGrad.addColorStop(0, palette.accent);
    barGrad.addColorStop(1, palette.cardBg);
    ctx.fillStyle = barGrad;
    ctx.globalAlpha = 0.92;
    ctx.beginPath();
    ctx.roundRect(bx, by, barW, Math.max(4, barH), [8, 8, 0, 0]);
    ctx.fill();

    // Animated value readout
    ctx.globalAlpha = 1;
    ctx.fillStyle = palette.text;
    ctx.font = `700 ${Math.round(Math.max(18, width * 0.02))}px "Space Grotesk", monospace`;
    ctx.textAlign = 'center';
    const shownVal = Math.round(item.value * anim);
    const suffix = item.raw.includes('%') ? '%' : '';
    ctx.fillText(`${shownVal}${suffix}`, bx + barW / 2, by - 14);

    // Label below axis
    ctx.fillStyle = palette.mutedText;
    ctx.font = `600 ${Math.round(Math.max(14, width * 0.015))}px "Inter", sans-serif`;
    ctx.fillText(item.label, bx + barW / 2, chartY + chartH + 24, colW * 0.9);
  });

  // Overlay trend line across peaks
  if (linePts.length >= 2) {
    ctx.strokeStyle = palette.text;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    linePts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.stroke();
  }

  ctx.restore();
}

function drawProductUiScene(
  ctx: CanvasRenderingContext2D,
  scene: SynthesizedScene,
  width: number,
  height: number,
  progress: number,
  palette: ThemePalette,
  timeSec: number
) {
  const isPortrait = height > width;
  const elements = scene.visualElements.filter(Boolean).slice(0, 6);
  const rawJoined = elements.join(' | ');

  // Mode A: Before / After Comparison UI (e.g. Prompt Improver)
  const beforeItem = elements.find((e) => /^before\s*:/i.test(e));
  const afterItem = elements.find((e) => /^after\s*:/i.test(e));
  if (beforeItem && afterItem) {
    const enter = easeOutCubic(progress / 0.45);
    const padX = width * 0.08;
    const panelY = isPortrait ? height * 0.22 : height * 0.26;
    const panelH = isPortrait ? height * 0.21 : height * 0.42;
    const panelW = isPortrait ? width * 0.84 : width * 0.38;

    const beforeText = beforeItem.replace(/^before\s*:\s*/i, '');
    const afterText = afterItem.replace(/^after\s*:\s*/i, '');

    ctx.save();
    ctx.globalAlpha = enter;

    // Left / Top BEFORE card
    ctx.fillStyle = 'rgba(30, 20, 28, 0.86)';
    ctx.strokeStyle = '#fb7185';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(padX, panelY, panelW, panelH, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#fb7185';
    ctx.font = '700 13px "Space Grotesk", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('BEFORE · VAGUE PROMPT', padX + 20, panelY + 30);

    ctx.fillStyle = '#fecdd3';
    ctx.font = `500 ${Math.round(Math.max(17, width * 0.017))}px "Inter", sans-serif`;
    wrapTextLines(ctx, beforeText, panelW - 40)
      .slice(0, 4)
      .forEach((line, lIdx) => {
        ctx.fillText(line, padX + 20, panelY + 68 + lIdx * 28);
      });

    // Animated transition arrow
    const arrowEnter = easeOutCubic((progress - 0.22) / 0.3);
    ctx.save();
    ctx.globalAlpha = arrowEnter;
    ctx.fillStyle = palette.accent;
    ctx.font = '700 28px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (isPortrait) {
      ctx.fillText('↓', width * 0.5, panelY + panelH + 24);
    } else {
      ctx.fillText('→', width * 0.5, panelY + panelH / 2);
    }
    ctx.restore();

    // Right / Bottom AFTER card
    const afterX = isPortrait ? padX : width - padX - panelW;
    const afterY = isPortrait ? panelY + panelH + 48 : panelY;
    ctx.globalAlpha = easeOutCubic((progress - 0.18) / 0.4);
    ctx.fillStyle = 'rgba(10, 28, 26, 0.9)';
    ctx.strokeStyle = '#34d399';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.roundRect(afterX, afterY, panelW, panelH, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#34d399';
    ctx.font = '700 13px "Space Grotesk", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('AFTER · CLEAR & HIGH-SIGNAL', afterX + 20, afterY + 30);

    ctx.fillStyle = '#ecfdf5';
    ctx.font = `600 ${Math.round(Math.max(17, width * 0.017))}px "Inter", sans-serif`;
    wrapTextLines(ctx, afterText, panelW - 40)
      .slice(0, 4)
      .forEach((line, lIdx) => {
        ctx.fillText(line, afterX + 20, afterY + 68 + lIdx * 28);
      });

    ctx.restore();
    return;
  }

  // Mode B: Connected Workflow Node Pipeline (e.g. Workflow Diagnostic)
  if (/^flow\s*:/i.test(rawJoined) || rawJoined.includes('->')) {
    const steps = (elements.length === 1 ? elements[0].split('->') : elements)
      .map((s) => s.replace(/^flow\s*:\s*/i, '').trim())
      .filter(Boolean)
      .slice(0, 5);
    const n = steps.length || 1;

    ctx.save();
    // SaaS window container
    const winX = width * 0.07;
    const winY = height * 0.23;
    const winW = width * 0.86;
    const winH = height * 0.46;
    ctx.fillStyle = palette.cardBg;
    ctx.strokeStyle = palette.isLight ? 'rgba(15,23,42,0.14)' : 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(winX, winY, winW, winH, 16);
    ctx.fill();
    ctx.stroke();

    const stepW = (winW - 60) / n;
    const nodeW = Math.min(stepW * 0.78, 195);
    const nodeH = isPortrait ? 64 : 112;
    const cy = winY + winH * 0.52;

    steps.forEach((step, idx) => {
      const enter = easeOutCubic((progress - idx * 0.12) / 0.25);
      const isAlert = /slow|break|bottleneck|fail|error|warn|!/i.test(step);
      const cleanLabel = step.replace(/^\[!\]\s*/i, '');
      const nx = winX + 30 + idx * stepW + (stepW - nodeW) / 2;
      const ny = cy - nodeH / 2;

      if (idx < n - 1) {
        const lineX1 = nx + nodeW;
        const lineX2 = winX + 30 + (idx + 1) * stepW + (stepW - nodeW) / 2;
        ctx.strokeStyle = isAlert ? '#fb7185' : palette.accent;
        ctx.globalAlpha = 0.55 * enter;
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(lineX1, cy);
        ctx.lineTo(lineX2, cy);
        ctx.stroke();

        // Moving signal pulse along pipeline connector
        const flowT = (timeSec * 1.4 - idx * 0.3) % 1;
        if (flowT >= 0 && flowT <= 1) {
          ctx.fillStyle = isAlert ? '#fbbf24' : '#ffffff';
          ctx.globalAlpha = 0.9 * enter;
          ctx.beginPath();
          ctx.arc(lineX1 + (lineX2 - lineX1) * flowT, cy, 4.5, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.globalAlpha = enter;
      ctx.fillStyle = isAlert ? 'rgba(69, 18, 28, 0.92)' : 'rgba(15, 23, 42, 0.92)';
      ctx.strokeStyle = isAlert ? '#fb7185' : palette.accent;
      ctx.lineWidth = isAlert ? 2.5 : 1.8;
      ctx.beginPath();
      ctx.roundRect(nx, ny, nodeW, nodeH, 12);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isAlert ? '#fda4af' : palette.accent;
      ctx.font = '700 11px "Space Grotesk", monospace';
      ctx.textAlign = 'center';
      ctx.fillText(isAlert ? 'BOTTLENECK' : `STEP ${idx + 1}`, nx + nodeW / 2, ny + 26);

      ctx.fillStyle = '#f8fafc';
      ctx.font = '600 16px "Inter", sans-serif';
      wrapTextLines(ctx, cleanLabel, nodeW - 20)
        .slice(0, 2)
        .forEach((line, lIdx) => {
          ctx.fillText(line, nx + nodeW / 2, ny + 56 + lIdx * 22);
        });
    });

    ctx.restore();
    return;
  }

  // Mode C: Hero Brand / Health Gauge Reveal (e.g. Meet Tarkaya / CTA)
  if (/^hero\s*:/i.test(rawJoined)) {
    const cleanItems = elements.map((e) => e.replace(/^hero\s*:\s*/i, '').trim());
    const headline = cleanItems[0] || scene.overlayText || 'Brand';
    const subline = cleanItems[1] || '';
    const ctaText = cleanItems[2] || '';
    const enter = easeOutCubic(progress / 0.45);
    const cx = width * 0.5;
    const cy = isPortrait ? height * 0.37 : height * 0.42;

    ctx.save();
    ctx.globalAlpha = enter;

    // Soft radial brand aura
    const glow = ctx.createRadialGradient(cx, cy, 12, cx, cy, width * 0.32);
    glow.addColorStop(0, palette.accent);
    glow.addColorStop(1, 'transparent');
    ctx.save();
    ctx.globalAlpha = 0.2 * enter;
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();

    // Animated outer & inner health gauge ring
    const ringR = Math.min(width, height) * 0.13;
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(cx, cy - 36, ringR, 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 8;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(cx, cy - 36, ringR, -Math.PI / 2, -Math.PI / 2 + Math.PI * 1.72 * enter);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = `700 ${Math.round(Math.max(22, ringR * 0.52))}px "Space Grotesk", monospace`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`${Math.round(88 * enter)}%`, cx, cy - 36);

    ctx.fillStyle = palette.text;
    ctx.font = `700 ${Math.round(Math.max(34, width * 0.042))}px "Space Grotesk", sans-serif`;
    ctx.fillText(headline, cx, cy + ringR + 22);

    if (subline) {
      ctx.fillStyle = palette.mutedText;
      ctx.font = `500 ${Math.round(Math.max(18, width * 0.019))}px "Inter", sans-serif`;
      ctx.fillText(subline, cx, cy + ringR + 62);
    }

    if (ctaText) {
      const btnW = Math.min(width * 0.6, Math.max(240, ctaText.length * 14));
      const btnY = cy + ringR + 92;
      ctx.fillStyle = palette.accent;
      ctx.beginPath();
      ctx.roundRect(cx - btnW / 2, btnY, btnW, 44, 22);
      ctx.fill();
      ctx.fillStyle = '#090e1a';
      ctx.font = '700 17px "Space Grotesk", sans-serif';
      ctx.fillText(ctaText, cx, btnY + 22);
    }

    ctx.restore();
    return;
  }

  // Mode D: Default SaaS Dashboard / Status Cards Grid (Audit, AI Bills, Failure Intelligence, Dashboard)
  const cardItems = elements.length > 0 ? elements : ['AI Audit | Health Check'];
  const cols = isPortrait ? 1 : cardItems.length <= 2 ? cardItems.length : 2;
  const rows = Math.ceil(cardItems.length / cols);
  const gridX = width * 0.08;
  const gridY = height * 0.22;
  const gridW = width * 0.84;
  const gridH = height * 0.49;
  const gap = 18;
  const cardW = (gridW - gap * (cols - 1)) / cols;
  const cardH = Math.min(180, (gridH - gap * (rows - 1)) / rows);

  ctx.save();
  cardItems.forEach((raw, idx) => {
    const enter = easeOutCubic((progress - idx * 0.1) / 0.28);
    if (enter <= 0.01) return;

    const col = idx % cols;
    const row = Math.floor(idx / cols);
    const x = gridX + col * (cardW + gap);
    const y = gridY + row * (cardH + gap) + (1 - enter) * 14;

    const parts = raw.split('·').map((s) => s.trim());
    const cardTitle = parts[0] || raw;
    const cardMetric = parts[1] || '';
    const pctMatch = raw.match(/(\d+(?:\.\d+)?)%/);
    const isWarn = /bill|risk|fail|error|slow|waste|unused|timeout|alert|!/i.test(raw);
    const isGood = /ok|good|ready|clean|health|audit|✓|save|improv/i.test(raw);
    const cardAccent = isWarn ? '#fb7185' : isGood ? '#34d399' : palette.accent;

    ctx.save();
    ctx.globalAlpha = enter;
    ctx.fillStyle = palette.cardBg;
    ctx.strokeStyle = isWarn ? 'rgba(251, 113, 133, 0.45)' : 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.roundRect(x, y, cardW, cardH, 14);
    ctx.fill();
    ctx.stroke();

    // Status indicator dot
    ctx.fillStyle = cardAccent;
    ctx.beginPath();
    ctx.arc(x + 22, y + 28, 5.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = palette.text;
    ctx.font = `700 ${Math.round(Math.max(17, Math.min(22, cardW * 0.055)))}px "Space Grotesk", sans-serif`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(cardTitle.replace(/^\[!\]\s*/, ''), x + 38, y + 28, cardW - 56);

    if (cardMetric) {
      ctx.fillStyle = cardAccent;
      ctx.font = `600 ${Math.round(Math.max(15, Math.min(20, cardW * 0.048)))}px "Inter", sans-serif`;
      ctx.fillText(cardMetric, x + 22, y + cardH * 0.56, cardW - 44);
    }

    if (pctMatch) {
      const pct = Math.min(100, Math.max(8, parseFloat(pctMatch[1])));
      const barY = y + cardH - 28;
      ctx.fillStyle = 'rgba(255,255,255,0.1)';
      ctx.beginPath();
      ctx.roundRect(x + 22, barY, cardW - 44, 8, 4);
      ctx.fill();

      ctx.fillStyle = cardAccent;
      ctx.beginPath();
      ctx.roundRect(x + 22, barY, (cardW - 44) * (pct / 100) * enter, 8, 4);
      ctx.fill();
    }

    ctx.restore();
  });
  ctx.restore();
}

function drawCodeTerminalScene(
  ctx: CanvasRenderingContext2D,
  scene: SynthesizedScene,
  width: number,
  height: number,
  progress: number,
  palette: ThemePalette,
  timeSec: number
) {
  const lines = scene.visualElements.slice(0, 5);
  const winX = width * 0.1;
  const winY = height * 0.2;
  const winW = width * 0.8;
  const winH = height * 0.52;

  ctx.save();
  ctx.fillStyle = '#0d1117';
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(winX, winY, winW, winH, 14);
  ctx.fill();
  ctx.stroke();

  // Window header bar
  ctx.fillStyle = '#161b22';
  ctx.beginPath();
  ctx.roundRect(winX, winY, winW, 38, [14, 14, 0, 0]);
  ctx.fill();

  ['#ef4444', '#f59e0b', '#10b981'].forEach((c, idx) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(winX + 24 + idx * 20, winY + 19, 6, 0, Math.PI * 2);
    ctx.fill();
  });

  ctx.fillStyle = '#8b949e';
  ctx.font = '600 13px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText(scene.overlayText || 'workspace-cli', winX + winW / 2, winY + 23);

  // Typewriter reveal across all lines
  const fullChars = lines.reduce((sum, l) => sum + l.length, 0);
  const typedBudget = Math.floor(easeOutCubic(Math.min(1, progress / 0.78)) * fullChars);
  let remaining = typedBudget;

  ctx.textAlign = 'left';
  const fontSize = Math.round(Math.max(16, width * 0.019));
  ctx.font = `500 ${fontSize}px "JetBrains Mono", monospace`;

  lines.forEach((line, idx) => {
    if (remaining <= 0) return;
    const shown = line.slice(0, remaining);
    remaining -= line.length;

    const ly = winY + 84 + idx * (fontSize * 2.1);
    ctx.fillStyle = '#6e7681';
    ctx.fillText(`${idx + 1}`, winX + 24, ly);

    ctx.fillStyle = line.trim().startsWith('$')
      ? '#34d399'
      : line.includes('const') || line.includes('await')
        ? '#93c5fd'
        : '#f8fafc';
    ctx.fillText(shown, winX + 58, ly, winW - 84);

    if (remaining <= 0 && Math.floor(timeSec * 3) % 2 === 0) {
      const tw = ctx.measureText(shown).width;
      ctx.fillStyle = palette.accent;
      ctx.fillRect(winX + 62 + tw, ly - fontSize * 0.75, 10, fontSize);
    }
  });

  ctx.restore();
}

function drawQuoteCardScene(
  ctx: CanvasRenderingContext2D,
  scene: SynthesizedScene,
  width: number,
  height: number,
  progress: number,
  palette: ThemePalette
) {
  const isPortrait = height > width;
  const enter = easeOutCubic(progress / 0.45);
  ctx.save();
  ctx.globalAlpha = enter;

  // Spotlight glow
  const g = ctx.createRadialGradient(width / 2, height * 0.45, 20, width / 2, height * 0.45, width * 0.45);
  g.addColorStop(0, palette.accent);
  g.addColorStop(1, 'transparent');
  ctx.save();
  ctx.globalAlpha = 0.16 * enter;
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  ctx.fillStyle = palette.accent;
  ctx.font = `700 ${Math.round(width * 0.08)}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.fillText('“', width / 2, height * 0.3);

  const fontSize = Math.round(
    isPortrait ? Math.max(28, Math.min(38, width * 0.05)) : Math.max(24, Math.min(44, width * 0.036))
  );
  ctx.fillStyle = palette.text;
  ctx.font = `700 ${fontSize}px "Space Grotesk", "Inter", sans-serif`;
  ctx.textBaseline = 'middle';
  const lines = wrapTextLines(ctx, scene.narration, width * 0.72).slice(0, 4);
  const lineH = fontSize * 1.32;
  const startY = height * 0.48 - ((lines.length - 1) * lineH) / 2;
  lines.forEach((line, idx) => {
    ctx.fillText(line, width / 2, startY + idx * lineH);
  });

  ctx.restore();
}

function drawDjVisualizerScene(
  ctx: CanvasRenderingContext2D,
  scene: SynthesizedScene,
  width: number,
  height: number,
  palette: ThemePalette,
  timeSec: number,
  audioEnergy: number,
  bpm = 120
) {
  const isPortrait = height > width;
  const beatPhase = (timeSec * (bpm / 60)) % 1;
  const beatPulse = Math.pow(1 - beatPhase, 2.2);
  const platterX = isPortrait ? width * 0.5 : width * 0.32;
  const platterY = isPortrait ? height * 0.35 : height * 0.48;
  const platterR = Math.min(width, height) * (isPortrait ? 0.24 : 0.27);

  ctx.save();

  // Pulsing BPM rings
  for (let r = 1; r <= 3; r++) {
    ctx.strokeStyle = palette.accent;
    ctx.globalAlpha = Math.max(0.05, (0.35 - r * 0.08) * (0.4 + beatPulse * 0.8));
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(platterX, platterY, platterR + r * 26 + beatPulse * 14, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  // Rotating vinyl record
  ctx.save();
  ctx.translate(platterX, platterY);
  ctx.rotate(timeSec * 1.85);

  ctx.fillStyle = '#090b10';
  ctx.strokeStyle = palette.accent;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(0, 0, platterR, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Vinyl grooves
  ctx.strokeStyle = 'rgba(255,255,255,0.1)';
  ctx.lineWidth = 1;
  for (let g = 0.48; g < 0.92; g += 0.1) {
    ctx.beginPath();
    ctx.arc(0, 0, platterR * g, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Center vinyl label + strobe marker
  ctx.fillStyle = palette.accent;
  ctx.beginPath();
  ctx.arc(0, 0, platterR * 0.34, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#090d16';
  ctx.beginPath();
  ctx.arc(0, 0, platterR * 0.08, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(platterR * 0.14, -3, platterR * 0.16, 6);
  ctx.restore();

  // Tonearm
  ctx.strokeStyle = '#e2e8f0';
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(platterX + platterR * 0.92, platterY - platterR * 0.82);
  ctx.lineTo(platterX + platterR * 0.54, platterY + platterR * 0.2);
  ctx.stroke();

  // BPM + Equalizer towers
  const eqX = isPortrait ? width * 0.12 : width * 0.62;
  const eqY = isPortrait ? height * 0.62 : height * 0.25;
  const eqW = isPortrait ? width * 0.76 : width * 0.3;
  const eqH = isPortrait ? height * 0.12 : height * 0.44;

  ctx.fillStyle = palette.accent;
  ctx.font = '700 16px "Space Grotesk", monospace';
  ctx.textAlign = isPortrait ? 'center' : 'left';
  ctx.fillText(
    `${Math.round(bpm)} BPM · DJ REMIX`,
    isPortrait ? width * 0.5 : eqX,
    eqY - 14
  );

  const bars = 12;
  const barGap = eqW / bars;
  for (let b = 0; b < bars; b++) {
    const wave = Math.abs(Math.sin(timeSec * 7 + b * 0.6) * Math.cos(timeSec * 3.1 - b * 0.3));
    const h = Math.max(12, Math.min(eqH, (0.2 + audioEnergy * 1.3 + wave * 0.55) * eqH * 0.75));
    ctx.fillStyle = b % 2 === 0 ? palette.accent : palette.text;
    ctx.globalAlpha = 0.82;
    ctx.beginPath();
    ctx.roundRect(eqX + b * barGap, eqY + eqH - h, barGap * 0.64, h, 4);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  if (!isPortrait && scene.visualElements[0]) {
    ctx.fillStyle = palette.text;
    ctx.font = '700 22px "Space Grotesk", sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(scene.visualElements[0], eqX, eqY + eqH + 34, eqW);
  }

  ctx.restore();
}

function drawAnimatedVectorScene(
  ctx: CanvasRenderingContext2D,
  scene: SynthesizedScene,
  width: number,
  height: number,
  progress: number,
  palette: ThemePalette,
  timeSec: number,
  audioEnergy: number
) {
  const isPortrait = height > width;
  const cx = width * 0.5;
  const cy = isPortrait ? height * 0.38 : height * 0.44;
  const baseR = Math.min(width, height) * 0.22;

  ctx.save();
  // Sweeping animated orbital paths
  for (let ring = 1; ring <= 3; ring++) {
    const rx = baseR * (0.7 + ring * 0.42);
    const ry = rx * 0.48;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((ring % 2 === 0 ? 1 : -1) * (0.28 + timeSec * 0.25 * ring));
    ctx.strokeStyle = palette.accent;
    ctx.globalAlpha = 0.28 + ring * 0.1;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.stroke();

    // Orbiting animated node
    const angle = timeSec * (1.2 + ring * 0.4) + ring * 2.1;
    const nx = Math.cos(angle) * rx;
    const ny = Math.sin(angle) * ry;
    ctx.fillStyle = palette.text;
    ctx.globalAlpha = 0.95;
    ctx.beginPath();
    ctx.arc(nx, ny, 7 + audioEnergy * 4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Animated foreground badges from visualElements
  const labels = scene.visualElements.slice(0, 3);
  labels.forEach((label, idx) => {
    const enter = easeOutCubic((progress - idx * 0.14) / 0.28);
    if (enter <= 0.01) return;
    const floatY = Math.sin(timeSec * 2.2 + idx * 1.4) * 6;
    const bx = isPortrait ? width * 0.14 : width * (0.12 + idx * 0.28);
    const bw = isPortrait ? width * 0.72 : width * 0.24;
    const by = (isPortrait ? height * (0.52 + idx * 0.08) : height * 0.66) + floatY;

    ctx.save();
    ctx.globalAlpha = enter;
    ctx.fillStyle = palette.cardBg;
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, 46, 12);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = palette.text;
    ctx.font = '600 17px "Space Grotesk", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + bw / 2, by + 23, bw - 20);
    ctx.restore();
  });

  ctx.restore();
}

function drawCaptions(
  ctx: CanvasRenderingContext2D,
  scene: SynthesizedScene,
  timeline: TimelineBundle,
  width: number,
  height: number,
  timeSec: number,
  palette: ThemePalette
) {
  const masterActive = timeline.masterCaptions?.find(
    (seg) => timeSec >= seg.startSec && timeSec <= seg.endSec
  );
  const words = masterActive?.words?.length ? masterActive.words : scene.captions?.words || [];
  if (words.length === 0) return;

  let activeIdx = words.findIndex((w) => timeSec >= w.startSec && timeSec <= w.endSec);
  if (activeIdx === -1) {
    activeIdx = words.findIndex((w) => w.startSec > timeSec);
    if (activeIdx === -1) activeIdx = words.length - 1;
  }

  const isPortrait = height > width;
  const windowSize = isPortrait ? 3 : 7;
  const chunkIndex = Math.floor(activeIdx / windowSize);
  const windowWords = words.slice(chunkIndex * windowSize, (chunkIndex + 1) * windowSize);
  if (windowWords.length === 0) return;

  ctx.save();
  let fontSize = Math.round(
    isPortrait ? Math.max(30, Math.min(40, width * 0.05)) : Math.max(22, Math.min(36, width * 0.028))
  );
  ctx.font = `700 ${fontSize}px "Inter", sans-serif`;
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';

  let gap = fontSize * 0.36;
  let measured = windowWords.map((w) => ({
    word: w,
    width: ctx.measureText(w.text).width,
  }));
  let totalWidth = measured.reduce((sum, m) => sum + m.width, 0) + gap * (measured.length - 1);

  const maxLineWidth = width * 0.84;
  if (totalWidth > maxLineWidth) {
    const shrink = maxLineWidth / totalWidth;
    fontSize = Math.max(18, Math.floor(fontSize * shrink));
    ctx.font = `700 ${fontSize}px "Inter", sans-serif`;
    gap = fontSize * 0.34;
    measured = windowWords.map((w) => ({
      word: w,
      width: ctx.measureText(w.text).width,
    }));
    totalWidth = measured.reduce((sum, m) => sum + m.width, 0) + gap * (measured.length - 1);
  }

  const boxPadX = 24;
  const boxPadY = 14;
  const yCenter = isPortrait ? height * 0.78 : height * 0.86;
  const startX = (width - totalWidth) / 2;

  ctx.fillStyle = 'rgba(5, 8, 15, 0.82)';
  const pillX = startX - boxPadX;
  const pillY = yCenter - fontSize / 2 - boxPadY;
  const pillW = totalWidth + boxPadX * 2;
  const pillH = fontSize + boxPadY * 2;
  ctx.beginPath();
  ctx.roundRect(pillX, pillY, pillW, pillH, 12);
  ctx.fill();

  let cursorX = startX;
  for (const item of measured) {
    const isCurrent = timeSec >= item.word.startSec && timeSec <= item.word.endSec;
    const isSpoken = timeSec > item.word.endSec;

    if (isCurrent) {
      ctx.fillStyle = palette.accent;
      ctx.beginPath();
      ctx.roundRect(cursorX - 6, yCenter - fontSize * 0.58, item.width + 12, fontSize * 1.16, 6);
      ctx.fill();
      ctx.fillStyle = '#090d16';
    } else if (isSpoken) {
      ctx.fillStyle = '#ffffff';
    } else {
      ctx.fillStyle = 'rgba(226, 232, 240, 0.62)';
    }

    ctx.fillText(item.word.text, cursorX, yCenter);
    cursorX += item.width + gap;
  }

  ctx.restore();
}

export function findActiveSceneAtTime(
  scenes: SynthesizedScene[],
  timeSec: number
): SynthesizedScene | null {
  if (scenes.length === 0) return null;
  for (const scene of scenes) {
    if (timeSec >= scene.startSec && timeSec < scene.endSec) {
      return scene;
    }
  }
  return scenes[scenes.length - 1];
}

function drawStudioHud(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  scene: SynthesizedScene,
  timeline: TimelineBundle,
  palette: ThemePalette,
  progress: number,
  audioEnergy: number
) {
  const padX = Math.round(width * 0.032);
  const topY = Math.round(height * 0.032);
  const pillH = 28;
  ctx.save();
  ctx.font = '600 12px "Inter", sans-serif';
  ctx.textBaseline = 'middle';

  // Left pill: Speaker label (NotebookLM Dual-Host) or Brand DNA badge (Pomelli)
  const leftLabel =
    scene.speakerLabel ||
    (timeline.plan.brandDna ? timeline.plan.brandDna.brandName : '');
  if (leftLabel) {
    const textW = ctx.measureText(leftLabel).width;
    const pillW = textW + 34;
    ctx.fillStyle = palette.isLight ? 'rgba(255,255,255,0.85)' : 'rgba(15, 23, 42, 0.72)';
    ctx.strokeStyle = `${palette.accent}88`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(padX, topY, pillW, pillH, 999);
    ctx.fill();
    ctx.stroke();

    // Audio-reactive speaker indicator dot
    const dotR = 3.5 + Math.min(2.5, audioEnergy * 4);
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.arc(padX + 14, topY + pillH / 2, dotR, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = palette.text;
    ctx.textAlign = 'left';
    ctx.fillText(leftLabel, padX + 24, topY + pillH / 2);
  }

  // Right pill: Span-level Provenance Citation (NotebookLM)
  const firstCitation = scene.citations?.[0];
  if (firstCitation) {
    const citeText = `${firstCitation.label} ${firstCitation.sourceTitle}`.slice(0, 38);
    const textW = ctx.measureText(citeText).width;
    const pillW = textW + 24;
    const rx = width - padX - pillW;
    ctx.fillStyle = palette.isLight ? 'rgba(255,255,255,0.85)' : 'rgba(15, 23, 42, 0.72)';
    ctx.strokeStyle = `${palette.accent}66`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(rx, topY, pillW, pillH, 999);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = palette.accent;
    ctx.textAlign = 'center';
    ctx.fillText(citeText, rx + pillW / 2, topY + pillH / 2);
  }

  // Subtle top scene-beat progress hairline (gives 8s scenes clear forward momentum)
  ctx.fillStyle = `${palette.accent}44`;
  ctx.fillRect(0, 0, width * progress, 3);

  ctx.restore();
}

export function renderTimelineFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  timeline: TimelineBundle,
  timeSec: number
) {
  const scene = findActiveSceneAtTime(timeline.scenes, timeSec);
  if (!scene) {
    ctx.fillStyle = '#090d16';
    ctx.fillRect(0, 0, width, height);
    return;
  }

  const palette = resolveThemePalette(
    scene.colorTheme,
    scene.moodPhase,
    timeline.plan.brandDna
  );
  const localTime = Math.max(0, timeSec - scene.startSec);
  const progress = Math.min(1, localTime / Math.max(0.1, scene.actualDurationSec));
  const audioEnergy = getAudioEnergyAtTime(timeline, timeSec);

  // Backdrop gradient
  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, palette.bg1);
  grad.addColorStop(1, palette.bg2);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Ambient Motion FX layer
  drawAmbientFx(ctx, width, height, scene.ambientFx, timeSec, progress, palette, audioEnergy);

  // Camera + Transition transforms
  ctx.save();
  applyCameraTransform(ctx, width, height, scene.cameraMotion, localTime, progress);
  applySceneTransition(ctx, width, height, scene.transitionIn, localTime);

  const mediaEl = scene.stockMedia?.videoEl || scene.stockMedia?.imageEl;
  const hasReadyMedia =
    mediaEl &&
    (mediaEl instanceof HTMLVideoElement ? mediaEl.readyState >= 2 : mediaEl.complete && mediaEl.naturalWidth > 0);

  if ((scene.visualMode === 'stock_broll' || scene.visualMode === 'animated_video') && hasReadyMedia && mediaEl) {
    drawCoverMedia(ctx, mediaEl, width, height, 1.0 + progress * 0.06);
    ctx.fillStyle = 'rgba(7, 10, 18, 0.38)';
    ctx.fillRect(0, 0, width, height);
  } else if (scene.visualMode === 'animated_video') {
    drawAnimatedVectorScene(ctx, scene, width, height, progress, palette, timeSec, audioEnergy);
  } else if (scene.visualMode === 'dj_visualizer') {
    drawDjVisualizerScene(ctx, scene, width, height, palette, timeSec, audioEnergy, timeline.bpm || 120);
  } else if (scene.visualMode === 'split_diagram') {
    const isPortrait = height > width;
    if (isPortrait) {
      if (hasReadyMedia && mediaEl) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(width * 0.08, height * 0.12, width * 0.84, height * 0.28);
        ctx.clip();
        drawCoverMedia(ctx, mediaEl, width, height, 1.04);
        ctx.restore();
      }
      ctx.save();
      ctx.translate(0, height * 0.2);
      drawRoughSketchElements(ctx, scene, width, height * 0.65, progress, palette, timeSec, audioEnergy, false);
      ctx.restore();
    } else {
      if (hasReadyMedia && mediaEl) {
        ctx.save();
        ctx.beginPath();
        ctx.rect(width * 0.54, height * 0.18, width * 0.4, height * 0.56);
        ctx.clip();
        drawCoverMedia(ctx, mediaEl, width, height, 1.04);
        ctx.restore();
      }
      drawRoughSketchElements(ctx, scene, width * 0.58, height, progress, palette, timeSec, audioEnergy, false);
    }
  } else if (scene.visualMode === 'product_ui') {
    drawProductUiScene(ctx, scene, width, height, progress, palette, timeSec);
  } else if (scene.visualMode === 'stick_character') {
    drawStickCharacterScene(ctx, scene, width, height, progress, palette, timeSec, audioEnergy);
  } else if (scene.visualMode === 'anime_vrm') {
    drawAnimeVrmScene(ctx, scene, width, height, progress, palette, timeSec, audioEnergy);
  } else if (scene.visualMode === 'anime_motion') {
    drawAnimeMotionScene(ctx, scene, width, height, progress, palette, timeSec, localTime, audioEnergy);
  } else if (scene.visualMode === 'lottie_animation') {
    drawLottieScene(ctx, scene, width, height, progress, palette, localTime, audioEnergy);
  } else if (scene.visualMode === 'rive_animation') {
    drawRiveScene(ctx, scene, width, height, progress, palette, timeSec, audioEnergy);
  } else if (scene.visualMode === 'data_chart') {
    drawDataChartScene(ctx, scene, width, height, progress, palette);
  } else if (scene.visualMode === 'code_terminal') {
    drawCodeTerminalScene(ctx, scene, width, height, progress, palette, timeSec);
  } else if (scene.visualMode === 'quote_card') {
    drawQuoteCardScene(ctx, scene, width, height, progress, palette);
  } else if (scene.visualMode === 'kinetic_type') {
    drawKineticElements(ctx, scene, width, height, progress, palette);
  } else {
    drawRoughSketchElements(ctx, scene, width, height, progress, palette, timeSec, audioEnergy, true);
  }

  // Clean Top Chapter Title (no debug SCENE X/Y counters)
  if (scene.overlayText) {
    const enter = easeOutCubic(Math.min(1, localTime / 0.45));
    const headY = height * 0.11;
    ctx.save();
    ctx.globalAlpha = enter;
    ctx.fillStyle = palette.text;
    ctx.font = `700 ${Math.round(Math.max(22, Math.min(34, width * 0.028)))}px "Space Grotesk", "Inter", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(scene.overlayText, width / 2, headY, width * 0.84);

    // Subtle accent underline rule
    ctx.fillStyle = palette.accent;
    ctx.beginPath();
    ctx.roundRect(width / 2 - 36, headY + 22, 72, 3.5, 2);
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();

  // Captions always rendered crisp on top
  drawCaptions(ctx, scene, timeline, width, height, timeSec, palette);

  // NotebookLM Speaker/Citation HUD & Pomelli Brand Badge
  drawStudioHud(ctx, width, height, scene, timeline, palette, progress, audioEnergy);

  // Subtle timeline progress hairline at bottom
  const totalRatio = Math.min(1, Math.max(0, timeSec / Math.max(0.1, timeline.totalDurationSec)));
  ctx.fillStyle = palette.isLight ? 'rgba(15, 23, 42, 0.14)' : 'rgba(255,255,255,0.16)';
  ctx.fillRect(0, height - 4, width, 4);
  ctx.fillStyle = palette.accent;
  ctx.fillRect(0, height - 4, width * totalRatio, 4);
}
