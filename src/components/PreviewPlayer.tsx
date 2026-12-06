import React, { useEffect, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Film, Volume2 } from 'lucide-react';
import { AudioMixingEngine } from '../lib/audioEngine';
import { renderTimelineFrame } from '../engine/sceneRenderer';
import { ensureGoogleFontLoaded } from '../lib/fontLoader';
import type { TimelineBundle } from '../types';

interface PreviewPlayerProps {
  timeline: TimelineBundle;
  isExporting: boolean;
  onExport: (options?: { fps: number; streamToDisk: boolean }) => void;
}

function formatClock(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}

export const PreviewPlayer: React.FC<PreviewPlayerProps> = ({
  timeline,
  isExporting,
  onExport,
}) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const audioRef = useRef<AudioMixingEngine | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [exportFps, setExportFps] = useState<number>(() =>
    timeline.totalDurationSec > 600 ? 24 : 30
  );
  const [streamToDisk, setStreamToDisk] = useState<boolean>(
    () => timeline.totalDurationSec > 300
  );
  const currentTimeRef = useRef(0);
  const canStreamDisk =
    typeof window !== 'undefined' &&
    typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === 'function';

  const isPortrait = timeline.plan.aspectRatio === '9:16';
  const width = isPortrait ? 720 : 1280;
  const height = isPortrait ? 1280 : 720;

  useEffect(() => {
    audioRef.current = new AudioMixingEngine();
    if (timeline.plan.brandDna) {
      void ensureGoogleFontLoaded(timeline.plan.brandDna.typography.headingFont);
      void ensureGoogleFontLoaded(timeline.plan.brandDna.typography.bodyFont);
    }
    return () => {
      audioRef.current?.dispose();
    };
  }, [timeline.plan.brandDna]);

  // Draw current frame whenever timeline or scrubbed position changes
  useEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    renderTimelineFrame(ctx, width, height, timeline, currentTimeRef.current);
  }, [timeline, width, height, currentTime]);

  // Real wall-clock preview loop (performance.now delta, clamped <= 0.1s)
  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let lastTs = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.1, Math.max(0, (now - lastTs) / 1000));
      lastTs = now;

      const next = currentTimeRef.current + dt;
      if (next >= timeline.totalDurationSec) {
        currentTimeRef.current = timeline.totalDurationSec;
        setCurrentTime(timeline.totalDurationSec);
        setIsPlaying(false);
        audioRef.current?.stop();
        return;
      }

      currentTimeRef.current = next;
      setCurrentTime(next);

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (ctx) {
        // Sync any active stock video element cleanly during preview
        for (const scene of timeline.scenes) {
          const v = scene.stockMedia?.videoEl;
          if (v && next >= scene.startSec && next < scene.endSec) {
            const targetLocal = (next - scene.startSec) % Math.max(0.5, v.duration || 5);
            if (Math.abs(v.currentTime - targetLocal) > 0.25) {
              v.currentTime = targetLocal;
            }
          }
        }
        renderTimelineFrame(ctx, width, height, timeline, next);
      }

      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, timeline, width, height]);

  const startAudioAt = async (offsetSec: number) => {
    if (timeline.masterAudioBuffer) {
      await audioRef.current?.playFromOffset(timeline.masterAudioBuffer, offsetSec);
    } else if (timeline.renderAudioChunk) {
      await audioRef.current?.playStreamed(
        offsetSec,
        timeline.totalDurationSec,
        timeline.renderAudioChunk
      );
    }
  };

  const togglePlayback = async () => {
    if (isExporting) return;
    if (isPlaying) {
      setIsPlaying(false);
      audioRef.current?.stop();
      return;
    }

    if (currentTimeRef.current >= timeline.totalDurationSec - 0.05) {
      currentTimeRef.current = 0;
      setCurrentTime(0);
    }

    await startAudioAt(currentTimeRef.current);
    setIsPlaying(true);
  };

  const handleSeek = async (sec: number) => {
    const clamped = Math.max(0, Math.min(sec, timeline.totalDurationSec));
    currentTimeRef.current = clamped;
    setCurrentTime(clamped);
    if (isPlaying) {
      await startAudioAt(clamped);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-border p-6 shadow-sm space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-bold text-base tracking-tight">Master Preview &amp; Timeline</h2>
          <p className="text-xs text-gray-500 font-mono">
            {width}x{height} · {formatClock(timeline.totalDurationSec)} ({timeline.totalDurationSec.toFixed(1)}s) · 48kHz{' '}
            {timeline.masterAudioBuffer ? 'Stereo Master' : 'Chunked Stream'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Export frame rate"
            data-testid="export-fps-select"
            value={exportFps}
            disabled={isExporting}
            onChange={(e) => setExportFps(Number(e.target.value))}
            className="text-xs font-mono bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-2"
          >
            <option value={15}>15 FPS (Fast Long-Form)</option>
            <option value={24}>24 FPS (Cinema)</option>
            <option value={30}>30 FPS (Smooth)</option>
          </select>

          {canStreamDisk && (
            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 bg-gray-50 border border-gray-200 rounded-xl px-2.5 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={streamToDisk}
                disabled={isExporting}
                onChange={(e) => setStreamToDisk(e.target.checked)}
                className="rounded accent-blue-600"
              />
              Stream MP4 to Disk
            </label>
          )}

          <button
            type="button"
            disabled={isExporting}
            onClick={() => {
              if (isPlaying) {
                setIsPlaying(false);
                audioRef.current?.stop();
              }
              onExport({ fps: exportFps, streamToDisk });
            }}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow-sm flex items-center gap-2"
          >
            <Film className="w-4 h-4" />
            Export Video (WebCodecs)
          </button>
        </div>
      </div>

      <div className="w-full bg-black rounded-xl overflow-hidden flex items-center justify-center max-h-[460px]">
        <canvas
          ref={canvasRef}
          width={width}
          height={height}
          data-testid="preview-canvas"
          className={isPortrait ? 'h-[440px] w-auto object-contain' : 'w-full h-auto max-h-[440px] object-contain'}
        />
      </div>

      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => void togglePlayback()}
          disabled={isExporting}
          aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
          className="w-10 h-10 rounded-full bg-black text-white flex items-center justify-center hover:scale-105 transition-transform"
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
        </button>
        <button
          type="button"
          onClick={() => void handleSeek(0)}
          disabled={isExporting}
          aria-label="Restart preview"
          className="p-2 rounded-lg border border-gray-200 hover:bg-gray-100"
        >
          <RotateCcw className="w-4 h-4" />
        </button>

        <input
          type="range"
          min={0}
          max={timeline.totalDurationSec}
          step={0.05}
          value={currentTime}
          onChange={(e) => void handleSeek(Number(e.target.value))}
          className="flex-1 accent-blue-600"
        />

        <span className="text-xs font-mono text-gray-600 flex items-center gap-1.5">
          <Volume2 className="w-3.5 h-3.5" />
          {formatClock(currentTime)} / {formatClock(timeline.totalDurationSec)}
        </span>
      </div>

      <div className="flex gap-1.5 overflow-x-auto pb-1">
        {timeline.scenes.map((scene) => (
          <button
            key={scene.id}
            type="button"
            onClick={() => void handleSeek(scene.startSec)}
            className={`flex-shrink-0 text-left px-3 py-2 rounded-lg border text-xs transition-colors ${
              currentTime >= scene.startSec && currentTime < scene.endSec
                ? 'border-blue-500 bg-blue-50/70'
                : 'border-gray-200 bg-gray-50 hover:bg-gray-100'
            }`}
          >
            <div className="font-mono font-bold text-[10px] text-gray-700">
              #{scene.index + 1} · {scene.actualDurationSec.toFixed(1)}s
            </div>
            <div className="text-[11px] text-gray-600 truncate max-w-[160px]">
              {scene.visualMode}
            </div>
            {scene.fallbackReason && (
              <div className="text-[10px] text-amber-700 truncate max-w-[160px]">
                Fallback visual
              </div>
            )}
          </button>
        ))}
      </div>
    </div>
  );
};
