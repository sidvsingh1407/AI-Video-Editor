import { describe, expect, it } from 'vitest';
import {
  mapScenesToMasterNarration,
  stitchContinuousNarration,
  trimEdgeSilence,
} from '../src/engine/narrationMaster';
import type { ScenePlan } from '../src/schemas/storyboard';

function makeToneSamples(
  sampleRate: number,
  leadSilenceSec: number,
  activeSec: number,
  trailSilenceSec: number
): Float32Array {
  const lead = Math.round(leadSilenceSec * sampleRate);
  const active = Math.round(activeSec * sampleRate);
  const trail = Math.round(trailSilenceSec * sampleRate);
  const out = new Float32Array(lead + active + trail);
  for (let i = 0; i < active; i++) {
    out[lead + i] = Math.sin((2 * Math.PI * 220 * i) / sampleRate) * 0.4;
  }
  return out;
}

describe('Continuous Master Narration', () => {
  it('trims excessive leading/trailing silence while keeping 40ms soft pad', () => {
    const sr = 24000;
    const raw = makeToneSamples(sr, 0.8, 1.0, 0.9);
    const trimmed = trimEdgeSilence(raw, sr, 0.006, 0.04);
    // Expected ~ 1.0s active + 0.08s soft pads = 1.08s
    const dur = trimmed.length / sr;
    expect(dur).toBeGreaterThan(1.04);
    expect(dur).toBeLessThan(1.15);
  });

  it('stitches chunks into one continuous track with 140ms gaps (no 1-2s gaps)', () => {
    const sr = 24000;
    const result = stitchContinuousNarration(
      [
        { sceneId: 's1', text: 'First sentence.', samples: makeToneSamples(sr, 0.5, 2.0, 0.7), sampleRate: sr },
        { sceneId: 's2', text: 'Second sentence.', samples: makeToneSamples(sr, 0.6, 2.5, 0.8), sampleRate: sr },
      ],
      sr,
      0.14
    );

    expect(result.segments).toHaveLength(2);
    const gap = result.segments[1].startSec - result.segments[0].endSec;
    expect(gap).toBeCloseTo(0.14, 2);
    expect(result.totalDurationSec).toBeGreaterThan(4.5);
    expect(result.totalDurationSec).toBeLessThan(5.1);
  });

  it('maps scenes to master narration without cutting off speech and preserves closing tail', () => {
    const scenes: ScenePlan[] = [
      {
        id: 's1',
        index: 0,
        minDurationSec: 3,
        narration: 'First long spoken sentence.',
        visualMode: 'kinetic_type',
        visualQuery: 'tech',
        visualElements: ['ONE'],
        transitionIn: 'cut',
        moodPhase: 'hook',
      },
      {
        id: 's2',
        index: 1,
        minDurationSec: 3,
        narration: 'Closing brand statement.',
        visualMode: 'kinetic_type',
        visualQuery: 'brand',
        visualElements: ['TWO'],
        transitionIn: 'fade',
        moodPhase: 'reflect',
      },
    ];

    const segments = [
      { sceneId: 's1', text: scenes[0].narration, startSec: 0, endSec: 5.2, durationSec: 5.2 },
      { sceneId: 's2', text: scenes[1].narration, startSec: 5.34, endSec: 8.6, durationSec: 3.26 },
    ];

    const ranges = mapScenesToMasterNarration(scenes, segments, 1.5);
    expect(ranges[0].endSec).toBeGreaterThanOrEqual(5.2);
    expect(ranges[1].endSec).toBeGreaterThanOrEqual(8.6 + 1.5);
    expect(ranges[1].startSec).toBeCloseTo(ranges[0].endSec, 3);
  });
});
