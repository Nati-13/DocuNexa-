'use client';

import React from 'react';
import { Loader2, X } from 'lucide-react';

interface ProcessingProgressProps {
  isProcessing?: boolean;
  progress: number; // A measured 0-100 value, or NaN when the operation has no measurable progress.
  title?: string;
  subtitle?: string;
  statusText?: string;
  onCancel?: () => void;
}

export const ProcessingProgress: React.FC<ProcessingProgressProps> = ({
  isProcessing = true,
  progress,
  title = 'Processing your document...',
  subtitle = 'Applying high-precision in-browser modifications...',
  statusText,
  onCancel,
}) => {
  if (!isProcessing) return null;

  const displayTitle = statusText || title;
  const safeProgress = Number.isFinite(progress)
    ? Math.min(100, Math.max(0, Math.round(progress)))
    : null;

  return (
    <div
      aria-busy="true"
      className="w-full p-6 rounded-md bg-surface border border-border shadow-subtle space-y-4 animate-in fade-in duration-150"
    >
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-md bg-brand-50 dark:bg-brand-950/60 text-brand flex items-center justify-center">
            <Loader2 size={20} className="animate-spin" aria-hidden="true" />
          </div>
          <div>
            <h4 className="text-sm font-bold text-ink" aria-live="polite">{displayTitle}</h4>
            <p className="text-xs text-ink">{subtitle}</p>
          </div>
        </div>

        {onCancel && (
          <button
            type="button"
            aria-label="Cancel document processing"
            onClick={onCancel}
            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-surface transition-colors text-xs font-semibold flex items-center gap-1"
          >
            <X size={16} aria-hidden="true" />
            <span>Cancel</span>
          </button>
        )}
      </div>

      <div className="space-y-1.5">
        <div
          className="dnx-progress-track w-full h-2.5 rounded-full bg-paper overflow-hidden"
          role="progressbar"
          aria-label="Document processing"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={safeProgress ?? undefined}
          aria-valuetext={safeProgress === null ? 'Processing; progress not available' : `${safeProgress}%`}
        >
          <div
            className={`dnx-progress-fill h-full rounded-full transition-all duration-300 ease-out ${safeProgress === null ? 'dnx-progress-indeterminate' : ''}`}
            style={safeProgress === null ? undefined : { width: `${safeProgress}%` }}
          />
        </div>
        <div className="flex justify-between text-[11px] font-medium text-muted">
          <span>Processing client-side</span>
          <span>{safeProgress === null ? 'Processing…' : `${safeProgress}%`}</span>
        </div>
      </div>
    </div>
  );
};
