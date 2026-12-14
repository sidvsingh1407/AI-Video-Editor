import { useCallback, useEffect, useRef, useState } from 'react';
import type { BusinessDna, PlanRequest, ScenePlan, StoryboardPlan } from '../schemas/storyboard';
import { createBlankScene } from '../engine/scriptParser';
import { generateStoryboardPlan } from '../services/aiService';
import { AssetRegistry, synthesizeTimelineBundle } from '../engine/timelineBuilder';
import { exportTimelineWithWebCodecs } from '../engine/exporter';
import { DEFAULT_DJ_REMIX_CONFIG, snapDurationToBeatGrid } from '../lib/djRemixEngine';
import type {
  DjRemixConfig,
  ExportResult,
  LocalSceneClip,
  PipelineProgress,
  PipelineStatus,
  TimelineBundle,
} from '../types';

export interface GeneratorState {
  status: PipelineStatus;
  progress: PipelineProgress;
  plan: StoryboardPlan | null;
  plannerProvider: string | null;
  timeline: TimelineBundle | null;
  exportResult: ExportResult | null;
  error: string | null;
  lastRequest: PlanRequest | null;
  localSceneClips: Record<string, LocalSceneClip>;
  djRemix: DjRemixConfig;
}

const INITIAL_PROGRESS: PipelineProgress = {
  stage: 'IDLE',
  percent: 0,
  message: 'Enter a prompt to generate a multi-scene video.',
};

