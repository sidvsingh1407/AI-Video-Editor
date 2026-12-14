import type { ScenePlan } from '../schemas/storyboard';

export interface NarrationChunkInput {
  sceneId: string;
  text: string;
  samples: Float32Array;
  sampleRate: number;
}

export interface NarrationSegmentRange {
  sceneId: string;
  text: string;
  startSec: number;
  endSec: number;
  durationSec: number;
}

export interface MasterNarrationResult {
  samples: Float32Array;
  sampleRate: number;
  totalDurationSec: number;
  segments: NarrationSegmentRange[];
}

/**
 * Trims excessive leading/trailing digital silence from a TTS chunk while
 * preserving a gentle 40ms soft pad so initial consonants and final syllables
 * are never clipped.
 */
export function trimEdgeSilence(
  samples: Float32Array,
  sampleRate: number,
  amplitudeThreshold = 0.006,
  softPadSec = 0.04
): Float32Array {
  if (samples.length === 0 || sampleRate <= 0) return samples;

  let firstActive = -1;
  let lastActive = -1;

  for (let i = 0; i < samples.length; i++) {
    if (Math.abs(samples[i]) >= amplitudeThreshold) {
      firstActive = i;
      break;
    }
  }
  if (firstActive === -1) {
    return new Float32Array(0);
  }

  for (let i = samples.length - 1; i >= firstActive; i--) {
    if (Math.abs(samples[i]) >= amplitudeThreshold) {
      lastActive = i;
      break;
    }
  }

  const padSamples = Math.round(softPadSec * sampleRate);
  const start = Math.max(0, firstActive - padSamples);
  const end = Math.min(samples.length, lastActive + 1 + padSamples);
  return samples.slice(start, end);
}

/**
 * Joins sentence-aware TTS chunks into one continuous master narration buffer
 * with deterministic, natural inter-sentence breathing room (140ms default)
 * instead of 1-2s dead air.
 */
export function stitchContinuousNarration(
  chunks: NarrationChunkInput[],
  targetSampleRate = 24000,
  interSentenceGapSec = 0.14
): MasterNarrationResult {
  const gapSamples = Math.max(0, Math.round(interSentenceGapSec * targetSampleRate));
  const trimmedParts: Array<{ sceneId: string; text: string; pcm: Float32Array }> = [];

  for (const chunk of chunks) {
    const pcm = trimEdgeSilence(chunk.samples, chunk.sampleRate || targetSampleRate);
    trimmedParts.push({
      sceneId: chunk.sceneId,
      text: chunk.text,
      pcm,
    });
  }

  let totalSamples = 0;
  for (let i = 0; i < trimmedParts.length; i++) {
    totalSamples += trimmedParts[i].pcm.length;
    if (i < trimmedParts.length - 1 && trimmedParts[i].pcm.length > 0) {
      totalSamples += gapSamples;
    }
  }

  const master = new Float32Array(Math.max(1, totalSamples));
  const segments: NarrationSegmentRange[] = [];
  let writeCursor = 0;

  for (let i = 0; i < trimmedParts.length; i++) {
    const part = trimmedParts[i];
    const startSec = Number((writeCursor / targetSampleRate).toFixed(4));
    if (part.pcm.length > 0) {
      master.set(part.pcm, writeCursor);
      writeCursor += part.pcm.length;
    }
    const endSec = Number((writeCursor / targetSampleRate).toFixed(4));
    segments.push({
      sceneId: part.sceneId,
      text: part.text,
      startSec,
      endSec,
      durationSec: Number((endSec - startSec).toFixed(4)),
    });

    if (i < trimmedParts.length - 1 && part.pcm.length > 0) {
      writeCursor += gapSamples;
    }
  }

  return {
    samples: master,
    sampleRate: targetSampleRate,
    totalDurationSec: Number((totalSamples / targetSampleRate).toFixed(4)),
    segments,
  };
}

/**
 * Maps visual scenes to the continuous master narration timeline so:
 * - No scene ends before its spoken segment completes.
 * - Scenes flow seamlessly without inserting dead gaps between sentences.
 * - The closing scene retains at least `minClosingTailSec` for the brand reveal.
 */
export function mapScenesToMasterNarration(
  scenes: ScenePlan[],
  segments: NarrationSegmentRange[],
  minClosingTailSec = 1.5
): Array<{ startSec: number; endSec: number; actualDurationSec: number }> {
  const segById = new Map(segments.map((s) => [s.sceneId, s]));
  let visualCursor = 0;

  return scenes.map((scene, idx) => {
    const seg = segById.get(scene.id) || segments[idx];
    const isLast = idx === scenes.length - 1;
    const startSec = Number(visualCursor.toFixed(3));

    let targetEnd = visualCursor + scene.minDurationSec;
    if (seg && seg.durationSec > 0) {
      const requiredSpeechEnd = isLast ? seg.endSec + minClosingTailSec : seg.endSec + 0.14;
      targetEnd = Math.max(targetEnd, requiredSpeechEnd);
    }

    const endSec = Number(targetEnd.toFixed(3));
    const actualDurationSec = Number(Math.max(0.5, endSec - startSec).toFixed(3));
    visualCursor = endSec;
    return { startSec, endSec, actualDurationSec };
  });
}
