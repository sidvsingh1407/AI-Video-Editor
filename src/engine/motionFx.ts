import type {
  AmbientFx,
  BusinessDna,
  CameraMotion,
  ColorTheme,
  MoodPhase,
  TransitionType,
} from '../schemas/storyboard';

export interface ThemePalette {
  bg1: string;
  bg2: string;
  text: string;
  mutedText: string;
  cardBg: string;
  accent: string;
  isLight: boolean;
}

const PALETTES: Record<Exclude<ColorTheme, 'auto_mood'>, ThemePalette> = {
  midnight_tech: {
    bg1: '#090e1a',
    bg2: '#111a2e',
    text: '#f8fafc',
    mutedText: 'rgba(203, 213, 225, 0.78)',
    cardBg: 'rgba(15, 23, 42, 0.78)',
    accent: '#38bdf8',
    isLight: false,
  },
  ivory_whiteboard: {
    bg1: '#f8fafc',
    bg2: '#e2e8f0',
    text: '#0f172a',
    mutedText: '#475569',
    cardBg: 'rgba(255, 255, 255, 0.9)',
    accent: '#2563eb',
    isLight: true,
  },
  crimson_alert: {
    bg1: '#0b0f1c',
    bg2: '#1b1426',
    text: '#f8fafc',
    mutedText: 'rgba(226, 232, 240, 0.76)',
    cardBg: 'rgba(24, 18, 34, 0.8)',
    accent: '#fb7185',
    isLight: false,
  },
  emerald_growth: {
    bg1: '#09111a',
    bg2: '#0e1f26',
    text: '#f8fafc',
    mutedText: 'rgba(203, 213, 225, 0.78)',
    cardBg: 'rgba(12, 26, 32, 0.8)',
    accent: '#34d399',
    isLight: false,
  },
  cyber_neon: {
    bg1: '#0a0d1c',
    bg2: '#151933',
    text: '#f8fafc',
    mutedText: 'rgba(203, 213, 225, 0.78)',
    cardBg: 'rgba(18, 22, 46, 0.8)',
    accent: '#818cf8',
    isLight: false,
  },
  warm_editorial: {
    bg1: '#0e1118',
    bg2: '#191c26',
    text: '#f8fafc',
    mutedText: 'rgba(203, 213, 225, 0.78)',
    cardBg: 'rgba(22, 25, 34, 0.8)',
    accent: '#fbbf24',
    isLight: false,
  },
};

function isHexLight(hex: string): boolean {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return false;
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.62;
}

export function resolveThemePalette(
  colorTheme: ColorTheme | undefined,
  _moodPhase: MoodPhase,
  brandDna?: BusinessDna
): ThemePalette {
  if (brandDna && (!colorTheme || colorTheme === 'auto_mood')) {
    const isLight = isHexLight(brandDna.palette.background);
    return {
      bg1: brandDna.palette.background,
      bg2: brandDna.palette.surface,
      text: brandDna.palette.text,
      mutedText: isLight ? 'rgba(15, 23, 42, 0.72)' : 'rgba(226, 232, 240, 0.78)',
      cardBg: isLight ? 'rgba(255, 255, 255, 0.88)' : `${brandDna.palette.surface}cc`,
      accent: brandDna.palette.accent,
      isLight,
    };
  }
  const key =
    !colorTheme || colorTheme === 'auto_mood' ? 'midnight_tech' : colorTheme;
  return PALETTES[key] || PALETTES.midnight_tech;
}