export function useGeneratorStore() {
  const [state, setState] = useState<GeneratorState>({
    status: 'IDLE',
    progress: INITIAL_PROGRESS,
    plan: null,
    plannerProvider: null,
    timeline: null,
    exportResult: null,
    error: null,
    lastRequest: null,
    localSceneClips: {},
    djRemix: DEFAULT_DJ_REMIX_CONFIG,
  });

  const runIdRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const registryRef = useRef<AssetRegistry | null>(null);
  const exportUrlRef = useRef<string | null>(null);
  const localClipUrlsRef = useRef<Record<string, string>>({});

  const revokeExportUrl = useCallback(() => {
    if (exportUrlRef.current) {
      URL.revokeObjectURL(exportUrlRef.current);
      exportUrlRef.current = null;
    }
  }, []);

  const revokeAllLocalClips = useCallback(() => {
    for (const url of Object.values(localClipUrlsRef.current)) {
      URL.revokeObjectURL(url);
    }
    localClipUrlsRef.current = {};
  }, []);

  const disposeAssets = useCallback(() => {
    if (registryRef.current) {
      registryRef.current.dispose();
      registryRef.current = null;
    }
    revokeExportUrl();
  }, [revokeExportUrl]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      disposeAssets();
      revokeAllLocalClips();
    };
  }, [disposeAssets, revokeAllLocalClips]);

  const abortInFlight = useCallback(() => {
    runIdRef.current += 1;
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }, []);

  const submitPrompt = useCallback(
    async (req: PlanRequest) => {
      abortInFlight();
      disposeAssets();
      const myRunId = runIdRef.current;
      const controller = new AbortController();
      abortRef.current = controller;

      setState((prev) => ({
        ...prev,
        status: 'PLANNING',
        error: null,
        lastRequest: req,
        timeline: null,
        exportResult: null,
        progress: {
          stage: 'PLANNING',
          percent: 15,
          message: 'Designing validated storyboard & audio arc...',
        },
      }));

      try {
        const res = await generateStoryboardPlan(req, controller.signal);
        if (runIdRef.current !== myRunId) return;
        setState((prev) => ({
          ...prev,
          status: 'PLAN_REVIEW',
          plan: res.plan,
          plannerProvider: res.provider,
          progress: {
            stage: 'PLAN_REVIEW',
            percent: 100,
            message: `Storyboard ready (${res.plan.scenes.length} scenes via ${res.provider}). Review or synthesize.`,
          },
        }));
      } catch (err: unknown) {
        if (runIdRef.current !== myRunId) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setState((prev) => ({
          ...prev,
          status: 'FAILED_RECOVERABLE',
          error: err instanceof Error ? err.message : 'Storyboard planning failed',
          progress: {
            stage: 'FAILED_RECOVERABLE',
            percent: 0,
            message: 'Planning failed',
          },
        }));
      }
    },
    [abortInFlight, disposeAssets]
  );

  const loadManualPlan = useCallback(
    (plan: StoryboardPlan) => {
      abortInFlight();
      disposeAssets();
      setState((prev) => ({
        ...prev,
        status: 'PLAN_REVIEW',
        plan,
        plannerProvider: 'manual-script',
        timeline: null,
        exportResult: null,
        error: null,
        progress: {
          stage: 'PLAN_REVIEW',
          percent: 100,
          message: `Script loaded (${plan.scenes.length} scene${plan.scenes.length === 1 ? '' : 's'}). Configure voice, visuals & mood per scene.`,
        },
      }));
    },
    [abortInFlight, disposeAssets]
  );

  const addScene = useCallback(() => {
    setState((prev) => {
      if (!prev.plan || prev.plan.scenes.length >= 120) return prev;
      const last = prev.plan.scenes[prev.plan.scenes.length - 1];
      const nextScene = createBlankScene(prev.plan.scenes.length, {
        visualMode: last?.visualMode,
        voiceId: last?.voiceId,
        moodPhase: last?.moodPhase,
        baseLoop: last?.baseLoop,
      });
      return {
        ...prev,
        plan: {
          ...prev.plan,
          scenes: [...prev.plan.scenes, nextScene],
        },
      };
    });
  }, []);

  const duplicateScene = useCallback((sceneId: string) => {
    setState((prev) => {
      if (!prev.plan || prev.plan.scenes.length >= 120) return prev;
      const idx = prev.plan.scenes.findIndex((s) => s.id === sceneId);
      if (idx < 0) return prev;
      const src = prev.plan.scenes[idx];
      const copy = {
        ...src,
        id: `${src.id}-copy-${Date.now().toString(36).slice(-4)}`,
      };
      const next = [
        ...prev.plan.scenes.slice(0, idx + 1),
        copy,
        ...prev.plan.scenes.slice(idx + 1),
      ].map((s, i) => ({ ...s, index: i }));
      return {
        ...prev,
        plan: { ...prev.plan, scenes: next },
      };
    });
  }, []);

  const reorderScenes = useCallback((fromIndex: number, toIndex: number) => {
    setState((prev) => {
      if (!prev.plan) return prev;
      const list = [...prev.plan.scenes];
      if (
        fromIndex < 0 ||
        toIndex < 0 ||
        fromIndex >= list.length ||
        toIndex >= list.length ||
        fromIndex === toIndex
      ) {
        return prev;
      }
      const [moved] = list.splice(fromIndex, 1);
      list.splice(toIndex, 0, moved);
      return {
        ...prev,
        plan: {
          ...prev.plan,
          scenes: list.map((s, i) => ({ ...s, index: i })),
        },
      };
    });
  }, []);

  const splitScene = useCallback((sceneId: string) => {
    setState((prev) => {
      if (!prev.plan || prev.plan.scenes.length >= 120) return prev;
      const idx = prev.plan.scenes.findIndex((s) => s.id === sceneId);
      if (idx < 0) return prev;
      const src = prev.plan.scenes[idx];
      const halfDur = Math.max(1.5, Number((src.minDurationSec / 2).toFixed(1)));
      const words = src.narration.trim().split(/\s+/);
      const mid = Math.max(1, Math.floor(words.length / 2));
      const firstNarration = words.slice(0, mid).join(' ') || src.narration;
      const secondNarration = words.slice(mid).join(' ') || src.narration;
      const first = { ...src, minDurationSec: halfDur, narration: firstNarration };
      const second = {
        ...src,
        id: `${src.id}-split-${Date.now().toString(36).slice(-4)}`,
        minDurationSec: halfDur,
        narration: secondNarration,
      };
      const next = [
        ...prev.plan.scenes.slice(0, idx),
        first,
        second,
        ...prev.plan.scenes.slice(idx + 1),
      ].map((s, i) => ({ ...s, index: i }));
      return {
        ...prev,
        plan: { ...prev.plan, scenes: next },
      };
    });
  }, []);

  const setBrandDna = useCallback((brandDna: BusinessDna) => {
    setState((prev) => {
      if (!prev.plan) return prev;
      return {
        ...prev,
        plan: { ...prev.plan, brandDna },
      };
    });
  }, []);

  const removeScene = useCallback((sceneId: string) => {
    setState((prev) => {
      if (!prev.plan || prev.plan.scenes.length <= 1) return prev;
      const filtered = prev.plan.scenes
        .filter((s) => s.id !== sceneId)
        .map((s, idx) => ({ ...s, index: idx }));
      return {
        ...prev,
        plan: {
          ...prev.plan,
          scenes: filtered,
        },
      };
    });
  }, []);

  const setSceneClip = useCallback((sceneId: string, file: File) => {
    const prevUrl = localClipUrlsRef.current[sceneId];
    if (prevUrl) URL.revokeObjectURL(prevUrl);
    const blobUrl = URL.createObjectURL(file);
    localClipUrlsRef.current[sceneId] = blobUrl;

    const lowerName = file.name.toLowerCase();
    const kind: 'video' | 'image' | 'vrm' | 'lottie' | 'rive' = lowerName.endsWith('.vrm')
      ? 'vrm'
      : lowerName.endsWith('.json')
        ? 'lottie'
        : lowerName.endsWith('.riv')
          ? 'rive'
          : file.type.startsWith('video/')
            ? 'video'
            : 'image';

    const autoMode =
      kind === 'vrm'
        ? ('anime_vrm' as const)
        : kind === 'lottie'
          ? ('lottie_animation' as const)
          : kind === 'rive'
            ? ('rive_animation' as const)
            : ('animated_video' as const);

    setState((prev) => {
      const nextScenes = prev.plan
        ? prev.plan.scenes.map((s) => {
            if (s.id !== sceneId) return s;
            if (kind === 'vrm' || kind === 'lottie' || kind === 'rive') {
              return { ...s, visualMode: autoMode };
            }
            return s.visualMode !== 'stock_broll' && s.visualMode !== 'split_diagram'
              ? { ...s, visualMode: autoMode }
              : s;
          })
        : null;
      return {
        ...prev,
        plan: prev.plan && nextScenes ? { ...prev.plan, scenes: nextScenes } : prev.plan,
        localSceneClips: {
          ...prev.localSceneClips,
          [sceneId]: { blobUrl, kind, fileName: file.name },
        },
      };
    });
  }, []);

  const clearSceneClip = useCallback((sceneId: string) => {
    const prevUrl = localClipUrlsRef.current[sceneId];
    if (prevUrl) {
      URL.revokeObjectURL(prevUrl);
      delete localClipUrlsRef.current[sceneId];
    }
    setState((prev) => {
      const nextClips = { ...prev.localSceneClips };
      delete nextClips[sceneId];
      return { ...prev, localSceneClips: nextClips };
    });
  }, []);

  const setDjRemix = useCallback((djRemix: DjRemixConfig) => {
    setState((prev) => ({ ...prev, djRemix }));
  }, []);

  const snapScenesToBpm = useCallback((bpm: number) => {
    setState((prev) => {
      if (!prev.plan) return prev;
      const nextScenes = prev.plan.scenes.map((s) => ({
        ...s,
        minDurationSec: snapDurationToBeatGrid(s.minDurationSec, bpm, 4),
      }));
      return {
        ...prev,
        plan: { ...prev.plan, scenes: nextScenes },
      };
    });
  }, []);

  const updateScene = useCallback((sceneId: string, patch: Partial<ScenePlan>) => {
    setState((prev) => {
      if (!prev.plan) return prev;
      const nextScenes = prev.plan.scenes.map((s) =>
        s.id === sceneId ? { ...s, ...patch } : s
      );
      return {
        ...prev,
        plan: { ...prev.plan, scenes: nextScenes },
      };
    });
  }, []);

  const confirmAndSynthesize = useCallback(
    async (options: { enableVoice: boolean; enableMusic: boolean; enableWhisperAlignment: boolean }) => {
      if (!state.plan) return;
      abortInFlight();
      disposeAssets();
      const myRunId = runIdRef.current;
      const controller = new AbortController();
      abortRef.current = controller;
      const planSnapshot = state.plan;

      setState((prev) => ({
        ...prev,
        status: 'ASSET_SYNTHESIS',
        error: null,
        timeline: null,
        exportResult: null,
        progress: {
          stage: 'ASSET_SYNTHESIS',
          percent: 5,
          message: 'Initializing synthesis pipeline...',
        },
      }));

      try {
        const { bundle, registry } = await synthesizeTimelineBundle(planSnapshot, {
          enableVoice: options.enableVoice,
          enableMusic: options.enableMusic,
          enableWhisperAlignment: options.enableWhisperAlignment,
          localSceneClips: state.localSceneClips,
          djRemix: state.djRemix,
          signal: controller.signal,
          onProgress: (p) => {
            if (runIdRef.current !== myRunId) return;
            setState((prev) => ({ ...prev, status: p.stage, progress: p }));
          },
        });

        if (runIdRef.current !== myRunId) {
          registry.dispose();
          return;
        }

        registryRef.current = registry;
        setState((prev) => ({
          ...prev,
          status: 'PREVIEW_READY',
          timeline: bundle,
          progress: {
            stage: 'PREVIEW_READY',
            percent: 100,
            message: `Master timeline ready (${bundle.totalDurationSec.toFixed(1)}s).`,
          },
        }));
      } catch (err: unknown) {
        if (runIdRef.current !== myRunId) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setState((prev) => ({
          ...prev,
          status: 'FAILED_RECOVERABLE',
          error: err instanceof Error ? err.message : 'Asset synthesis failed',
          progress: {
            stage: 'FAILED_RECOVERABLE',
            percent: 0,
            message: 'Synthesis failed',
          },
        }));
      }
    },
    [abortInFlight, disposeAssets, state.djRemix, state.localSceneClips, state.plan]
  );

  const startExport = useCallback(
    async (options?: { fps?: number; streamToDisk?: boolean }) => {
      if (!state.timeline) return;
      abortInFlight();
      revokeExportUrl();
      const myRunId = runIdRef.current;
      const controller = new AbortController();
      abortRef.current = controller;
      const timelineSnapshot = state.timeline;
      const resolvedFps = options?.fps || (timelineSnapshot.totalDurationSec > 180 ? 15 : 30);

      setState((prev) => ({
        ...prev,
        status: 'RENDERING',
        error: null,
        exportResult: null,
        progress: {
          stage: 'RENDERING',
          percent: 0,
          message: `Starting deterministic WebCodecs render (${resolvedFps}fps)...`,
        },
      }));

      try {
        const result = await exportTimelineWithWebCodecs(timelineSnapshot, {
          fps: resolvedFps,
          streamToDisk: options?.streamToDisk,
          signal: controller.signal,
          onProgress: (percent, message) => {
            if (runIdRef.current !== myRunId) return;
            setState((prev) => ({
              ...prev,
              status: 'RENDERING',
              progress: { stage: 'RENDERING', percent, message },
            }));
          },
        });

        if (runIdRef.current !== myRunId) {
          if (result.url) URL.revokeObjectURL(result.url);
          return;
        }

        exportUrlRef.current = result.url || null;
        setState((prev) => ({
          ...prev,
          status: 'EXPORT_READY',
          exportResult: result,
          progress: {
            stage: 'EXPORT_READY',
            percent: 100,
            message: `Exported ${result.extension.toUpperCase()} (${(result.sizeBytes / 1024 / 1024).toFixed(2)} MB)`,
          },
        }));
      } catch (err: unknown) {
        if (runIdRef.current !== myRunId) return;
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setState((prev) => ({
          ...prev,
          status: 'FAILED_RECOVERABLE',
          error: err instanceof Error ? err.message : 'WebCodecs export failed',
          progress: {
            stage: 'FAILED_RECOVERABLE',
            percent: 0,
            message: 'Export failed',
          },
        }));
      }
    },
    [abortInFlight, revokeExportUrl, state.timeline]
  );

  const cancelCurrentRun = useCallback(() => {
    abortInFlight();
    setState((prev) => {
      if (prev.status === 'RENDERING' && prev.timeline) {
        return {
          ...prev,
          status: 'PREVIEW_READY',
          progress: { stage: 'PREVIEW_READY', percent: 100, message: 'Export cancelled.' },
        };
      }
      if ((prev.status === 'ASSET_SYNTHESIS' || prev.status === 'AUDIO_CAPTION_SYNC') && prev.plan) {
        return {
          ...prev,
          status: 'PLAN_REVIEW',
          progress: { stage: 'PLAN_REVIEW', percent: 100, message: 'Synthesis cancelled.' },
        };
      }
      return {
        ...prev,
        status: 'IDLE',
        progress: INITIAL_PROGRESS,
      };
    });
  }, [abortInFlight]);

  const resetAll = useCallback(() => {
    abortInFlight();
    disposeAssets();
    revokeAllLocalClips();
    setState({
      status: 'IDLE',
      progress: INITIAL_PROGRESS,
      plan: null,
      plannerProvider: null,
      timeline: null,
      exportResult: null,
      error: null,
      lastRequest: null,
      localSceneClips: {},
      djRemix: DEFAULT_DJ_REMIX_CONFIG,
    });
  }, [abortInFlight, disposeAssets, revokeAllLocalClips]);

  return {
    state,
    submitPrompt,
    loadManualPlan,
    addScene,
    removeScene,
    duplicateScene,
    reorderScenes,
    splitScene,
    setBrandDna,
    updateScene,
    setSceneClip,
    clearSceneClip,
    setDjRemix,
    snapScenesToBpm,
    confirmAndSynthesize,
    startExport,
    cancelCurrentRun,
    resetAll,
  };
}
