/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Film,
  FolderKanban,
  Layers,
  LayoutGrid,
  Loader2,
  Palette,
  Play,
  RotateCcw,
  Save,
  SlidersHorizontal,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { BrandStudioPanel } from './components/BrandStudioPanel';
import { CompositionCanvasView } from './components/CompositionCanvasView';
import { ExportModal } from './components/ExportModal';
import { MediaLibraryPanel } from './components/MediaLibraryPanel';
import { MultiTrackTimeline } from './components/MultiTrackTimeline';
import { PreviewPlayer } from './components/PreviewPlayer';
import { UgcStudioPanel } from './components/UgcStudioPanel';
import { CharacterBiblePanel } from './components/CharacterBiblePanel';
import { AnimeShotQueuePanel } from './components/AnimeShotQueuePanel';
import type { AnimeProjectMeta } from './schemas/animePipeline';
import {
  ProjectDashboard,
  loadSavedProjects,
  saveProjectsList,
  type SavedStudioProject,
} from './components/ProjectDashboard';
import { PromptPanel } from './components/PromptPanel';
import { StoryboardEditor } from './components/StoryboardEditor';
import {
  OFFICIAL_TARKAYA_SVG,
  loadCachedTarkayaBrand,
  saveCachedTarkayaBrand,
  type TarkayaBrandConfig,
} from './data/tarkayaBrandDna';
import { StoryboardPlanSchema, VISUAL_MODE_LABELS, type StoryboardPlan } from './schemas/storyboard';
import { useGeneratorStore } from './state/useGeneratorStore';

type StudioArea = 'projects' | 'studio' | 'anime' | 'ugc' | 'brand' | 'media';
type EditorView = 'storyboard' | 'scene' | 'timeline' | 'canvas' | 'preview' | 'brand';

