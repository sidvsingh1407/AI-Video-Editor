/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Loader2,
  RotateCcw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import { ExportModal } from './components/ExportModal';
import { PreviewPlayer } from './components/PreviewPlayer';
import { PromptPanel } from './components/PromptPanel';
import { StoryboardEditor } from './components/StoryboardEditor';
import { useGeneratorStore } from './state/useGeneratorStore';

export default function App() {
  const {
    state,
    submitPrompt,
    loadManualPlan,
    addScene,
    removeScene,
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

  const [enableVoice, setEnableVoice] = useState(true);
  const [enableMusic, setEnableMusic] = useState(true);
  const [enableWhisper, setEnableWhisper] = useState(true);
  const [plannerConfigured, setPlannerConfigured] = useState<boolean | null>(null);

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data: { plannerConfigured?: boolean }) => {
        setPlannerConfigured(Boolean(data.plannerConfigured));
      })
      .catch(() => setPlannerConfigured(null));
  }, []);

  const isBusy =
    state.status === 'PLANNING' ||
    state.status === 'ASSET_SYNTHESIS' ||
    state.status === 'AUDIO_CAPTION_SYNC' ||
    state.status === 'RENDERING';

  return (
    <div className="min-h-screen bg-[#f8fafc] text-brand flex flex-col font-sans">
      <header className="h-14 border-b border-border bg-white px-6 flex items-center justify-between sticky top-0 z-20">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-lg bg-black flex items-center justify-center">
            <Sparkles className="w-4 h-4 text-white" />
          </div>
          <div>
            <h1 className="font-bold text-base tracking-tight leading-none">NovaCut AI</h1>
            <p className="text-[10px] font-mono text-gray-500 uppercase tracking-wider">
              Direct Script &amp; Prompt-to-Scene · WebCodecs Studio
            </p>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <span
            data-testid="pipeline-status-badge"
            className="text-[11px] font-mono uppercase px-2.5 py-1 rounded-full bg-gray-100 text-gray-700 border border-gray-200"
          >
            {state.status}
          </span>

          {state.status !== 'IDLE' && (
            <button
              type="button"
              onClick={resetAll}
              className="text-xs font-medium text-gray-600 hover:text-black flex items-center gap-1 px-2.5 py-1.5 rounded-lg hover:bg-gray-100"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              New Project
            </button>
          )}
        </div>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto p-6 space-y-6">
        {plannerConfigured === false && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-xs text-amber-900 flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
            <div>
              <strong>Direct Script Mode ready (0 API keys needed):</strong> Paste your script or
              add scenes manually below. To also use the optional <em>AI Topic Planner</em>, add{' '}
              <code className="font-mono bg-amber-100 px-1 rounded">GEMINI_API_KEY</code> (or{' '}
              <code className="font-mono bg-amber-100 px-1 rounded">GROQ_API_KEY</code>) to{' '}
              <code className="font-mono bg-amber-100 px-1 rounded">.env</code>.
            </div>
          </div>
        )}

        {isBusy && (
          <div
            data-testid="pipeline-progress-banner"
            className="rounded-xl border border-blue-200 bg-blue-50/70 p-4 flex items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3 min-w-0">
              <Loader2 className="w-5 h-5 text-blue-600 animate-spin shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-blue-950 truncate">
                  {state.progress.message}
                </p>
                {state.progress.detail && (
                  <p className="text-xs font-mono text-blue-700 truncate">
                    {state.progress.detail}
                  </p>
                )}
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <span className="text-xs font-mono font-bold text-blue-800">
                {Math.round(state.progress.percent)}%
              </span>
              <button
                type="button"
                onClick={cancelCurrentRun}
                className="px-3 py-1.5 text-xs font-bold uppercase text-red-600 bg-white border border-red-200 rounded-lg hover:bg-red-50 flex items-center gap-1"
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
            className="rounded-xl border border-red-200 bg-red-50 p-4 flex items-center justify-between gap-4 text-sm text-red-900"
          >
            <div className="flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
              <span>{state.error}</span>
            </div>
            {state.lastRequest && (
              <button
                type="button"
                onClick={() => void submitPrompt(state.lastRequest!)}
                className="px-3 py-1.5 text-xs font-bold uppercase bg-red-600 text-white rounded-lg hover:bg-red-700 shrink-0"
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
          onSubmitManual={loadManualPlan}
        />

        {state.plan && (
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
    </div>
  );
}
