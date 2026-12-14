import React, { useState } from 'react';
import { Grid, Layers, Maximize2, Shield } from 'lucide-react';
import {
  COLOR_THEME_LABELS,
  VISUAL_MODE_LABELS,
  type NormalizedRect,
  type ScenePlan,
} from '../schemas/storyboard';

interface CompositionCanvasViewProps {
  scene: ScenePlan;
  aspectRatio: '16:9' | '9:16';
  onUpdateScene: (id: string, patch: Partial<ScenePlan>) => void;
}

const DEFAULT_RECT: NormalizedRect = { x: 0.08, y: 0.12, w: 0.84, h: 0.22 };

export function CompositionCanvasView({
  scene,
  aspectRatio,
  onUpdateScene,
}: CompositionCanvasViewProps) {
  const [showGuides, setShowGuides] = useState(true);
  const [showSafeZones, setShowSafeZones] = useState(true);

  const rect = scene.overlayRect ?? DEFAULT_RECT;

  const updateRect = (patch: Partial<NormalizedRect>) => {
    const next: NormalizedRect = {
      x: Math.min(0.95, Math.max(0, Number((patch.x ?? rect.x).toFixed(2)))),
      y: Math.min(0.95, Math.max(0, Number((patch.y ?? rect.y).toFixed(2)))),
      w: Math.min(1, Math.max(0.1, Number((patch.w ?? rect.w).toFixed(2)))),
      h: Math.min(1, Math.max(0.08, Number((patch.h ?? rect.h).toFixed(2)))),
    };
    if (next.x + next.w > 1) next.w = Number((1 - next.x).toFixed(2));
    if (next.y + next.h > 1) next.h = Number((1 - next.y).toFixed(2));
    onUpdateScene(scene.id, { overlayRect: next });
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Visual Stage */}
      <div className="lg:col-span-8 border border-[#D6D1C7] bg-white p-4 space-y-3">
        <div className="flex items-center justify-between border-b border-[#EFECE4] pb-2.5">
          <div className="flex items-center gap-2">
            <Maximize2 className="w-4 h-4 text-[#C84B31]" />
            <span className="text-xs font-mono uppercase tracking-wider font-semibold text-[#0F172A]">
              Composition Canvas ({aspectRatio})
            </span>
          </div>
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={() => setShowGuides((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 border text-[11px] font-mono cursor-pointer ${
                showGuides
                  ? 'bg-[#0F172A] text-white border-[#0F172A]'
                  : 'bg-white text-[#475569] border-[#D6D1C7]'
              }`}
            >
              <Grid className="w-3 h-3" /> Guides
            </button>
            <button
              type="button"
              onClick={() => setShowSafeZones((v) => !v)}
              className={`inline-flex items-center gap-1 px-2 py-1 border text-[11px] font-mono cursor-pointer ${
                showSafeZones
                  ? 'bg-[#0F172A] text-white border-[#0F172A]'
                  : 'bg-white text-[#475569] border-[#D6D1C7]'
              }`}
            >
              <Shield className="w-3 h-3" /> Safe Zones
            </button>
          </div>
        </div>

        <div className="bg-[#0B1220] p-6 flex items-center justify-center">
          <div
            className="relative bg-[#0F172A] border border-slate-700 overflow-hidden"
            style={{
              width: aspectRatio === '16:9' ? '100%' : '280px',
              maxWidth: aspectRatio === '16:9' ? '640px' : '280px',
              aspectRatio: aspectRatio === '16:9' ? '16 / 9' : '9 / 16',
            }}
          >
            {/* Rule of Thirds Guides */}
            {showGuides && (
              <div className="absolute inset-0 pointer-events-none">
                <div className="absolute left-1/3 top-0 bottom-0 w-px bg-white/15" />
                <div className="absolute left-2/3 top-0 bottom-0 w-px bg-white/15" />
                <div className="absolute top-1/3 left-0 right-0 h-px bg-white/15" />
                <div className="absolute top-2/3 left-0 right-0 h-px bg-white/15" />
              </div>
            )}

            {/* Safe Zone */}
            {showSafeZones && (
              <div className="absolute inset-[7%] border border-dashed border-[#C84B31]/70 pointer-events-none">
                <span className="absolute -top-4 left-0 text-[9px] font-mono text-[#C84B31]">
                  SAFE ZONE
                </span>
              </div>
            )}

            {/* Background Mode Label */}
            <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-400 px-4 text-center pointer-events-none">
              <span className="text-[10px] font-mono uppercase tracking-wider text-[#C84B31]">
                {VISUAL_MODE_LABELS[scene.visualMode]}
              </span>
              <span className="text-xs text-slate-300 mt-1">
                {scene.visualElements.slice(0, 3).join(' · ')}
              </span>
            </div>

            {/* Overlay Rect Box */}
            <div
              style={{
                left: `${rect.x * 100}%`,
                top: `${rect.y * 100}%`,
                width: `${rect.w * 100}%`,
                height: `${rect.h * 100}%`,
              }}
              className="absolute border-2 border-[#38BDF8] bg-[#38BDF8]/15 flex items-center justify-center px-2 text-center"
            >
              <span className="text-xs font-semibold text-white truncate">
                {scene.overlayText || 'Overlay Text Layer'}
              </span>
            </div>
          </div>
        </div>
      </div>

      {/* Layer & Transform Inspector */}
      <div className="lg:col-span-4 border border-[#D6D1C7] bg-white p-4 space-y-4">
        <div className="flex items-center gap-2 border-b border-[#EFECE4] pb-2.5">
          <Layers className="w-4 h-4 text-[#0F172A]" />
          <h3 className="text-xs font-mono uppercase tracking-wider font-semibold text-[#0F172A]">
            Layer &amp; Safe-Zone Transform
          </h3>
        </div>

        <div className="space-y-3 text-xs">
          <div>
            <label className="block font-mono text-[11px] text-[#475569] mb-1">
              Overlay Text
            </label>
            <input
              type="text"
              value={scene.overlayText ?? ''}
              onChange={(e) => onUpdateScene(scene.id, { overlayText: e.target.value })}
              className="w-full px-2.5 py-1.5 border border-[#D6D1C7] bg-[#F7F5F0] text-[#0F172A]"
              placeholder="Headline or lower-third"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            {(['x', 'y', 'w', 'h'] as const).map((axis) => (
              <div key={axis}>
                <div className="flex justify-between font-mono text-[11px] text-[#475569]">
                  <span className="uppercase">{axis}</span>
                  <span>{Math.round(rect[axis] * 100)}%</span>
                </div>
                <input
                  type="range"
                  min={axis === 'w' || axis === 'h' ? 0.1 : 0}
                  max={1}
                  step={0.02}
                  value={rect[axis]}
                  onChange={(e) => updateRect({ [axis]: parseFloat(e.target.value) })}
                  className="w-full accent-[#C84B31]"
                />
              </div>
            ))}
          </div>

          <div className="pt-2 border-t border-[#EFECE4] space-y-1.5">
            <p className="font-mono text-[11px] text-[#475569]">Layer Stack</p>
            <div className="p-2 border border-[#D6D1C7] bg-[#F7F5F0] font-mono text-[11px]">
              1. Overlay Text ({scene.overlayText ? 'Active' : 'Empty'})
            </div>
            <div className="p-2 border border-[#D6D1C7] bg-[#F7F5F0] font-mono text-[11px]">
              2. Foreground ({VISUAL_MODE_LABELS[scene.visualMode]})
            </div>
            <div className="p-2 border border-[#D6D1C7] bg-[#F7F5F0] font-mono text-[11px]">
              3. Theme ({COLOR_THEME_LABELS[scene.colorTheme ?? 'auto_mood']})
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