export default function App() {
  const {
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
  } = useGeneratorStore();

  const [area, setArea] = useState<StudioArea>('studio');
  const [editorView, setEditorView] = useState<EditorView>('scene');
  const [selectedSceneId, setSelectedSceneId] = useState<string | null>(null);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [projects, setProjects] = useState<SavedStudioProject[]>(() => loadSavedProjects());
  const [brandConfig, setBrandConfig] = useState<TarkayaBrandConfig>(() =>
    loadCachedTarkayaBrand()
  );
  const [dragIndex, setDragIndex] = useState<number | null>(null);

  const [enableVoice, setEnableVoice] = useState(true);
  const [enableMusic, setEnableMusic] = useState(true);
  const [enableWhisper, setEnableWhisper] = useState(true);
  const [plannerConfigured, setPlannerConfigured] = useState<boolean | null>(null);
  const [returnUrl, setReturnUrl] = useState<string | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState<string | null>(null);
  const [animeMeta, setAnimeMeta] = useState<AnimeProjectMeta>({
    stylePreset: 'ufotable_sakuga',
    defaultCadence: 'on_twos_12fps',
    defaultVideoModel: 'wan2.2-ti2v-5b',
    allowHunyuanRestricted: false,
    characters: [],
  });

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data: { plannerConfigured?: boolean }) => {
        setPlannerConfigured(Boolean(data.plannerConfigured));
      })
      .catch(() => setPlannerConfigured(null));

    const params = new URLSearchParams(window.location.search);
    const storyboardUrl = params.get('storyboardUrl');
    const retUrl = params.get('returnUrl');
    if (
      retUrl &&
      (retUrl.startsWith('http://127.0.0.1') ||
        retUrl.startsWith('http://localhost') ||
        retUrl.startsWith('/'))
    ) {
      setReturnUrl(retUrl);
    }
    if (
      storyboardUrl &&
      (storyboardUrl.startsWith('http://127.0.0.1') ||
        storyboardUrl.startsWith('http://localhost') ||
        storyboardUrl.startsWith('/'))
    ) {
      fetch(storyboardUrl)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json();
        })
        .then((raw) => {
          const parsed = StoryboardPlanSchema.parse(raw);
          loadManualPlan(parsed);
          setBridgeStatus('Loaded storyboard from Content Engine.');
        })
        .catch((err: unknown) => {
          const msg = err instanceof Error ? err.message : 'Unknown error';
          setBridgeStatus(`Failed to load Content Engine storyboard: ${msg}`);
        });
    }
  }, [loadManualPlan]);

  useEffect(() => {
    if (!state.exportResult || !returnUrl) return;
    const videoPath =
      state.exportResult.savedFileName ||
      `novacut-export.${state.exportResult.extension}`;
    fetch(returnUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        video_path: videoPath,
        render_status: 'rendered',
        duration_sec: state.exportResult.durationSec,
        mime_type: state.exportResult.mimeType,
        size_bytes: state.exportResult.sizeBytes,
      }),
    })
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        setBridgeStatus(`Returned rendered video (${videoPath}) to Content Engine.`);
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : 'Unknown error';
        setBridgeStatus(`Failed to return video to Content Engine: ${msg}`);
      });
  }, [state.exportResult, returnUrl]);

  useEffect(() => {
    if (state.plan && state.plan.scenes.length > 0) {
      if (!selectedSceneId || !state.plan.scenes.some((s) => s.id === selectedSceneId)) {
        setSelectedSceneId(state.plan.scenes[0].id);
      }
    }
  }, [state.plan, selectedSceneId]);

  const handleUpdateBrandConfig = (next: TarkayaBrandConfig) => {
    setBrandConfig(next);
    saveCachedTarkayaBrand(next);
  };

  const persistPlanAsProject = (plan: StoryboardPlan, explicitId?: string) => {
    const id = explicitId || activeProjectId || `proj-${Date.now().toString(36)}`;
    const totalSec = plan.scenes.reduce((acc, s) => acc + s.minDurationSec, 0);
    const entry: SavedStudioProject = {
      id,
      title: plan.title,
      aspectRatio: plan.aspectRatio,
      durationSec: totalSec,
      sceneCount: plan.scenes.length,
      status: state.exportResult ? 'completed' : state.timeline ? 'ready' : 'draft',
      updatedAt: new Date().toISOString(),
      plan,
    };
    setActiveProjectId(id);
    setProjects((prev) => {
      const next = [entry, ...prev.filter((p) => p.id !== id)];
      saveProjectsList(next);
      return next;
    });
  };

  const handleOpenPlanInStudio = (plan: StoryboardPlan, projId?: string) => {
    const withBrand: StoryboardPlan = {
      ...plan,
      brandDna: plan.brandDna ?? brandConfig.dna,
    };
    loadManualPlan(withBrand);
    setSelectedSceneId(withBrand.scenes[0]?.id ?? null);
    if (projId) setActiveProjectId(projId);
    else persistPlanAsProject(withBrand);
    setArea('studio');
    setEditorView('scene');
  };

  const isBusy =
    state.status === 'PLANNING' ||
    state.status === 'ASSET_SYNTHESIS' ||
    state.status === 'AUDIO_CAPTION_SYNC' ||
    state.status === 'RENDERING';

  const selectedScene =
    state.plan?.scenes.find((s) => s.id === selectedSceneId) ?? state.plan?.scenes[0] ?? null;

  return (
    <div className="min-h-screen bg-[#F7F5F0] text-[#0F172A] flex flex-col font-sans">
      {/* Official Tarkaya Studio Header */}
      <header className="h-14 border-b border-[#0F172A] bg-[#0F172A] text-white px-5 flex items-center justify-between sticky top-0 z-30">
        <div className="flex items-center gap-6">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 bg-[#0B1220] border border-slate-700 flex items-center justify-center">
              <span dangerouslySetInnerHTML={{ __html: OFFICIAL_TARKAYA_SVG }} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="font-bold text-sm tracking-tight leading-none">
                  Tarkaya Video Studio
                </h1>
                <span className="text-[10px] font-mono px-1.5 py-0.5 bg-[#C84B31] text-white">
                  Ta-rk-ya
                </span>
              </div>
              <p className="text-[10px] font-mono text-slate-400 uppercase tracking-wider mt-0.5">
                AI Production &amp; Governance Studio
              </p>
            </div>
          </div>

          <nav className="hidden md:flex items-center gap-1">
            {(
              [
                { id: 'projects', label: 'Projects', icon: FolderKanban },
                { id: 'studio', label: 'Production Studio', icon: Film },
                { id: 'anime', label: 'Anime GPU', icon: Sparkles },
                { id: 'ugc', label: 'UGC Studio', icon: Sparkles },
                { id: 'brand', label: 'Brand Studio', icon: Palette },
                { id: 'media', label: 'Media Library', icon: Layers },
              ] as const
            ).map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setArea(id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  area === id
                    ? 'bg-white text-[#0F172A] font-semibold'
                    : 'text-slate-300 hover:text-white hover:bg-slate-800'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {label}
              </button>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-2.5">
          {state.plan && (
            <button
              type="button"
              onClick={() => state.plan && persistPlanAsProject(state.plan)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-mono bg-[#1B4332] text-white hover:opacity-90 cursor-pointer"
            >
              <Save className="w-3 h-3" />
              Save
            </button>
          )}
          <span
            data-testid="pipeline-status-badge"
            className="text-[11px] font-mono uppercase px-2.5 py-1 bg-[#0B1220] text-slate-200 border border-slate-700"
          >
            {state.status}
          </span>
          {state.status !== 'IDLE' && (
            <button
              type="button"
              onClick={() => {
                resetAll();
                setActiveProjectId(null);
              }}
              className="text-xs font-medium text-slate-300 hover:text-white flex items-center gap-1 px-2 py-1 hover:bg-slate-800 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          )}
        </div>
      </header>

      {/* Area A: Project Dashboard */}
      {area === 'projects' && (
        <main className="flex-1">
          <ProjectDashboard
            projects={projects}
            onOpenProject={(proj) => handleOpenPlanInStudio(proj.plan, proj.id)}
            onCreateNew={() => {
              resetAll();
              setActiveProjectId(null);
              setArea('studio');
            }}
            onLoadPreset={(plan) => handleOpenPlanInStudio(plan)}
            onImportPlan={(plan) => handleOpenPlanInStudio(plan)}
            onDuplicateProject={(id) => {
              const target = projects.find((p) => p.id === id);
              if (!target) return;
              const copy: SavedStudioProject = {
                ...target,
                id: `proj-${Date.now().toString(36)}`,
                title: `${target.title} (Copy)`,
                updatedAt: new Date().toISOString(),
              };
              const next = [copy, ...projects];
              setProjects(next);
              saveProjectsList(next);
            }}
            onDeleteProject={(id) => {
              const next = projects.filter((p) => p.id !== id);
              setProjects(next);
              saveProjectsList(next);
            }}
          />
        </main>
      )}

      {/* Area F: Self-Hosted Anime & 2D Animation Pipeline (Option A) */}
      {area === 'anime' && (
        <main className="flex-1 max-w-6xl w-full mx-auto p-6 space-y-6">
          <CharacterBiblePanel meta={animeMeta} onChange={setAnimeMeta} />
          <AnimeShotQueuePanel
            scenes={state.plan?.scenes || []}
            aspectRatio={state.plan?.aspectRatio || '16:9'}
            onSelectTakeUrl={(sceneId, url) => updateScene(sceneId, { selectedTakeUrl: url })}
          />
        </main>
      )}

      {/* Area E: UGC Studio (Open-AI-UGC Integration) */}
      {area === 'ugc' && (
        <main className="flex-1">
          <UgcStudioPanel
            projectId={activeProjectId || 'default'}
            onImportClipToTimeline={(clip) => {
              const newScene = {
                id: `ugc-scene-${Date.now().toString(36)}`,
                index: state.plan ? state.plan.scenes.length : 0,
                minDurationSec: Math.max(1.5, Math.min(120, clip.durationSec)),
                narration: clip.keepOriginalAudio
                  ? 'AI UGC clip audio active.'
                  : clip.title,
                visualMode: 'stock_broll' as const,
                visualQuery: clip.title.slice(0, 120),
                visualElements: [clip.title.slice(0, 60)],
                transitionIn: 'cut' as const,
                moodPhase: 'hook' as const,
                selectedStockUrl: clip.proxyVideoUrl,
                selectedStockKind: 'video' as const,
                selectedStockTitle: clip.title.slice(0, 120),
              };
              const nextPlan: StoryboardPlan = state.plan
                ? {
                    ...state.plan,
                    scenes: [...state.plan.scenes, newScene],
                  }
                : {
                    version: '1.0',
                    title: clip.title.slice(0, 100),
                    aspectRatio: clip.aspectRatio,
                    targetDurationSec: Math.max(5, clip.durationSec),
                    scenes: [newScene],
                    audioArc: [{ phase: 'hook', baseLoop: 'BL-02', eventTrigger: 'ET-01' }],
                    assumptions: ['Imported from UGC Studio'],
                    brandDna: brandConfig.dna,
                  };
              handleOpenPlanInStudio(nextPlan, activeProjectId || undefined);
            }}
          />
        </main>
      )}

      {/* Area C: Brand Studio */}
      {area === 'brand' && (
        <main className="flex-1">
          <BrandStudioPanel
            brandConfig={brandConfig}
            onUpdateBrandConfig={handleUpdateBrandConfig}
            currentPlan={state.plan}
            onApplyBrandToPlan={(dna) => {
              setBrandDna(dna);
              setArea('studio');
            }}
          />
        </main>
      )}

      {/* Area D: Media Library */}
      {area === 'media' && (
        <main className="flex-1">
          {state.plan ? (
            <MediaLibraryPanel
              scenes={state.plan.scenes}
              localClips={state.localSceneClips}
              onUploadClip={setSceneClip}
              onAssignStock={(sceneId, item) => {
                updateScene(sceneId, {
                  visualMode: 'stock_broll',
                  selectedStockUrl: item.proxyUrl,
                  selectedStockKind: item.kind,
                  selectedStockTitle: item.title,
                });
                setArea('studio');
              }}
            />
          ) : (
            <div className="max-w-3xl mx-auto px-6 py-16 text-center space-y-3">
              <p className="text-sm font-semibold text-[#0F172A]">No Active Storyboard</p>
              <p className="text-xs text-[#475569]">
                Open a project from Projects or generate a storyboard in Production Studio to assign media.
              </p>
              <button
                type="button"
                onClick={() => setArea('projects')}
                className="px-4 py-2 text-xs font-semibold bg-[#0F172A] text-white cursor-pointer"
              >
                Open Projects
              </button>
            </div>
          )}
        </main>
      )}

      {/* Area B: Video Production Workspace */}
      {area === 'studio' && (
        <main className="flex-1 max-w-7xl w-full mx-auto p-6 space-y-6">
          {plannerConfigured === false && (
            <div className="border border-[#B45309]/40 bg-[#EFECE4] p-3.5 text-xs text-[#0F172A] flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
              <div>
                <strong>Direct Script Mode ready (0 API keys needed):</strong> Paste your script or
                open an official blueprint from{' '}
                <button
                  type="button"
                  onClick={() => setArea('projects')}
                  className="underline font-semibold text-[#C84B31] cursor-pointer"
                >
                  Projects
                </button>
                . Add <code className="font-mono bg-white px-1">GEMINI_API_KEY</code> or{' '}
                <code className="font-mono bg-white px-1">GROQ_API_KEY</code> to{' '}
                <code className="font-mono bg-white px-1">.env</code> for AI Topic Planning.
              </div>
            </div>
          )}

          {isBusy && (
            <div
              data-testid="pipeline-progress-banner"
              className="border border-[#0F172A] bg-white p-4 flex items-center justify-between gap-4"
            >
              <div className="flex items-center gap-3 min-w-0">
                <Loader2 className="w-5 h-5 text-[#C84B31] animate-spin shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-[#0F172A] truncate">
                    {state.progress.message}
                  </p>
                  {state.progress.detail && (
                    <p className="text-xs font-mono text-[#475569] truncate">
                      {state.progress.detail}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex items-center gap-3 shrink-0">
                <span className="text-xs font-mono font-bold text-[#0F172A]">
                  {Math.round(state.progress.percent)}%
                </span>
                <button
                  type="button"
                  onClick={cancelCurrentRun}
                  className="px-3 py-1.5 text-xs font-bold uppercase text-[#C84B31] bg-white border border-[#C84B31] hover:bg-[#C84B31] hover:text-white flex items-center gap-1 cursor-pointer"
                >
                  <XCircle className="w-3.5 h-3.5" />
                  Cancel
                </button>
              </div>
            </div>
          )}

          {state.error && (
            <div
              data-testid="pipeline-error-banner"
              className="border border-[#C84B31] bg-white p-4 flex items-center justify-between gap-4 text-sm text-[#0F172A]"
            >
              <div className="flex items-center gap-2.5">
                <AlertTriangle className="w-4 h-4 text-[#C84B31] shrink-0" />
                <span>{state.error}</span>
              </div>
              {state.lastRequest && (
                <button
                  type="button"
                  onClick={() => void submitPrompt(state.lastRequest!)}
                  className="px-3 py-1.5 text-xs font-bold uppercase bg-[#C84B31] text-white shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              )}
            </div>
          )}

          <PromptPanel
            disabled={isBusy}
            plannerConfigured={plannerConfigured}
            initialRequest={state.lastRequest}
            onSubmitAI={(req) => void submitPrompt(req)}
            onSubmitManual={(plan) => handleOpenPlanInStudio(plan)}
          />

          {state.plan && (
            <div className="space-y-4">
              {/* 6 Synchronized Editor Views Switcher */}
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#D6D1C7] pb-2">
                <div className="flex flex-wrap items-center gap-1">
                  {(
                    [
                      { id: 'storyboard', label: '1. Storyboard', icon: LayoutGrid },
                      { id: 'scene', label: '2. Scene Editor', icon: SlidersHorizontal },
                      { id: 'timeline', label: '3. Timeline', icon: Film },
                      { id: 'canvas', label: '4. Canvas', icon: Layers },
                      { id: 'preview', label: '5. Preview', icon: Play },
                      { id: 'brand', label: '6. Brand View', icon: Sparkles },
                    ] as const
                  ).map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setEditorView(id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-mono border transition cursor-pointer ${
                        editorView === id
                          ? 'bg-[#0F172A] text-white border-[#0F172A] font-semibold'
                          : 'bg-white text-[#475569] border-[#D6D1C7] hover:border-[#0F172A]'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {label}
                    </button>
                  ))}
                </div>
                <span className="text-[11px] font-mono text-[#64748B]">
                  {state.plan.title} · {state.plan.aspectRatio}
                </span>
              </div>

              {/* View 1: Storyboard Cards with Drag-and-Drop */}
              {editorView === 'storyboard' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {state.plan.scenes.map((sc, idx) => (
                    <div
                      key={sc.id}
                      draggable
                      onDragStart={() => setDragIndex(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (dragIndex !== null && dragIndex !== idx) {
                          reorderScenes(dragIndex, idx);
                        }
                        setDragIndex(null);
                      }}
                      onClick={() => {
                        setSelectedSceneId(sc.id);
                        setEditorView('scene');
                      }}
                      className={`border p-3 bg-white cursor-grab active:cursor-grabbing space-y-2 transition ${
                        sc.id === selectedScene?.id
                          ? 'border-[#C84B31] ring-1 ring-[#C84B31]'
                          : 'border-[#D6D1C7] hover:border-[#0F172A]'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px] font-mono">
                        <span className="px-1.5 py-0.5 bg-[#0F172A] text-white">
                          SCENE {idx + 1}
                        </span>
                        <span className="text-[#475569]">
                          {sc.minDurationSec}s · {sc.transitionIn}
                        </span>
                      </div>
                      <p className="text-xs font-bold text-[#0F172A] truncate">
                        {VISUAL_MODE_LABELS[sc.visualMode]}
                      </p>
                      <p className="text-xs text-[#475569] line-clamp-2">{sc.narration}</p>
                    </div>
                  ))}
                </div>
              )}

              {/* View 2: Scene Editor */}
              {editorView === 'scene' && (
                <StoryboardEditor
                  plan={state.plan}
                  provider={state.plannerProvider}
                  enableVoice={enableVoice}
                  enableMusic={enableMusic}
                  enableWhisper={enableWhisper}
                  localSceneClips={state.localSceneClips}
                  djRemix={state.djRemix}
                  disabled={isBusy}
                  onToggleVoice={setEnableVoice}
                  onToggleMusic={setEnableMusic}
                  onToggleWhisper={setEnableWhisper}
                  onUpdateScene={updateScene}
                  onSetSceneClip={setSceneClip}
                  onClearSceneClip={clearSceneClip}
                  onChangeDjRemix={setDjRemix}
                  onSnapScenesToBpm={snapScenesToBpm}
                  onAddScene={addScene}
                  onRemoveScene={removeScene}
                  onSynthesize={() =>
                    void confirmAndSynthesize({
                      enableVoice,
                      enableMusic,
                      enableWhisperAlignment: enableWhisper,
                    })
                  }
                  onDiscard={resetAll}
                />
              )}

              {/* View 3: Multi-Track Timeline */}
              {editorView === 'timeline' && (
                <MultiTrackTimeline
                  scenes={state.plan.scenes}
                  selectedSceneId={selectedSceneId}
                  onSelectScene={setSelectedSceneId}
                  onReorderScenes={reorderScenes}
                  onUpdateScene={updateScene}
                  onSplitScene={splitScene}
                  onDuplicateScene={duplicateScene}
                  onRemoveScene={removeScene}
                />
              )}

              {/* View 4: Canvas / Composition View */}
              {editorView === 'canvas' && selectedScene && (
                <CompositionCanvasView
                  scene={selectedScene}
                  aspectRatio={state.plan.aspectRatio}
                  onUpdateScene={updateScene}
                />
              )}

              {/* View 5: Distraction-Free Preview */}
              {editorView === 'preview' && !state.timeline && (
                <div className="border border-[#D6D1C7] bg-white p-8 text-center space-y-3">
                  <p className="text-sm font-semibold text-[#0F172A]">
                    Synthesize Audio &amp; Timeline to Preview
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      void confirmAndSynthesize({
                        enableVoice,
                        enableMusic,
                        enableWhisperAlignment: enableWhisper,
                      })
                    }
                    className="px-4 py-2 text-xs font-semibold bg-[#C84B31] text-white cursor-pointer"
                  >
                    Synthesize &amp; Open Preview
                  </button>
                </div>
              )}

              {/* View 6: Brand Consistency View */}
              {editorView === 'brand' && (
                <BrandStudioPanel
                  brandConfig={brandConfig}
                  onUpdateBrandConfig={handleUpdateBrandConfig}
                  currentPlan={state.plan}
                  onApplyBrandToPlan={(dna) => setBrandDna(dna)}
                />
              )}
            </div>
          )}

          {state.timeline && (
            <PreviewPlayer
              timeline={state.timeline}
              isExporting={state.status === 'RENDERING'}
              onExport={(opts) => void startExport(opts)}
            />
          )}

          <ExportModal
            status={state.status}
            progress={state.progress}
            exportResult={state.exportResult}
            onCancel={cancelCurrentRun}
          />
        </main>
      )}
    </div>
  );
}
