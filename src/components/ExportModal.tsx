import React, { useState } from 'react';
import { CheckCircle2, Download, XCircle } from 'lucide-react';
import type { ExportResult, PipelineProgress } from '../types';

interface ExportModalProps {
  status: string;
  progress: PipelineProgress;
  exportResult: ExportResult | null;
  onCancel: () => void;
}

export const ExportModal: React.FC<ExportModalProps> = ({
  status,
  progress,
  exportResult,
  onCancel,
}) => {
  const [verifiedDuration, setVerifiedDuration] = useState<number | null>(null);

  if (status !== 'RENDERING' && status !== 'EXPORT_READY') return null;

  return (
    <div className="bg-white rounded-2xl border border-border p-6 shadow-sm space-y-4">
      {status === 'RENDERING' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="font-bold text-base">Deterministic WebCodecs Render</h3>
              <p className="text-xs text-gray-500 font-mono">{progress.message}</p>
            </div>
            <button
              type="button"
              onClick={onCancel}
              className="px-3 py-1.5 text-xs font-bold uppercase text-red-600 border border-red-200 rounded-lg hover:bg-red-50 flex items-center gap-1.5"
            >
              <XCircle className="w-3.5 h-3.5" />
              Abort
            </button>
          </div>
          <div className="h-2.5 w-full bg-gray-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-blue-600 transition-all duration-150"
              style={{ width: `${Math.min(100, Math.max(0, progress.percent))}%` }}
            />
          </div>
          <div className="text-right text-xs font-mono text-gray-500">
            {Math.round(progress.percent)}%
          </div>
        </div>
      )}

      {status === 'EXPORT_READY' && exportResult && (
        <div className="space-y-4" data-testid="export-ready-panel">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-emerald-700">
              <CheckCircle2 className="w-5 h-5" />
              <div>
                <h3 className="font-bold text-base">Export Complete</h3>
                <p className="text-xs font-mono text-gray-600" data-testid="export-meta">
                  {exportResult.mimeType} · {(exportResult.sizeBytes / 1024).toFixed(1)} KB ·{' '}
                  {(verifiedDuration ?? exportResult.durationSec).toFixed(2)}s
                  {exportResult.streamedToDisk && exportResult.savedFileName
                    ? ` · Streamed to ${exportResult.savedFileName}`
                    : ''}
                </p>
              </div>
            </div>

            {exportResult.url && (
              <a
                href={exportResult.url}
                download={`novacut-${Date.now()}.${exportResult.extension}`}
                data-testid="download-export-link"
                className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold uppercase tracking-wider rounded-xl shadow-sm flex items-center gap-2"
              >
                <Download className="w-4 h-4" />
                Download .{exportResult.extension}
              </a>
            )}
          </div>

          {exportResult.url ? (
            <video
              src={exportResult.url}
              controls
              playsInline
              data-testid="exported-video-player"
              onLoadedMetadata={(e) => setVerifiedDuration(e.currentTarget.duration)}
              className="w-full max-h-[380px] rounded-xl bg-black"
            />
          ) : (
            <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
              Long-form video was streamed directly to disk as{' '}
              <code className="font-mono font-bold">{exportResult.savedFileName}</code> (memory-safe
              chunked MP4 mode). Open the file locally to play or inspect.
            </div>
          )}
        </div>
      )}
    </div>
  );
};
