import { describe, expect, it } from 'vitest';
import {
  detectBpmFromPcm,
  snapDurationToBeatGrid,
} from '../src/lib/djRemixEngine';
import { buildStoryboardFromScript } from '../src/engine/scriptParser';
import { StoryboardPlanSchema } from '../src/schemas/storyboard';

describe('DJ Remix & Beat-Sync Engine', () => {
  it('detects 120 BPM from a synthetic kick-pulse PCM signal', () => {
    const sampleRate = 8000;
    const durationSec = 8;
    const pcm = new Float32Array(sampleRate * durationSec);
    const beatInterval = 0.5; // 120 BPM

    for (let beat = 0; beat < durationSec / beatInterval; beat++) {
      const startSample = Math.floor(beat * beatInterval * sampleRate);
      for (let i = 0; i < 400 && startSample + i < pcm.length; i++) {
        pcm[startSample + i] = Math.exp(-i / 100) * Math.sin((2 * Math.PI * 60 * i) / sampleRate);
      }
    }

    const res = detectBpmFromPcm(pcm, sampleRate);
    expect(res.bpm).toBeGreaterThanOrEqual(116);
    expect(res.bpm).toBeLessThanOrEqual(124);
  });

  it('snaps scene durations cleanly to 4-beat bar boundaries', () => {
    // At 120 BPM, 4 beats = 2.0s
    expect(snapDurationToBeatGrid(3.7, 120, 4)).toBe(4.0);
    expect(snapDurationToBeatGrid(5.2, 120, 4)).toBe(6.0);
  });

  it('validates dj_visualizer and animated_video modes in StoryboardPlanSchema', () => {
    const plan = buildStoryboardFromScript({
      title: 'DJ Reel',
      scriptText: 'Drop the beat.\nAnimate the vectors.',
      aspectRatio: '9:16',
      visualMode: 'dj_visualizer',
      voiceId: 'am_adam',
      moodPhase: 'spike',
      baseLoop: 'BL-04',
    });
    plan.scenes[1].visualMode = 'animated_video';
    expect(StoryboardPlanSchema.safeParse(plan).success).toBe(true);
  });
});
