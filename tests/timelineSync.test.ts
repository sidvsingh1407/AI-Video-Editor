import { describe, expect, it } from 'vitest';
import {
  alignWordsProportionally,
  normalizeWhisperChunks,
} from '../src/engine/captionAligner';
import { reconcileSceneDurations } from '../src/engine/timelineBuilder';
import type { ScenePlan } from '../src/schemas/storyboard';

describe('Caption & Audio-First Alignment', () => {
  it('generates monotonic proportional word timings within exact TTS duration', () => {
    const seg = alignWordsProportionally(
      'scene-1',
      'Every model predicts the next likely token.',
      4.0,
      3.5
    );

    expect(seg.startSec).toBe(4.0);
    expect(seg.endSec).toBe(7.5);
    expect(seg.words.length).toBe(7);
    expect(seg.words[0].startSec).toBe(4.0);
    expect(seg.words[seg.words.length - 1].endSec).toBe(7.5);

    for (let i = 1; i < seg.words.length; i++) {
      expect(seg.words[i].startSec).toBeGreaterThanOrEqual(seg.words[i - 1].startSec);
      expect(seg.words[i].endSec).toBeGreaterThanOrEqual(seg.words[i].startSec);
    }
  });

  it('normalizes Whisper chunks with out-of-order or null end timestamps safely', () => {
    const seg = normalizeWhisperChunks('scene-2', 'Hello world test', 2.0, 2.5, [
      { text: 'Hello', timestamp: [0.0, 0.6] },
      { text: 'world', timestamp: [0.5, null] },
      { text: 'test', timestamp: [1.1, 2.9] },
    ]);

    expect(seg.words.length).toBe(3);
    expect(seg.words[1].startSec).toBeGreaterThanOrEqual(seg.words[0].endSec);
    expect(seg.words[2].endSec).toBeLessThanOrEqual(4.5);
  });

  it('falls back to proportional alignment when Whisper returns empty chunks', () => {
    const seg = normalizeWhisperChunks('scene-3', 'Fallback caption check.', 0, 2.0, []);
    expect(seg.words.length).toBe(3);
    expect(seg.endSec).toBe(2.0);
  });

  it('reconciles contiguous scene timings from actual TTS durations', () => {
    const scenes: ScenePlan[] = [
      {
        id: 's1',
        index: 0,
        minDurationSec: 3,
        narration: 'One',
        visualMode: 'rough_sketch',
        visualQuery: 'one',
        visualElements: ['A'],
        transitionIn: 'cut',
        moodPhase: 'hook',
      },
      {
        id: 's2',
        index: 1,
        minDurationSec: 4,
        narration: 'Two',
        visualMode: 'kinetic_type',
        visualQuery: 'two',
        visualElements: ['B'],
        transitionIn: 'fade',
        moodPhase: 'build',
      },
    ];

    const ranges = reconcileSceneDurations(scenes, [5.2, 2.0], 0.5);
    expect(ranges[0]).toEqual({ startSec: 0, endSec: 5.7, actualDurationSec: 5.7 });
    expect(ranges[1]).toEqual({ startSec: 5.7, endSec: 9.7, actualDurationSec: 4 });
  });

  it('reconciles a 20-minute (1200s) 20-scene timeline contiguously', () => {
    const scenes: ScenePlan[] = Array.from({ length: 20 }, (_, i) => ({
      id: `s-${i}`,
      index: i,
      minDurationSec: 60,
      narration: `Chapter ${i + 1}`,
      visualMode: 'rough_sketch',
      visualQuery: 'diagram',
      visualElements: [`Part ${i + 1}`],
      transitionIn: 'slide',
      moodPhase: 'build',
    }));

    const ranges = reconcileSceneDurations(scenes, scenes.map(() => null));
    expect(ranges[0].startSec).toBe(0);
    expect(ranges[ranges.length - 1].endSec).toBe(1200);
  });
});