export function drawAmbientFx(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  fx: AmbientFx | undefined,
  timeSec: number,
  progress: number,
  palette: ThemePalette,
  audioEnergy: number
) {
  const mode = fx || 'grid_drift';
  if (mode === 'none') return;

  ctx.save();

  if (mode === 'grid_drift') {
    ctx.strokeStyle = palette.isLight
      ? 'rgba(15, 23, 42, 0.06)'
      : 'rgba(255, 255, 255, 0.045)';
    ctx.lineWidth = 1;
    const step = 48;
    const offX = (timeSec * 16) % step;
    const offY = (timeSec * 10) % step;
    for (let gx = offX - step; gx < width; gx += step) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, height);
      ctx.stroke();
    }
    for (let gy = offY - step; gy < height; gy += step) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(width, gy);
      ctx.stroke();
    }
  } else if (mode === 'starfield_particles') {
    const count = 42;
    const pts: Array<{ x: number; y: number; r: number }> = [];
    for (let i = 0; i < count; i++) {
      const seedA = Math.sin(i * 12.9898) * 43758.5453;
      const seedB = Math.sin(i * 78.233) * 19341.123;
      const baseX = (seedA - Math.floor(seedA)) * width;
      const baseY = (seedB - Math.floor(seedB)) * height;
      const px = (baseX + timeSec * (12 + (i % 5) * 6)) % width;
      const py = (baseY + Math.sin(timeSec * 0.8 + i) * 18 + height) % height;
      const r = 1.5 + (i % 3) * 1.1;
      pts.push({ x: px, y: py, r });

      ctx.fillStyle = palette.accent;
      ctx.globalAlpha = 0.35 + (i % 4) * 0.1;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Connect nearby particles (tsParticles link style)
    ctx.strokeStyle = palette.accent;
    ctx.lineWidth = 0.8;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        const dx = pts[i].x - pts[j].x;
        const dy = pts[i].y - pts[j].y;
        const dist = Math.hypot(dx, dy);
        if (dist < 130) {
          ctx.globalAlpha = (1 - dist / 130) * 0.18;
          ctx.beginPath();
          ctx.moveTo(pts[i].x, pts[i].y);
          ctx.lineTo(pts[j].x, pts[j].y);
          ctx.stroke();
        }
      }
    }
  } else if (mode === 'aurora_glow') {
    const cx1 = width * (0.3 + Math.sin(timeSec * 0.45) * 0.15);
    const cy1 = height * (0.35 + Math.cos(timeSec * 0.35) * 0.12);
    const rad = Math.max(width, height) * (0.45 + audioEnergy * 0.08);
    const g = ctx.createRadialGradient(cx1, cy1, 10, cx1, cy1, rad);
    g.addColorStop(0, palette.accent);
    g.addColorStop(1, 'transparent');
    ctx.globalAlpha = 0.22;
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, width, height);
  } else if (mode === 'waveform_bars') {
    const barCount = 36;
    const barAreaW = width * 0.72;
    const startX = (width - barAreaW) / 2;
    const gap = barAreaW / barCount;
    const baseY = height * 0.74;
    ctx.fillStyle = palette.accent;
    for (let i = 0; i < barCount; i++) {
      const wave =
        0.25 +
        0.75 *
          Math.abs(Math.sin(timeSec * 6.5 + i * 0.45) * Math.cos(timeSec * 2.2 - i * 0.2));
      const amp = Math.max(0.12, audioEnergy * 1.4 + wave * 0.35);
      const h = Math.min(height * 0.22, 10 + amp * 76);
      ctx.globalAlpha = 0.28 + Math.min(0.55, amp * 0.4);
      ctx.beginPath();
      ctx.roundRect(startX + i * gap, baseY - h, gap * 0.62, h, 4);
      ctx.fill();
    }
  } else if (mode === 'film_grain') {
    const vg = ctx.createRadialGradient(
      width / 2,
      height / 2,
      width * 0.25,
      width / 2,
      height / 2,
      width * 0.75
    );
    vg.addColorStop(0, 'transparent');
    vg.addColorStop(1, 'rgba(0, 0, 0, 0.45)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, width, height);

    const frameSeed = Math.floor(timeSec * 24);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
    for (let i = 0; i < 60; i++) {
      const rx = Math.abs(Math.sin(frameSeed * 17.3 + i * 91.7)) % 1;
      const ry = Math.abs(Math.cos(frameSeed * 31.1 + i * 47.2)) % 1;
      ctx.fillRect(rx * width, ry * height, 2, 2);
    }
  }

  // Keep progress subtly unused-safe for future effects
  void progress;
  ctx.restore();
}

export function applyCameraTransform(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  camera: CameraMotion | undefined,
  localTime: number,
  progress: number
) {
  if (!camera || camera === 'static') return;

  if (camera === 'ken_burns_in') {
    const scale = 1.0 + progress * 0.08;
    const tx = -progress * width * 0.015;
    ctx.translate(width / 2 + tx, height / 2);
    ctx.scale(scale, scale);
    ctx.translate(-width / 2, -height / 2);
  } else if (camera === 'ken_burns_out') {
    const scale = 1.08 - progress * 0.08;
    ctx.translate(width / 2, height / 2);
    ctx.scale(scale, scale);
    ctx.translate(-width / 2, -height / 2);
  } else if (camera === 'steadicam_float') {
    const dx = Math.sin(localTime * 0.9) * 10;
    const dy = Math.cos(localTime * 0.7) * 6;
    ctx.translate(width / 2 + dx, height / 2 + dy);
    ctx.scale(1.025, 1.025);
    ctx.translate(-width / 2, -height / 2);
  } else if (camera === 'shake_impact' && localTime < 0.45) {
    const decay = 1 - localTime / 0.45;
    const dx = Math.sin(localTime * 55) * 14 * decay;
    const dy = Math.cos(localTime * 48) * 10 * decay;
    ctx.translate(dx, dy);
  }
}

export function applySceneTransition(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  transition: TransitionType,
  localTime: number
) {
  const dur = 0.35;
  if (localTime >= dur || transition === 'cut') return;
  const x = Math.max(0, Math.min(1, localTime / dur));
  const eased = 1 - Math.pow(1 - x, 3);

  if (transition === 'fade') {
    ctx.globalAlpha = eased;
  } else if (transition === 'slide') {
    ctx.translate((1 - eased) * width * 0.08, 0);
    ctx.globalAlpha = eased;
  } else if (transition === 'zoom') {
    const scale = 1.12 - eased * 0.12;
    ctx.translate(width / 2, height / 2);
    ctx.scale(scale, scale);
    ctx.translate(-width / 2, -height / 2);
    ctx.globalAlpha = eased;
  } else if (transition === 'wipe') {
    ctx.beginPath();
    ctx.rect(0, 0, width * eased, height);
    ctx.clip();
  } else if (transition === 'glitch') {
    const jitter = Math.sin(localTime * 80) * (1 - x) * 18;
    ctx.translate(jitter, 0);
    ctx.globalAlpha = 0.7 + 0.3 * eased;
  }
}
