import rough from 'roughjs';
import type { StickPose } from '../schemas/storyboard';

export interface StickRigOptions {
  x: number;
  y: number;
  scale: number;
  pose: StickPose;
  timeSec: number;
  audioEnergy: number; // 0..1
  strokeColor: string;
  accentColor: string;
  seed: number;
}

export function drawStickHuman(ctx: CanvasRenderingContext2D, opts: StickRigOptions) {
  const { x, y, scale, pose, timeSec, audioEnergy, strokeColor, accentColor, seed } = opts;
  const rc = rough.canvas(ctx.canvas);
  const s = scale;

  const bob =
    pose === 'walk'
      ? Math.abs(Math.sin(timeSec * 6)) * -10 * s
      : pose === 'celebrate'
        ? Math.abs(Math.sin(timeSec * 5)) * -16 * s
        : pose === 'shock'
          ? Math.sin(timeSec * 28) * 2.5 * s
          : Math.sin(timeSec * 2.2) * 3 * s;

  const cx = x;
  const hipY = y + 25 * s + bob;
  const shoulderY = y - 28 * s + bob;
  const headY = y - 58 * s + bob;
  const headR = 20 * s;

  const roughOpts = (offset: number) => ({
    seed: seed + offset,
    roughness: 1.5,
    stroke: strokeColor,
    strokeWidth: Math.max(2, 3 * s),
  });

  ctx.save();

  // Head
  const headTilt = pose === 'think' ? -4 * s : pose === 'point' ? 3 * s : 0;
  rc.circle(cx + headTilt, headY, headR * 2, {
    ...roughOpts(1),
    fill: 'rgba(255,255,255,0.04)',
    fillStyle: 'solid',
  });

  // Blink every ~3.2s
  const blinkCycle = timeSec % 3.2;
  const isBlinking = blinkCycle > 3.05;

  ctx.fillStyle = strokeColor;
  ctx.strokeStyle = strokeColor;
  ctx.lineWidth = Math.max(1.5, 2 * s);

  const eyeY = headY - 3 * s;
  const eyeOffX = 6.5 * s;
  if (isBlinking) {
    ctx.beginPath();
    ctx.moveTo(cx + headTilt - eyeOffX - 3 * s, eyeY);
    ctx.lineTo(cx + headTilt - eyeOffX + 3 * s, eyeY);
    ctx.moveTo(cx + headTilt + eyeOffX - 3 * s, eyeY);
    ctx.lineTo(cx + headTilt + eyeOffX + 3 * s, eyeY);
    ctx.stroke();
  } else {
    const eyeR = pose === 'shock' ? 3.2 * s : 2.1 * s;
    ctx.beginPath();
    ctx.arc(cx + headTilt - eyeOffX, eyeY, eyeR, 0, Math.PI * 2);
    ctx.arc(cx + headTilt + eyeOffX, eyeY, eyeR, 0, Math.PI * 2);
    ctx.fill();
  }

  // Mouth (audio reactive!)
  const mouthY = headY + 7 * s;
  const mouthOpen = Math.min(1, audioEnergy * 2.2) * (pose === 'shock' ? 7 * s : 5.5 * s);
  ctx.beginPath();
  if (pose === 'shock') {
    ctx.ellipse(cx + headTilt, mouthY, 4.5 * s, Math.max(3 * s, mouthOpen), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (pose === 'celebrate') {
    ctx.arc(cx + headTilt, mouthY - 2 * s, 6 * s, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();
  } else if (mouthOpen > 1.2 * s) {
    ctx.ellipse(cx + headTilt, mouthY, 5 * s, mouthOpen, 0, 0, Math.PI * 2);
    ctx.stroke();
  } else {
    ctx.moveTo(cx + headTilt - 5 * s, mouthY);
    ctx.lineTo(cx + headTilt + 5 * s, mouthY);
    ctx.stroke();
  }

  // Torso
  rc.line(cx + headTilt * 0.4, headY + headR, cx, hipY, roughOpts(2));

  // Arms
  const gesture = Math.sin(timeSec * 4.5) * 10 * s;
  let lHand = { x: cx - 32 * s, y: shoulderY + 28 * s + gesture * 0.4 };
  let rHand = { x: cx + 34 * s, y: shoulderY + 18 * s - gesture };

  if (pose === 'point') {
    lHand = { x: cx - 26 * s, y: shoulderY + 34 * s };
    rHand = { x: cx + 56 * s, y: shoulderY - 8 * s + Math.sin(timeSec * 4) * 3 * s };
  } else if (pose === 'think') {
    lHand = { x: cx - 24 * s, y: shoulderY + 36 * s };
    rHand = { x: cx + headTilt + 10 * s, y: headY + headR - 2 * s };
  } else if (pose === 'celebrate') {
    lHand = { x: cx - 38 * s, y: shoulderY - 38 * s + Math.sin(timeSec * 7) * 5 * s };
    rHand = { x: cx + 38 * s, y: shoulderY - 38 * s - Math.sin(timeSec * 7) * 5 * s };
  } else if (pose === 'shock') {
    lHand = { x: cx - 34 * s, y: headY + 4 * s };
    rHand = { x: cx + 34 * s, y: headY + 4 * s };
  } else if (pose === 'walk') {
    const swing = Math.sin(timeSec * 6) * 24 * s;
    lHand = { x: cx - 18 * s - swing * 0.6, y: shoulderY + 34 * s };
    rHand = { x: cx + 18 * s + swing * 0.6, y: shoulderY + 34 * s };
  }

  // Left & Right arms (with elbow bend)
  const lElbowX = (cx + lHand.x) / 2 - 6 * s;
  const lElbowY = (shoulderY + lHand.y) / 2 + 4 * s;
  rc.line(cx, shoulderY, lElbowX, lElbowY, roughOpts(3));
  rc.line(lElbowX, lElbowY, lHand.x, lHand.y, roughOpts(4));

  const rElbowX = (cx + rHand.x) / 2 + 6 * s;
  const rElbowY = (shoulderY + rHand.y) / 2 + 4 * s;
  rc.line(cx, shoulderY, rElbowX, rElbowY, roughOpts(5));
  rc.line(rElbowX, rElbowY, rHand.x, rHand.y, roughOpts(6));

  // Legs
  const stride = pose === 'walk' ? Math.sin(timeSec * 6) * 24 * s : 0;
  const lFoot = { x: cx - 22 * s + stride, y: hipY + 56 * s };
  const rFoot = { x: cx + 22 * s - stride, y: hipY + 56 * s };
  rc.line(cx, hipY, lFoot.x, lFoot.y, roughOpts(7));
  rc.line(cx, hipY, rFoot.x, rFoot.y, roughOpts(8));

  // Pose-specific floating sketch glyph (?, !, sparkles)
  ctx.fillStyle = accentColor;
  ctx.font = `700 ${Math.round(24 * s)}px "Space Grotesk", sans-serif`;
  ctx.textAlign = 'center';
  if (pose === 'think') {
    ctx.fillText('?', cx + 36 * s, headY - 22 * s + Math.sin(timeSec * 3) * 4 * s);
  } else if (pose === 'shock') {
    ctx.fillText('!', cx, headY - 30 * s + Math.sin(timeSec * 12) * 3 * s);
  } else if (pose === 'celebrate') {
    ctx.fillText('✦', cx - 44 * s, headY - 28 * s);
    ctx.fillText('✦', cx + 44 * s, headY - 28 * s);
  }

  ctx.restore();
}
