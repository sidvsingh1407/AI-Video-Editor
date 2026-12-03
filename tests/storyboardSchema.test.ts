import { describe, expect, it } from 'vitest';
import {
  NormalizedRectSchema,
  PlanRequestSchema,
  StoryboardPlanSchema,
} from '../src/schemas/storyboard';
import { buildStoryboardFromScript } from '../src/engine/scriptParser';

describe('Storyboard Schema Contracts', () => {
  it('accepts valid normalized coordinates within [0, 1]', () => {
    expect(NormalizedRectSchema.safeParse({ x: 0.1, y: 0.2, w: 0.5, h: 0.3 }).success).toBe(true);
  });

  it('rejects legacy 1280x720 pixel coordinates', () => {
    const res = NormalizedRectSchema.safeParse({ x: 1000, y: 40, w: 240, h: 120 });
    expect(res.success).toBe(false);
  });

  it('rejects rect overflowing canvas bounds', () => {
    const res = NormalizedRectSchema.safeParse({ x: 0.8, y: 0.8, w: 0.5, h: 0.5 });
    expect(res.success).toBe(false);
  });

  it('rejects forbidden URLs or secret names inside narration', () => {
    const res = StoryboardPlanSchema.safeParse({
      version: '1.0',
      title: 'Test',
      aspectRatio: '16:9',
      targetDurationSec: 15,
      scenes: [
        {
          id: 's1',
          index: 0,
          minDurationSec: 5,
          narration: 'Check http://169.254.169.254/latest/meta-data now',
          visualMode: 'kinetic_type',
          visualQuery: 'server rack',
          visualElements: ['Server'],
          transitionIn: 'cut',
          moodPhase: 'hook',
        },
      ],
      audioArc: [{ phase: 'hook', baseLoop: 'BL-01' }],
      assumptions: [],
    });
    expect(res.success).toBe(false);
  });

  it('rejects whitespace-only prompt requests', () => {
    expect(PlanRequestSchema.safeParse({ prompt: '   \n\t  ' }).success).toBe(false);
  });

  it('builds a schema-valid StoryboardPlan directly from a user script without any API key', () => {
    const plan = buildStoryboardFromScript({
      title: 'Manual Test',
      scriptText: 'First scene line.\nSecond scene line.',
      aspectRatio: '16:9',
      visualMode: 'rough_sketch',
      voiceId: 'am_adam',
      moodPhase: 'build',
      baseLoop: 'BL-02',
    });

    expect(plan.scenes.length).toBe(2);
    expect(plan.scenes[0].voiceId).toBe('am_adam');
    expect(plan.scenes[1].baseLoop).toBe('BL-02');
    expect(StoryboardPlanSchema.safeParse(plan).success).toBe(true);
  });

  it('supports extended visual modes, stick poses, camera motions, ambient FX, and color themes', () => {
    const plan = buildStoryboardFromScript({
      title: 'Chart & Stick Demo',
      scriptText: 'Legacy 25%, Canvas 64%, WebCodecs 98%.\nSecond scene line.',
      aspectRatio: '9:16',
      visualMode: 'data_chart',
      voiceId: 'af_bella',
      moodPhase: 'spike',
      baseLoop: 'BL-04',
      cameraMotion: 'ken_burns_in',
      ambientFx: 'waveform_bars',
      colorTheme: 'ivory_whiteboard',
    });

    expect(plan.scenes[0].visualMode).toBe('data_chart');
    expect(plan.scenes[0].visualElements[0]).toContain('25%');
    expect(plan.scenes[0].cameraMotion).toBe('ken_burns_in');
    expect(plan.scenes[0].ambientFx).toBe('waveform_bars');
    expect(plan.scenes[0].colorTheme).toBe('ivory_whiteboard');
    expect(plan.aspectRatio).toBe('9:16');
    expect(StoryboardPlanSchema.safeParse(plan).success).toBe(true);
  });

  it('supports 15-25 minute (1200s-1500s) long-form scripts cleanly', () => {
    const scriptLines = Array.from({ length: 12 }, (_, i) => `Chapter ${i + 1} explanation.`).join('\n');
    const longPlan = buildStoryboardFromScript({
      title: '20-Min Documentary',
      scriptText: scriptLines,
      aspectRatio: '16:9',
      visualMode: 'stick_character',
      voiceId: 'af_heart',
      moodPhase: 'build',
      baseLoop: 'BL-03',
      minTotalDurationSec: 1200,
    });

    const totalSec = longPlan.scenes.reduce((acc, s) => acc + s.minDurationSec, 0);
    expect(totalSec).toBeGreaterThanOrEqual(1199);
    expect(longPlan.targetDurationSec).toBe(1200);
    expect(StoryboardPlanSchema.safeParse(longPlan).success).toBe(true);
    expect(PlanRequestSchema.safeParse({ prompt: 'Long form video test', targetDurationSec: 1500 }).success).toBe(true);
    expect(PlanRequestSchema.safeParse({ prompt: 'Too long test', targetDurationSec: 1800 }).success).toBe(false);
  });
});
