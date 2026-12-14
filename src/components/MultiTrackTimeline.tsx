import React, { useState } from 'react';
import {
  Copy,
  Film,
  Mic,
  Music,
  Scissors,
  Sparkles,
  Trash2,
  Type,
  Volume2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { VISUAL_MODE_LABELS, type ScenePlan } from '../schemas/storyboard';

interface MultiTrackTimelineProps {
  scenes: ScenePlan[];
  selectedSceneId: string | null;
  onSelectScene: (id: string) => void;
  onReorderScenes: (fromIndex: number, toIndex: number) => void;
  onUpdateScene: (id: string, patch: Partial<ScenePlan>) => void;
  onSplitScene: (id: string) => void;
  onDuplicateScene: (id: string) => void;
  onRemoveScene: (id: string) => void;
  onSeekToSec?: (sec: number) => void;
}

export function MultiTrackTimeline({
  scenes,
  selectedSceneId,
  onSelectScene,
  onReorderScenes,
  onUpdateScene,
  onSplitScene,
  onDuplicateScene,
  onRemoveScene,
  onSeekToSec,
}: MultiTrackTimelineProps) {
  const [pxPerSec, setPxPerSec] = useState(26);
  const [dragIdx, setDragIdx] = useState<number | null>(null);

  let cursor = 0;
  const spans = scenes.map((s) => {
    const start = cursor;
    cursor += s.minDurationSec;
    return { scene: s, start, end: cursor };
  });
  const totalSec = Math.max(1, cursor);
  const totalWidth = Math.max(640, Math.round(totalSec * pxPerSec));

  const selected = scenes.find((s) => s.id === selectedSceneId) || scenes[0];

  return (
    <div className="border border-[#D6D1C7] bg-white">
      {/* Toolbar */}
      <div className="px-4 py-2.5 border-b border-[#D6D1C7] bg-[#F7F5F0] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <span className="text-xs font-mono uppercase tracking-wider font-semibold text-[#0F172A]">
            Multi-Track Timeline
          </span>
          <span className="text-[11px] font-mono text-[#64748B]">
            {scenes.length} scenes · {totalSec.toFixed(1)}s total
          </span>
        </div>

        <div className="flex items-center gap-2">
          {selected && (
            <>
              <button
                type="button"
                onClick={() =>
                  onUpdateScene(selected.id, {
                    minDurationSec: Math.max(1.5, Number((selected.minDurationSec - 1).toFixed(1))),
                  })
                }
                className="px-2 py-1 text-[11px] font-mono border border-[#D6D1C7] bg-white hover:border-[#0F172A] cursor-pointer"
              >
                -1s Trim
              </button>
              <button
                type="button"
                onClick={() =>
                  onUpdateScene(selected.id, {
                    minDurationSec: Math.min(120, Number((selected.minDurationSec + 1).toFixed(1))),
                  })
                }
                className="px-2 py-1 text-[11px] font-mono border border-[#D6D1C7] bg-white hover:border-[#0F172A] cursor-pointer"
              >
                +1s Extend
              </button>
              <button
                type="button"
                onClick={() => onSplitScene(selected.id)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono border border-[#D6D1C7] bg-white hover:border-[#0F172A] cursor-pointer"
              >
                <Scissors className="w-3 h-3" /> Split
              </button>
              <button
                type="button"
                onClick={() => onDuplicateScene(selected.id)}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono border border-[#D6D1C7] bg-white hover:border-[#0F172A] cursor-pointer"
              >
                <Copy className="w-3 h-3" /> Duplicate
              </button>
              {scenes.length > 1 && (
                <button
                  type="button"
                  onClick={() => onRemoveScene(selected.id)}
                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-mono border border-[#D6D1C7] bg-white text-[#C84B31] hover:border-[#C84B31] cursor-pointer"
                >
                  <Trash2 className="w-3 h-3" /> Delete
                </button>
              )}
            </>
          )}

          <div className="flex items-center gap-1 pl-2 border-l border-[#D6D1C7]">
            <button
              type="button"
              onClick={() => setPxPerSec((z) => Math.max(12, z - 6))}
              className="p-1 border border-[#D6D1C7] bg-white hover:border-[#0F172A] cursor-pointer"
              title="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPxPerSec((z) => Math.min(64, z + 6))}
              className="p-1 border border-[#D6D1C7] bg-white hover:border-[#0F172A] cursor-pointer"
              title="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Scrollable Multi-Track Canvas */}
      <div className="overflow-x-auto">
        <div className="min-w-full" style={{ width: totalWidth + 140 }}>
          {/* Time Ruler */}
          <div className="flex border-b border-[#D6D1C7] bg-[#EFECE4] text-[10px] font-mono text-[#475569]">
            <div className="w-[140px] shrink-0 px-3 py-1.5 border-r border-[#D6D1C7] font-semibold">
              TIMECODE
            </div>
            <div className="relative flex-1 h-6">
              {spans.map(({ scene, start }) => (
                <button
                  key={`ruler-${scene.id}`}
                  type="button"
                  onClick={() => onSeekToSec?.(start)}
                  style={{ left: start * pxPerSec }}
                  className="absolute top-0 bottom-0 px-1 border-l border-[#D6D1C7] hover:text-[#C84B31] cursor-pointer"
                >
                  {start.toFixed(1)}s
                </button>
              ))}
            </div>
          </div>

          {/* Track 1: Video Scenes (Drag-and-drop) */}
          <TrackRow icon={<Film className="w-3.5 h-3.5" />} label="Video Scenes">
            {spans.map(({ scene, start }, idx) => {
              const w = Math.max(44, scene.minDurationSec * pxPerSec - 2);
              const isSel = scene.id === selected?.id;
              return (
                <div
                  key={scene.id}
                  draggable
                  onDragStart={() => setDragIdx(idx)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => {
                    if (dragIdx !== null && dragIdx !== idx) {
                      onReorderScenes(dragIdx, idx);
                    }
                    setDragIdx(null);
                  }}
                  onClick={() => {
                    onSelectScene(scene.id);
                    onSeekToSec?.(start);
                  }}
                  style={{ left: start * pxPerSec, width: w }}
                  className={`absolute top-1 bottom-1 px-2 flex flex-col justify-center overflow-hidden border cursor-grab active:cursor-grabbing ${
                    isSel
                      ? 'bg-[#0F172A] text-white border-[#C84B31] ring-1 ring-[#C84B31]'
                      : 'bg-[#EFECE4] text-[#0F172A] border-[#D6D1C7] hover:border-[#0F172A]'
                  }`}
                >
                  <span className="text-[10px] font-mono font-semibold truncate">
                    #{idx + 1} {VISUAL_MODE_LABELS[scene.visualMode]}
                  </span>
                  <span className="text-[9px] font-mono opacity-75 truncate">
                    {scene.minDurationSec}s · {scene.transitionIn}
                  </span>
                </div>
              );
            })}
          </TrackRow>

          {/* Track 2: Overlays & Text */}
          <TrackRow icon={<Type className="w-3.5 h-3.5" />} label="Overlays / Text">
            {spans.map(({ scene, start }) => (
              <div
                key={`ov-${scene.id}`}
                style={{ left: start * pxPerSec, width: Math.max(36, scene.minDurationSec * pxPerSec - 2) }}
                className="absolute top-1.5 bottom-1.5 px-2 flex items-center bg-[#F7F5F0] border border-[#D6D1C7] text-[10px] font-mono text-[#475569] truncate"
              >
                {scene.overlayText || '—'}
              </div>
            ))}
          </TrackRow>

          {/* Track 3: Voiceover */}
          <TrackRow icon={<Mic className="w-3.5 h-3.5" />} label="Voiceover">
            {spans.map(({ scene, start }) => (
              <div
                key={`vo-${scene.id}`}
                style={{ left: start * pxPerSec, width: Math.max(36, scene.minDurationSec * pxPerSec - 2) }}
                className="absolute top-1.5 bottom-1.5 px-2 flex items-center bg-[#1B4332]/10 border border-[#1B4332]/40 text-[10px] text-[#1B4332] truncate"
              >
                {scene.narration}
              </div>
            ))}
          </TrackRow>

          {/* Track 4: Background Music */}
          <TrackRow icon={<Music className="w-3.5 h-3.5" />} label="Music Score">
            {spans.map(({ scene, start }) => (
              <div
                key={`mus-${scene.id}`}
                style={{ left: start * pxPerSec, width: Math.max(36, scene.minDurationSec * pxPerSec - 2) }}
                className="absolute top-1.5 bottom-1.5 px-2 flex items-center bg-[#0F172A]/5 border border-[#D6D1C7] text-[10px] font-mono text-[#475569] truncate"
              >
                {scene.baseLoop || 'BL-01'} · {scene.moodPhase}
              </div>
            ))}
          </TrackRow>

          {/* Track 5: Sound Effects */}
          <TrackRow icon={<Volume2 className="w-3.5 h-3.5" />} label="SFX Cues">
            {spans.map(({ scene, start }) => (
              <div
                key={`sfx-${scene.id}`}
                style={{ left: start * pxPerSec, width: Math.max(36, scene.minDurationSec * pxPerSec - 2) }}
                className="absolute top-1.5 bottom-1.5 px-2 flex items-center bg-[#C84B31]/10 border border-[#C84B31]/30 text-[10px] font-mono text-[#C84B31] truncate"
              >
                {scene.eventTrigger || 'ET-01'}
              </div>
            ))}
          </TrackRow>

          {/* Track 6: Transitions */}
          <TrackRow icon={<Sparkles className="w-3.5 h-3.5" />} label="Transitions">
            {spans.map(({ scene, start }) => (
              <div
                key={`tr-${scene.id}`}
                style={{ left: start * pxPerSec, width: Math.max(32, Math.min(72, scene.minDurationSec * pxPerSec - 2)) }}
                className="absolute top-2 bottom-2 px-1.5 flex items-center bg-[#0F172A] text-white text-[9px] font-mono uppercase truncate"
              >
                {scene.transitionIn}
              </div>
            ))}
          </TrackRow>
        </div>
      </div>
    </div>
  );
}

function TrackRow({
  icon,
  label,
  children,
}: {
  icon: React.ReactNode;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex border-b border-[#EFECE4] h-11">
      <div className="w-[140px] shrink-0 px-3 flex items-center gap-2 border-r border-[#D6D1C7] bg-[#F7F5F0] text-[11px] font-medium text-[#0F172A]">
        <span className="text-[#475569]">{icon}</span>
        <span className="truncate">{label}</span>
      </div>
      <div className="relative flex-1 bg-white">{children}</div>
    </div>
  );
}
