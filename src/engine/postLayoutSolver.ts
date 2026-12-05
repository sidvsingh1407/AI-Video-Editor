import type { BusinessDna } from '../schemas/storyboard';
import type { BrandPostSpec, PostAspectRatio } from '../types';

export function getPostDimensions(aspectRatio: PostAspectRatio): { width: number; height: number } {
  switch (aspectRatio) {
    case '1:1':
      return { width: 1080, height: 1080 };
    case '4:5':
      return { width: 1080, height: 1350 };
    case '9:16':
      return { width: 1080, height: 1920 };
    case '16:9':
      return { width: 1920, height: 1080 };
  }
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const candidate = line ? `${line} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

export function renderBrandPostCanvas(
  ctx: CanvasRenderingContext2D,
  dna: BusinessDna,
  spec: BrandPostSpec,
  productImage?: HTMLImageElement | null,
  backdropImage?: HTMLImageElement | null
) {
  const { width, height } = getPostDimensions(spec.aspectRatio);
  const { palette, typography } = dna;
  const isEditorial = spec.layoutVariant === 'editorial_card';
  const headingFont = isEditorial
    ? `"${typography.headingFont}", "Georgia", serif`
    : `"${typography.headingFont}", "Space Grotesk", "Inter", sans-serif`;
  const bodyFont = `"${typography.bodyFont}", "Inter", sans-serif`;

  ctx.save();
  ctx.clearRect(0, 0, width, height);

  // 1. Studio / Brand Gradient Background or AI Backdrop
  if (backdropImage && backdropImage.naturalWidth > 0) {
    const scale = Math.max(width / backdropImage.naturalWidth, height / backdropImage.naturalHeight);
    const bw = backdropImage.naturalWidth * scale;
    const bh = backdropImage.naturalHeight * scale;
    ctx.drawImage(backdropImage, (width - bw) / 2, (height - bh) / 2, bw, bh);
    ctx.fillStyle = `${palette.background}aa`;
    ctx.fillRect(0, 0, width, height);
  } else {
    const grad = ctx.createLinearGradient(0, 0, width, height);
    if (spec.layoutVariant === 'bold_promo') {
      grad.addColorStop(0, palette.primary);
      grad.addColorStop(1, palette.secondary);
    } else {
      grad.addColorStop(0, palette.background);
      grad.addColorStop(1, palette.surface);
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, width, height);
  }

  // Ambient studio glow + secondary depth orb
  const glow = ctx.createRadialGradient(
    width * 0.74,
    height * 0.28,
    width * 0.04,
    width * 0.74,
    height * 0.28,
    width * 0.65
  );
  glow.addColorStop(0, `${palette.accent}48`);
  glow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  const secondaryGlow = ctx.createRadialGradient(
    width * 0.18,
    height * 0.85,
    width * 0.02,
    width * 0.18,
    height * 0.85,
    width * 0.45
  );
  secondaryGlow.addColorStop(0, `${palette.primary}33`);
  secondaryGlow.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = secondaryGlow;
  ctx.fillRect(0, 0, width, height);

  // Subtle architectural grid for editorial/studio feel
  ctx.strokeStyle = `${palette.text}0d`;
  ctx.lineWidth = 1;
  const step = 64;
  for (let x = step; x < width; x += step) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
    ctx.stroke();
  }
  for (let y = step; y < height; y += step) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
    ctx.stroke();
  }

  const isWide = width > height;
  const pad = Math.round(Math.min(width, height) * 0.08);
  const textAreaW = isWide ? width * 0.52 - pad : width - pad * 2;
  const textX = pad;
  let cursorY = pad;

  // 2. Tracked Brand Wordmark + Pill Badge
  ctx.fillStyle = palette.accent;
  if ('letterSpacing' in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '2.5px';
  }
  ctx.font = `700 ${Math.round(Math.min(width, height) * 0.024)}px ${bodyFont}`;
  ctx.textBaseline = 'top';
  ctx.fillText(dna.brandName.toUpperCase(), textX, cursorY);
  if ('letterSpacing' in ctx) {
    (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '0px';
  }

  const badgeText = spec.badgeText.toUpperCase();
  ctx.font = `700 ${Math.round(Math.min(width, height) * 0.017)}px ${bodyFont}`;
  const badgeW = Math.min(textAreaW * 0.65, ctx.measureText(badgeText).width + 36);
  const badgeH = 36;
  const badgeY = cursorY + Math.round(Math.min(width, height) * 0.048);
  ctx.fillStyle = `${palette.accent}24`;
  ctx.strokeStyle = `${palette.accent}88`;
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, textX, badgeY, badgeW, badgeH, 999);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = palette.text;
  ctx.textBaseline = 'middle';
  ctx.fillText(badgeText, textX + 18, badgeY + badgeH / 2);

  cursorY = badgeY + badgeH + Math.round(height * 0.04);

  // 3. Headline (italic editorial contrast when editorial_card)
  const headlineSize = Math.round(
    Math.min(width, height) * (isWide ? 0.056 : spec.aspectRatio === '9:16' ? 0.062 : 0.054)
  );
  ctx.font = `${isEditorial ? 'italic 700' : '700'} ${headlineSize}px ${headingFont}`;
  ctx.fillStyle = palette.text;
  ctx.textBaseline = 'top';
  const headlineLines = wrapLines(ctx, spec.headline, textAreaW).slice(0, 4);
  const headlineLH = Math.round(headlineSize * 1.14);
  for (const line of headlineLines) {
    ctx.fillText(line, textX, cursorY);
    cursorY += headlineLH;
  }

  cursorY += Math.round(height * 0.022);

  // 4. Subhead
  const subSize = Math.round(Math.min(width, height) * 0.027);
  ctx.font = `400 ${subSize}px ${bodyFont}`;
  ctx.fillStyle = `${palette.text}cc`;
  const subLines = wrapLines(ctx, spec.subhead, textAreaW).slice(0, 3);
  const subLH = Math.round(subSize * 1.38);
  for (const line of subLines) {
    ctx.fillText(line, textX, cursorY);
    cursorY += subLH;
  }

  // 5. Stat Spotlight Metric (if variant === 'stat_spotlight')
  if (spec.layoutVariant === 'stat_spotlight' && spec.metricValue) {
    cursorY += Math.round(height * 0.03);
    const metricSize = Math.round(Math.min(width, height) * 0.11);
    ctx.font = `700 ${metricSize}px ${headingFont}`;
    ctx.fillStyle = palette.accent;
    ctx.fillText(spec.metricValue, textX, cursorY);
    cursorY += metricSize * 1.05;
    if (spec.metricLabel) {
      ctx.font = `600 ${Math.round(subSize * 0.95)}px ${bodyFont}`;
      ctx.fillStyle = palette.text;
      ctx.fillText(spec.metricLabel, textX, cursorY);
    }
  }

  // 6. Product / Studio Visual Stage (Right side on 16:9, Bottom stage on 1:1 / 4:5 / 9:16)
  const stageX = isWide ? width * 0.56 : pad;
  const stageY = isWide ? pad : Math.max(cursorY + 32, height * 0.54);
  const stageW = isWide ? width - stageX - pad : width - pad * 2;
  const stageH = isWide ? height - pad * 2 : height - stageY - pad - 88;

  if (stageW > 120 && stageH > 120) {
    // Studio pedestal & soft shadow
    ctx.save();
    ctx.fillStyle = `${palette.surface}cc`;
    ctx.strokeStyle = `${palette.accent}44`;
    ctx.lineWidth = 2;
    drawRoundedRect(ctx, stageX, stageY, stageW, stageH, 28);
    ctx.fill();
    ctx.stroke();

    if (productImage && productImage.naturalWidth > 0) {
      const cx = stageX + stageW / 2;
      const podiumY = stageY + stageH * 0.76;

      // Layered 3D studio podium + ambient brand color bounce
      const bounceGrad = ctx.createRadialGradient(cx, stageY + stageH * 0.45, 10, cx, stageY + stageH * 0.45, stageW * 0.45);
      bounceGrad.addColorStop(0, `${palette.accent}38`);
      bounceGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = bounceGrad;
      ctx.fillRect(stageX, stageY, stageW, stageH);

      ctx.fillStyle = `${palette.primary}33`;
      ctx.beginPath();
      ctx.ellipse(cx, podiumY + 12, stageW * 0.34, stageH * 0.065, 0, 0, Math.PI * 2);
      ctx.fill();

      // Relit studio ground shadow
      const shadowY = stageY + stageH * 0.77;
      const shadowGrad = ctx.createRadialGradient(cx, shadowY, 10, cx, shadowY, stageW * 0.32);
      shadowGrad.addColorStop(0, 'rgba(0,0,0,0.62)');
      shadowGrad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = shadowGrad;
      ctx.beginPath();
      ctx.ellipse(cx, shadowY, stageW * 0.32, stageH * 0.06, 0, 0, Math.PI * 2);
      ctx.fill();

      const scale = Math.min(
        (stageW * 0.78) / productImage.naturalWidth,
        (stageH * 0.72) / productImage.naturalHeight
      );
      const dw = productImage.naturalWidth * scale;
      const dh = productImage.naturalHeight * scale;

      // Organic circular mask for editorial_card, clean framed for others
      if (isEditorial) {
        const radius = Math.min(dw, dh) * 0.48;
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, stageY + stageH * 0.46, radius, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(productImage, cx - dw / 2, stageY + stageH * 0.46 - dh / 2, dw, dh);
        ctx.restore();
      } else {
        ctx.drawImage(
          productImage,
          cx - dw / 2,
          stageY + (stageH - dh) * 0.4,
          dw,
          dh
        );
      }
    } else {
      // Geometric brand showcase card when no product photo is uploaded
      const cx = stageX + stageW / 2;
      const cy = stageY + stageH / 2;
      const r = Math.min(stageW, stageH) * 0.28;
      const orbGrad = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r);
      orbGrad.addColorStop(0, palette.primary);
      orbGrad.addColorStop(1, palette.accent);
      ctx.fillStyle = orbGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = palette.text;
      ctx.font = `700 ${Math.round(r * 0.48)}px ${headingFont}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(dna.brandName.slice(0, 2).toUpperCase(), cx, cy);
      ctx.textAlign = 'left';
    }
    ctx.restore();
  }

  // 7. CTA Pill & Domain Footer
  const ctaFontSize = Math.round(Math.min(width, height) * 0.025);
  ctx.font = `700 ${ctaFontSize}px ${bodyFont}`;
  const ctaW = Math.max(200, ctx.measureText(spec.ctaText).width + 64);
  const ctaH = 60;
  const ctaY = height - pad - ctaH;

  ctx.fillStyle = palette.accent;
  drawRoundedRect(ctx, textX, ctaY, ctaW, ctaH, 999);
  ctx.fill();

  ctx.fillStyle = palette.background;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(spec.ctaText, textX + ctaW / 2, ctaY + ctaH / 2);

  if (dna.domain) {
    ctx.textAlign = 'right';
    ctx.fillStyle = `${palette.text}99`;
    ctx.font = `500 ${Math.round(ctaFontSize * 0.85)}px ${bodyFont}`;
    ctx.fillText(dna.domain, width - pad, ctaY + ctaH / 2);
  }

  ctx.restore();
}
