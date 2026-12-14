import type { CaptionSegment, CaptionWord } from '../schemas/storyboard';

/**
 * Generates deterministic, punctuation-weighted word timestamps across a real
 * audio duration. Used both when STT alignment is disabled/unavailable and as
 * a fallback if Whisper returns fewer/empty timestamps.
 */
export function alignWordsProportionally(
  sceneId: string,
  text: string,
  sceneStartSec: number,
  audioDurationSec: number
): CaptionSegment {
  const tokens = text
    .trim()
    .split(/\s+/)
    .filter(Boolean);

  const safeDuration = Math.max(0.3, audioDurationSec);
  if (tokens.length === 0) {
    return {
      sceneId,
      startSec: sceneStartSec,
      endSec: sceneStartSec + safeDuration,
      text: '',
      words: [],
    };
  }

  const weights = tokens.map((tok) => {
    const base = Math.max(2, tok.replace(/[^a-zA-Z0-9]/g, '').length);
    const pause = /[.!?]$/.test(tok) ? 4 : /[,;:]$/.test(tok) ? 2 : 0;
    return base + pause;
  });

  const totalWeight = weights.reduce((a, b) => a + b, 0);
  let cursor = sceneStartSec;
  const words: CaptionWord[] = tokens.map((tok, i) => {
    const slice = (weights[i] / totalWeight) * safeDuration;
    const startSec = Number(cursor.toFixed(3));
    cursor += slice;
    const endSec = Number(Math.max(startSec + 0.05, cursor).toFixed(3));
    return { text: tok, startSec, endSec };
  });

  // Clamp last word to exact end of audio clip
  words[words.length - 1].endSec = Number((sceneStartSec + safeDuration).toFixed(3));

  return {
    sceneId,
    startSec: sceneStartSec,
    endSec: Number((sceneStartSec + safeDuration).toFixed(3)),
    text: tokens.join(' '),
    words,
  };
}

export function normalizeWhisperChunks(
  sceneId: string,
  narrationText: string,
  sceneStartSec: number,
  audioDurationSec: number,
  chunks: Array<{ text: string; timestamp?: [number | null, number | null] }>
): CaptionSegment {
  const valid = chunks
    .map((c): CaptionWord | null => {
      const start = c.timestamp?.[0];
      const end = c.timestamp?.[1];
      const text = (c.text || '').trim();
      if (!text || typeof start !== 'number' || !Number.isFinite(start)) return null;
      const safeStart = Math.max(0, Math.min(start, audioDurationSec));
      const safeEnd =
        typeof end === 'number' && Number.isFinite(end)
          ? Math.max(safeStart + 0.04, Math.min(end, audioDurationSec))
          : Math.min(audioDurationSec, safeStart + 0.25);
      return {
        text,
        startSec: Number((sceneStartSec + safeStart).toFixed(3)),
        endSec: Number((sceneStartSec + safeEnd).toFixed(3)),
      };
    })
    .filter((w): w is CaptionWord => w !== null);

  if (valid.length === 0) {
    return alignWordsProportionally(sceneId, narrationText, sceneStartSec, audioDurationSec);
  }

  // Enforce monotonic non-overlapping timestamps within audioDurationSec
  const maxEnd = Number((sceneStartSec + audioDurationSec).toFixed(3));
  for (let i = 1; i < valid.length; i++) {
    if (valid[i].startSec < valid[i - 1].endSec) {
      valid[i].startSec = Math.min(maxEnd, valid[i - 1].endSec);
    }
    if (valid[i].endSec <= valid[i].startSec) {
      valid[i].endSec = Math.min(maxEnd, Number((valid[i].startSec + 0.04).toFixed(3)));
    }
  }

  return {
    sceneId,
    startSec: sceneStartSec,
    endSec: Number((sceneStartSec + audioDurationSec).toFixed(3)),
    text: valid.map((w) => w.text).join(' '),
    words: valid,
  };
}

/**
 * Validates and clamps a list of caption words against the authoritative
 * master narration duration so no word is negative, out-of-order, or clipped
 * past the end of the master track.
 */
export function validateCaptionWordsAgainstMaster(
  words: CaptionWord[],
  masterDurationSec: number
): CaptionWord[] {
  const maxDur = Math.max(0.1, Number(masterDurationSec.toFixed(3)));
  const cleaned: CaptionWord[] = [];
  let prevEnd = 0;

  for (const w of words) {
    const text = w.text.trim();
    if (!text) continue;
    const startSec = Number(Math.max(prevEnd, Math.min(w.startSec, maxDur - 0.04)).toFixed(3));
    const endSec = Number(Math.max(startSec + 0.04, Math.min(w.endSec, maxDur)).toFixed(3));
    cleaned.push({ text, startSec, endSec });
    prevEnd = endSec;
  }
  return cleaned;
}
