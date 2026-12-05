import { describe, expect, it } from 'vitest';
import {
  StoryboardPlanSchema,
  VISUAL_MODE_LABELS,
  VisualModeSchema,
} from '../src/schemas/storyboard';
import { buildStoryboardFromScript } from '../src/engine/scriptParser';
import { createDefaultAnimeLottieData } from '../src/engine/lottieRenderer';

describe('Anime & Animated Video Visual Modes', () => {
  it('validates anime_vrm, anime_motion, lottie_animation, and rive_animation in VisualModeSchema', () => {
    const modes = ['anime_vrm', 'anime_motion', 'lottie_animation', 'rive_animation'] as const;
    for (const mode of modes) {
      expect(VisualModeSchema.safeParse(mode).success).toBe(true);
      expect(VISUAL_MODE_LABELS[mode]).toBeTruthy();
    }
  });

  it('builds a schema-valid StoryboardPlan for each new animation mode', () => {
    const modes = ['anime_vrm', 'anime_motion', 'lottie_animation', 'rive_animation'] as const;
    for (const visualMode of modes) {
      const plan = buildStoryboardFromScript({
        title: `Test ${visualMode}`,
        scriptText: 'Scene one narration.\nScene two narration.',
        aspectRatio: '16:9',
        visualMode,
        voiceId: 'af_heart',
        moodPhase: 'hook',
        baseLoop: 'BL-04',
      });
      const parsed = StoryboardPlanSchema.safeParse(plan);
      expect(parsed.success).toBe(true);
      expect(plan.scenes[0].visualMode).toBe(visualMode);
    }
  });

  it('produces a valid built-in Lottie v5 animation JSON preset', () => {
    const data = createDefaultAnimeLottieData();
    expect(data.v).toBe('5.9.0');
    expect(data.fr).toBe(30);
    expect(data.op).toBe(90);
    expect(Array.isArray(data.layers)).toBe(true);
    expect((data.layers as unknown[]).length).toBeGreaterThanOrEqual(2);
  });
});
