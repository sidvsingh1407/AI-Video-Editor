import {
  type AmbientFx,
  type AspectRatio,
  type BaseLoopId,
  type CameraMotion,
  type ColorTheme,
  type KokoroVoiceId,
  type MoodPhase,
  sanitizeControlChars,
  type ScenePlan,
  type StickPose,
  type StoryboardPlan,
  StoryboardPlanSchema,
  type VisualMode,
} from '../schemas/storyboard';

export interface DirectScriptOptions {
  title?: string;
  scriptText: string;
  aspectRatio: AspectRatio;
  visualMode: VisualMode;
  voiceId: KokoroVoiceId;
  moodPhase: MoodPhase;
  baseLoop: BaseLoopId;
  cameraMotion?: CameraMotion;
  ambientFx?: AmbientFx;
  colorTheme?: ColorTheme;
  minTotalDurationSec?: number;
}

const DEFAULT_PHASES: MoodPhase[] = ['hook', 'build', 'spike', 'reflect', 'neutral'];
const DEFAULT_POSES: StickPose[] = ['explain', 'point', 'think', 'walk', 'celebrate'];

function extractKeywords(text: string): string {
  const stop = new Set([
    'the', 'and', 'for', 'that', 'with', 'this', 'from', 'into', 'your', 'they',
    'have', 'will', 'about', 'when', 'where', 'what', 'which', 'their', 'there',
    'then', 'than', 'because', 'every', 'just', 'more', 'most', 'very',
  ]);
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4 && !stop.has(w));
  return (words.slice(0, 3).join(' ') || 'technology abstract').slice(0, 80);
}

function deriveVisualElements(narration: string, mode: VisualMode, index: number): string[] {
  if (mode === 'data_chart') {
    const numMatches = narration.match(/\b\d+(?:\.\d+)?%?/g);
    if (numMatches && numMatches.length >= 2) {
      return numMatches.slice(0, 4).map((val, i) => `Metric ${i + 1}: ${val}`);
    }
    return ['Baseline: 32%', 'Adoption: 74%', 'Peak Gain: 96%'];
  }
  if (mode === 'code_terminal') {
    return [
      `$ novacut render --scene ${index + 1}`,
      `const status = "VERIFIED";`,
      `await exportMP4({ fps: 30, sync: true });`,
    ];
  }
  const snippetTitle = narration.split(/\s+/).slice(0, 5).join(' ');
  return [
    snippetTitle.slice(0, 60) || `Scene ${index + 1}`,
    extractKeywords(narration).toUpperCase(),
  ];
}

