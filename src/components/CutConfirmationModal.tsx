'use client';

import React from 'react';
import {
  Scissors,
  AlertTriangle,
  FileText,
  CheckCircle2,
  X,
  Info,
  Layers,
  ArrowRight
} from 'lucide-react';
import { DetectedPart } from '@/types';
import { useAccessibleDialog } from '@/lib/a11y/useAccessibleDialog';

interface CutConfirmationModalProps {
  isOpen: boolean;
  parts: DetectedPart[];
  totalPages: number;
  originalFileSize: number;
  originalFileName: string;
  onConfirm: () => void;
  onClose: () => void;
  isProcessing?: boolean;
}

function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
}

export const CutConfirmationModal: React.FC<CutConfirmationModalProps> = ({
  isOpen,
  parts,
  totalPages,
  originalFileSize,
  originalFileName,
  onConfirm,
  onClose,
  isProcessing = false,
}) => {
  const dialogRef = useAccessibleDialog<HTMLDivElement>({
    isOpen,
    onClose,
    disableEscapeClose: isProcessing,
  });

  if (!isOpen) return null;

  // Calculate page coverage set
  const assignedPagesSet = new Set<number>();
  for (const part of parts) {
    const s = Math.max(1, part.startPage);
    const e = Math.min(totalPages, part.endPage);
    for (let p = s; p <= e; p++) {
      assignedPagesSet.add(p);
    }
  }

  const assignedCount = assignedPagesSet.size;
  const unassignedCount = Math.max(0, totalPages - assignedCount);

  // Group unassigned page ranges for clear summary
  const unassignedRanges: string[] = [];
  let rangeStart: number | null = null;
  for (let p = 1; p <= totalPages; p++) {
    if (!assignedPagesSet.has(p)) {
      if (rangeStart === null) rangeStart = p;
    } else {
      if (rangeStart !== null) {
        unassignedRanges.push(
          rangeStart === p - 1 ? `Page ${rangeStart}` : `Pages ${rangeStart}–${p - 1}`
        );
        rangeStart = null;
      }
    }
  }
  if (rangeStart !== null) {
    unassignedRanges.push(
      rangeStart === totalPages ? `Page ${rangeStart}` : `Pages ${rangeStart}–${totalPages}`
    );
  }

  // Find any units with confidence < 60%
  const lowConfidenceUnits = parts.filter(
    (p) => (p.confidenceScore !== undefined && p.confidenceScore < 60) || p.confidence === 'Low'
  );

  // Detect overlapping ranges among parts
  const overlappingPairs: Array<{
    partA: DetectedPart;
    partB: DetectedPart;
    overlapStart: number;
    overlapEnd: number;
  }> = [];

  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i];
      const b = parts[j];
      const s = Math.max(a.startPage, b.startPage);
      const e = Math.min(a.endPage, b.endPage);
      if (s <= e) {
        overlappingPairs.push({
          partA: a,
          partB: b,
          overlapStart: s,
          overlapEnd: e,
        });
      }
    }
  }

  // Estimated total download size based on page ratio
  const avgBytesPerPage = totalPages > 0 ? originalFileSize / totalPages : 0;
  const estimatedTotalBytes = Math.round(avgBytesPerPage * assignedCount * 1.05); // slight overhead for individual PDF headers

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="cut-confirmation-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-ink/50 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div
        ref={dialogRef}
        className="bg-surface rounded-md border border-border text-ink max-w-xl w-full flex flex-col shadow-subtle overflow-hidden max-h-[90vh]"
      >
        {/* Header */}
        <div className="px-6 py-4 border-b border-border flex items-center justify-between bg-paper">
          <div className="flex items-center space-x-2">
            <div className="w-8 h-8 rounded-md bg-brand/10 border border-brand/20 flex items-center justify-center text-brand">
              <Scissors className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h3 id="cut-confirmation-title" className="font-bold text-ink text-base">Confirm PDF Cutting Plan</h3>
              <p className="text-xs text-muted">Review extraction boundaries before cutting begins</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isProcessing}
            aria-label="Close confirmation"
            className="w-8 h-8 rounded-md flex items-center justify-center text-muted hover:text-ink hover:bg-surface transition-colors cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 space-y-4 overflow-y-auto text-xs">
          {/* Key Metrics Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            <div className="p-3 rounded-md bg-paper border border-border">
              <span className="text-muted block text-[11px]">Units to Create</span>
              <span className="font-bold text-ink text-base">{parts.length} files</span>
            </div>
            <div className="p-3 rounded-md bg-paper border border-border">
              <span className="text-muted block text-[11px]">Pages Covered</span>
              <span className="font-bold text-brand text-base">
                {assignedCount} / {totalPages}
              </span>
            </div>
            <div className="p-3 rounded-md bg-paper border border-border">
              <span className="text-muted block text-[11px]">Excluded Pages</span>
              <span
                className={`font-bold text-base ${
                  unassignedCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-muted'
                }`}
              >
                {unassignedCount} pages
              </span>
            </div>
            <div className="p-3 rounded-md bg-paper border border-border">
              <span className="text-muted block text-[11px]">Est. Total Size</span>
              <span className="font-bold text-ink text-base">{formatBytes(estimatedTotalBytes)}</span>
            </div>
          </div>

          {/* Overlapping Ranges Alert */}
          {overlappingPairs.length > 0 && (
            <div className="p-3.5 rounded-md bg-rose-500/10 border border-rose-500/30 text-rose-900 dark:text-rose-200 space-y-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span className="font-bold">
                  {overlappingPairs.length} Overlapping Page Range{overlappingPairs.length > 1 ? 's' : ''} Detected
                </span>
              </div>
              <p className="text-muted leading-relaxed">
                The following parts share pages. The overlapping pages will be extracted into multiple PDF files:
              </p>
              <ul className="space-y-1 pl-6 list-disc text-muted">
                {overlappingPairs.map((pair, idx) => (
                  <li key={idx}>
                    <span className="font-semibold text-ink">{pair.partA.title}</span> (Pages {pair.partA.startPage}–{pair.partA.endPage}) and{' '}
                    <span className="font-semibold text-ink">{pair.partB.title}</span> (Pages {pair.partB.startPage}–{pair.partB.endPage}){' '}
                    overlap on <span className="font-mono font-bold text-rose-600 dark:text-rose-400">
                      {pair.overlapStart === pair.overlapEnd ? `Page ${pair.overlapStart}` : `Pages ${pair.overlapStart}–${pair.overlapEnd}`}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Unassigned Pages Alert */}
          {unassignedCount > 0 && (
            <div className="p-3.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
              <div>
                <span className="font-bold block">
                  {unassignedCount} page{unassignedCount === 1 ? '' : 's'} not assigned to any unit
                </span>
                <p className="mt-0.5 text-muted leading-relaxed">
                  {unassignedRanges.join(', ')} will be excluded from the generated files. If you wish to preserve them (e.g. front matter or appendix), cancel and adjust the page ranges.
                </p>
              </div>
            </div>
          )}

          {/* Low Confidence Warnings */}
          {lowConfidenceUnits.length > 0 && (
            <div className="p-3.5 rounded-md bg-rose-500/10 border border-rose-500/30 text-rose-900 dark:text-rose-200 space-y-2">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                <span className="font-bold">
                  {lowConfidenceUnits.length} unit{lowConfidenceUnits.length === 1 ? '' : 's'} have confidence &lt; 60%
                </span>
              </div>
              <ul className="space-y-1.5 pl-6 list-disc text-muted">
                {lowConfidenceUnits.map((u) => (
                  <li key={u.id}>
                    <span className="font-semibold text-ink">{u.title}</span> (Pages {u.startPage}–{u.endPage})
                    {u.confidenceScore !== undefined && (
                      <span className="ml-1 text-rose-600 dark:text-rose-400 font-mono font-bold">
                        [{u.confidenceScore}%]
                      </span>
                    )}
                    {u.confidenceFactors?.explanation && (
                      <p className="text-[11px] text-muted italic mt-0.5">
                        {u.confidenceFactors.explanation}
                      </p>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {/* Extraction Summary Table */}
          <div className="border border-border rounded-md overflow-hidden">
            <div className="px-3 py-2 bg-paper border-b border-border font-semibold text-ink text-[11px] flex justify-between">
              <span>Unit Title</span>
              <span>Pages</span>
            </div>
            <div className="max-h-48 overflow-y-auto divide-y divide-border bg-surface">
              {parts.map((p, idx) => (
                <div key={p.id} className="px-3 py-2 flex items-center justify-between hover:bg-paper/50">
                  <div className="flex items-center space-x-2 truncate pr-2">
                    <span className="font-mono text-muted text-[11px] w-5">{idx + 1}.</span>
                    <span className="truncate font-medium text-ink">{p.title}</span>
                  </div>
                  <span className="font-mono text-muted shrink-0">
                    p. {p.startPage}–{p.endPage} ({p.endPage - p.startPage + 1} pgs)
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-border bg-paper flex items-center justify-end space-x-3">
          <button
            type="button"
            onClick={onClose}
            disabled={isProcessing}
            className="px-4 py-2 rounded-md border border-border bg-surface text-ink hover:bg-paper font-medium text-xs transition-colors cursor-pointer disabled:opacity-40"
          >
            Back to Review
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={isProcessing || parts.length === 0}
            className="inline-flex items-center px-4 py-2 rounded-md bg-brand text-brand-fg font-bold text-xs hover:bg-brand/90 transition-colors shadow-subtle cursor-pointer disabled:opacity-40"
          >
            <Scissors className="w-3.5 h-3.5 mr-1.5" />
            Confirm and Cut ({parts.length} Units)
          </button>
        </div>
      </div>
    </div>
  );
};