function splitIntoChunks(raw: string): string[] {
  const cleaned = sanitizeControlChars(raw);
  if (!cleaned) return [];

  const lines = cleaned
    .split(/\r?\n+/)
    .map((l) => l.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  for (const line of lines) {
    if (line.length <= 220) {
      chunks.push(line);
      continue;
    }
    const sentences = line.match(/[^.!?]+[.!?]+|[^.!?]+$/g) || [line];
    let buf = '';
    for (const s of sentences) {
      const candidate = buf ? `${buf} ${s.trim()}` : s.trim();
      if (candidate.length > 220 && buf) {
        chunks.push(buf);
        buf = s.trim();
      } else {
        buf = candidate;
      }
    }
    if (buf) chunks.push(buf);
  }

  return chunks.slice(0, 120);
}

export function createBlankScene(
  index: number,
  defaults: {
    visualMode?: VisualMode;
    voiceId?: KokoroVoiceId;
    moodPhase?: MoodPhase;
    baseLoop?: BaseLoopId;
    cameraMotion?: CameraMotion;
    ambientFx?: AmbientFx;
    colorTheme?: ColorTheme;
  } = {}
): ScenePlan {
  return {
    id: `scene-${index + 1}-${Math.random().toString(36).slice(2, 6)}`,
    index,
    minDurationSec: 4,
    narration: 'Write your narration for this scene.',
    visualMode: defaults.visualMode || 'rough_sketch',
    visualQuery: 'abstract technology background',
    visualElements: ['Key Idea', 'Supporting Point'],
    transitionIn: index === 0 ? 'fade' : 'slide',
    moodPhase: defaults.moodPhase || DEFAULT_PHASES[index % DEFAULT_PHASES.length],
    cameraMotion: defaults.cameraMotion || 'steadicam_float',
    ambientFx: defaults.ambientFx || 'grid_drift',
    colorTheme: defaults.colorTheme || 'auto_mood',
    stickPose: DEFAULT_POSES[index % DEFAULT_POSES.length],
    voiceId: defaults.voiceId || 'af_heart',
    voiceSpeed: 1,
    baseLoop: defaults.baseLoop || 'BL-03',
  };
}

export function buildStoryboardFromScript(options: DirectScriptOptions): StoryboardPlan {
  const chunks = splitIntoChunks(options.scriptText);
  const safeChunks =
    chunks.length > 0 ? chunks : ['Write or paste your narration for scene one.'];

  const scenes: ScenePlan[] = safeChunks.map((narration, index) => {
    const wordCount = narration.split(/\s+/).filter(Boolean).length;
    const estDuration = Math.min(120, Math.max(2.5, Number((wordCount / 2.2).toFixed(1))));
    return {
      id: `manual-${index + 1}-${Math.random().toString(36).slice(2, 6)}`,
      index,
      minDurationSec: estDuration,
      narration: narration.slice(0, 1500),
      visualMode: options.visualMode,
      visualQuery: extractKeywords(narration),
      visualElements: deriveVisualElements(narration, options.visualMode, index),
      transitionIn: index === 0 ? 'fade' : 'slide',
      moodPhase: options.moodPhase,
      cameraMotion: options.cameraMotion || 'steadicam_float',
      ambientFx: options.ambientFx || 'grid_drift',
      colorTheme: options.colorTheme || 'auto_mood',
      stickPose: DEFAULT_POSES[index % DEFAULT_POSES.length],
      voiceId: options.voiceId,
      voiceSpeed: 1,
      baseLoop: options.baseLoop,
    };
  });

  const requestedTotal = options.minTotalDurationSec
    ? Math.min(1500, Math.max(5, options.minTotalDurationSec))
    : 0;

  if (requestedTotal > 0) {
    let currentSum = scenes.reduce((sum, s) => sum + s.minDurationSec, 0);
    if (currentSum < requestedTotal) {
      // Ensure enough scenes exist so each scene stays <= 120s
      while (scenes.length * 120 < requestedTotal && scenes.length < 120) {
        const nextIdx = scenes.length;
        const template = scenes[nextIdx % safeChunks.length];
        scenes.push({
          ...template,
          id: `manual-${nextIdx + 1}-${Math.random().toString(36).slice(2, 6)}`,
          index: nextIdx,
          stickPose: DEFAULT_POSES[nextIdx % DEFAULT_POSES.length],
          moodPhase: DEFAULT_PHASES[nextIdx % DEFAULT_PHASES.length],
          transitionIn: 'slide',
        });
      }
      const perScene = Math.min(120, Math.max(1.5, Number((requestedTotal / scenes.length).toFixed(2))));
      for (const s of scenes) {
        s.minDurationSec = perScene;
      }
      currentSum = scenes.reduce((sum, s) => sum + s.minDurationSec, 0);
      if (currentSum > 1500) {
        const scale = 1500 / currentSum;
        for (const s of scenes) {
          s.minDurationSec = Math.max(1.5, Number((s.minDurationSec * scale).toFixed(2)));
        }
      }
    }
  }

  const totalTarget = Math.min(
    1500,
    Math.max(5, Number(scenes.reduce((sum, s) => sum + s.minDurationSec, 0).toFixed(2)))
  );

  return StoryboardPlanSchema.parse({
    version: '1.0',
    title: sanitizeControlChars(options.title || '') || 'Custom Script Video',
    aspectRatio: options.aspectRatio,
    targetDurationSec: Number(totalTarget.toFixed(1)),
    scenes,
    audioArc: [
      {
        phase: options.moodPhase,
        baseLoop: options.baseLoop,
      },
    ],
    assumptions: ['Created in Direct Script Mode (zero LLM API required).'],
  });
}
