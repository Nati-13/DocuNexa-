'use client';

import React, { useState } from 'react';
import { Sparkles, Loader2, CheckCircle2, AlertCircle, ArrowRight } from 'lucide-react';
import {
  Phase7ToolId,
  MergeFileMetadata,
  OrganizePageConfig,
  PageNumberConfig,
  WatermarkConfig,
  CropConfig,
  CompressConfig,
  JpgToPdfProposal,
  PdfToImagesProposal,
  PdfToWordProposal,
  PdfToExcelProposal,
  PdfToPowerPointProposal,
  ScanToPdfProposal,
  ToolPlannerProposal,
  parseToolInstructionLocally,
} from '@/lib/ai/toolPlanner';

interface ToolInstructionBarProps {
  toolId: Phase7ToolId;
  totalPages?: number;
  imageCount?: number;
  files?: MergeFileMetadata[];
  onApplySplitRanges?: (rangesString: string, mode: 'ranges') => void;
  onApplySplitEveryN?: (everyN: number, mode: 'every-n') => void;
  onApplySelectedPages?: (pageNumbers: number[]) => void;
  onApplyFileOrder?: (order: number[]) => void;
  onApplyScanOrder?: (order: number[]) => void;
  onApplyOrganizeConfigs?: (configs: OrganizePageConfig[]) => void;
  onApplyRotations?: (rotations: Record<number, number>) => void;
  onApplyPageNumberConfig?: (config: PageNumberConfig) => void;
  onApplyWatermarkConfig?: (config: WatermarkConfig) => void;
  onApplyCropConfig?: (config: CropConfig) => void;
  onApplyCompressConfig?: (config: CompressConfig) => void;
  onApplyPdfToImagesConfig?: (config: PdfToImagesProposal) => void;
  onApplyPdfToWordConfig?: (config: PdfToWordProposal) => void;
  onApplyPdfToExcelConfig?: (config: PdfToExcelProposal) => void;
  onApplyPdfToPowerPointConfig?: (config: PdfToPowerPointProposal) => void;
}

export function ToolInstructionBar({
  toolId,
  totalPages = 0,
  imageCount,
  files,
  onApplySplitRanges,
  onApplySplitEveryN,
  onApplySelectedPages,
  onApplyFileOrder,
  onApplyScanOrder,
  onApplyOrganizeConfigs,
  onApplyRotations,
  onApplyPageNumberConfig,
  onApplyWatermarkConfig,
  onApplyCropConfig,
  onApplyCompressConfig,
  onApplyPdfToImagesConfig,
  onApplyPdfToWordConfig,
  onApplyPdfToExcelConfig,
  onApplyPdfToPowerPointConfig,
}: ToolInstructionBarProps) {
  const [instruction, setInstruction] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'warning' | 'error' | null;
    message: string;
    source?: 'local_deterministic' | 'ai_gateway';
  }>({ type: null, message: '' });

  const placeholderText =
    toolId === 'split-pdf'
      ? "e.g. 'split into 3 equal parts', 'every 5 pages', 'first 4 and rest', 'odd pages'"
      : toolId === 'extract-pages'
      ? "e.g. 'odd pages', 'even pages', 'first 5 pages', 'pages 2, 4, 6, 8'"
      : toolId === 'remove-pages'
      ? "e.g. 'remove odd pages', 'delete page 3', 'remove first page', 'pages 4 through 7'"
      : toolId === 'rotate-pdf'
      ? "e.g. 'rotate all 90° clockwise', 'rotate upside down (180°)', 'rotate page 2 by 90°', 'rotate odd pages 90°'"
      : toolId === 'merge-pdf'
      ? "e.g. 'put file 2 first', 'smallest file last', 'reverse order', 'file 3, 1, 2'"
      : toolId === 'add-page-numbers'
      ? "e.g. 'add page numbers bottom right', 'roman numerals at top', 'start at page 5', 'page 1 of 10'"
      : toolId === 'add-watermark'
      ? "e.g. 'confidential at 45 degrees', 'draft horizontal 20% opacity', 'sample on first page'"
      : toolId === 'crop-pdf'
      ? "e.g. 'trim 5% margins', 'trim header on all pages', 'trim footer', '10% margins on current page'"
      : toolId === 'compress-pdf'
      ? "e.g. 'high compaction', 'balanced standard', 'gentle compression', 'compress for email'"
      : toolId === 'jpg-to-pdf'
      ? "e.g. 'put image 3 first', 'reverse order', 'arrange as 3, 1, 2', 'move first to end'"
      : toolId === 'pdf-to-jpg'
      ? "e.g. 'convert page 1 only', 'pages 2 to 5', 'high resolution', 'convert all to png'"
      : toolId === 'pdf-to-word'
      ? "e.g. 'convert all pages', 'first 3 pages only', 'pages 2 to 5', 'odd pages only'"
      : toolId === 'pdf-to-excel'
      ? "e.g. 'convert all pages', 'page 2 only', 'first 5 pages', 'pages 1 to 4'"
      : toolId === 'pdf-to-powerpoint'
      ? "e.g. 'convert all slides', 'first 3 slides only', 'slides 2 to 5', 'odd slides only'"
      : toolId === 'scan-to-pdf'
      ? "e.g. 'reverse scan order', 'put last scan first', 'arrange scans as 3, 1, 2'"
      : "e.g. 'reverse all pages', 'rotate page 2 by 90°', 'delete page 3', 'put page 5 first'";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanInstruction = instruction.trim();
    if (!cleanInstruction) return;

    if (toolId === 'merge-pdf') {
      if (!files || files.length < 2) {
        setFeedback({
          type: 'error',
          message: 'Please add at least 2 PDF documents before arranging merge order.',
        });
        return;
      }
    } else if (toolId === 'jpg-to-pdf' || toolId === 'scan-to-pdf') {
      const count = imageCount ?? files?.length ?? 0;
      if (count < 2) {
        setFeedback({
          type: 'error',
          message: `Please add at least 2 ${toolId === 'scan-to-pdf' ? 'scanned documents/photos' : 'image files'} before arranging sequence.`,
        });
        return;
      }
    } else {
      if (totalPages < 1) {
        setFeedback({
          type: 'error',
          message: 'Please load a valid PDF document with at least one page first.',
        });
        return;
      }
    }

    setIsLoading(true);
    setFeedback({ type: null, message: '' });

    const effectivePages = (toolId === 'jpg-to-pdf' || toolId === 'scan-to-pdf') ? (imageCount ?? files?.length ?? 0) : totalPages;

    try {
      // 1. Fast deterministic client-side evaluation first
      const localResult = parseToolInstructionLocally(toolId, cleanInstruction, effectivePages, files);

      if (localResult.success && localResult.confidence >= 95) {
        applyProposal(localResult);
        setFeedback({
          type: 'success',
          message: localResult.explanation,
          source: 'local_deterministic',
        });
        setIsLoading(false);
        return;
      }

      // 2. Call server-side API Gateway endpoint for complex queries
      const res = await fetch('/api/ai/tool-planner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          toolId,
          instruction: cleanInstruction,
          totalPages: toolId !== 'merge-pdf' && toolId !== 'jpg-to-pdf' ? totalPages : undefined,
          imageCount: toolId === 'jpg-to-pdf' ? (imageCount ?? files?.length ?? 0) : undefined,
          files: toolId === 'merge-pdf' ? files : undefined,
        }),
      });

      const data = await res.json();

      if (res.ok && data.success && data.proposal) {
        applyProposal(data.proposal);
        setFeedback({
          type: 'success',
          message: data.proposal.explanation || 'Applied intelligent operation plan.',
          source: data.source || 'ai_gateway',
        });
      } else {
        // Fallback: If AI is disabled or fails, use local deterministic interpretation if available
        if (localResult.success) {
          applyProposal(localResult);
          setFeedback({
            type: 'warning',
            message: `${localResult.explanation} (Applied using local offline rules)`,
            source: 'local_deterministic',
          });
        } else {
          setFeedback({
            type: 'error',
            message:
              data.message ||
              localResult.error ||
              'Could not interpret instruction. Please rephrase or use manual controls.',
          });
        }
      }
    } catch {
      // Offline fallback
      const localFallback = parseToolInstructionLocally(toolId, cleanInstruction, effectivePages, files);
      if (localFallback.success) {
        applyProposal(localFallback);
        setFeedback({
          type: 'warning',
          message: `${localFallback.explanation} (Applied via local offline parser)`,
          source: 'local_deterministic',
        });
      } else {
        setFeedback({
          type: 'error',
          message: 'Network offline. Please use manual controls.',
        });
      }
    } finally {
      setIsLoading(false);
    }
  };

  const applyProposal = (proposal: ToolPlannerProposal) => {
    if (toolId === 'split-pdf') {
      if (proposal.splitMode === 'every-n' && proposal.everyN) {
        onApplySplitEveryN?.(proposal.everyN, 'every-n');
      } else if (proposal.ranges && proposal.ranges.length > 0) {
        const rangeStr = proposal.ranges.map((r) => `${r.start}-${r.end}`).join(', ');
        onApplySplitRanges?.(rangeStr, 'ranges');
      }
    } else if (toolId === 'extract-pages') {
      if (proposal.pageNumbers && proposal.pageNumbers.length > 0) {
        onApplySelectedPages?.(proposal.pageNumbers);
      }
    } else if (toolId === 'remove-pages') {
      if (proposal.pageNumbers && proposal.pageNumbers.length > 0) {
        onApplySelectedPages?.(proposal.pageNumbers);
      }
    } else if (toolId === 'rotate-pdf') {
      if (proposal.rotations && Object.keys(proposal.rotations).length > 0) {
        onApplyRotations?.(proposal.rotations);
      } else if (proposal.rotationAngle && totalPages > 0) {
        const fullRots: Record<number, number> = {};
        for (let p = 1; p <= totalPages; p++) {
          fullRots[p] = proposal.rotationAngle;
        }
        onApplyRotations?.(fullRots);
      }
    } else if (toolId === 'merge-pdf') {
      if (proposal.fileOrder && proposal.fileOrder.length > 0) {
        onApplyFileOrder?.(proposal.fileOrder);
      }
    } else if (toolId === 'organize-pdf') {
      if (proposal.pageConfigs && proposal.pageConfigs.length > 0) {
        onApplyOrganizeConfigs?.(proposal.pageConfigs);
      }
    } else if (toolId === 'add-page-numbers') {
      if (proposal.pageNumberConfig) {
        onApplyPageNumberConfig?.(proposal.pageNumberConfig);
      }
    } else if (toolId === 'add-watermark') {
      if (proposal.watermarkConfig) {
        onApplyWatermarkConfig?.(proposal.watermarkConfig);
      }
    } else if (toolId === 'crop-pdf') {
      if (proposal.cropConfig) {
        onApplyCropConfig?.(proposal.cropConfig);
      }
    } else if (toolId === 'compress-pdf') {
      if (proposal.compressConfig) {
        onApplyCompressConfig?.(proposal.compressConfig);
      }
    } else if (toolId === 'jpg-to-pdf') {
      const order = proposal.jpgToPdfConfig?.fileOrder || proposal.fileOrder;
      if (order && order.length > 0) {
        onApplyFileOrder?.(order);
      }
    } else if (toolId === 'pdf-to-jpg') {
      if (proposal.pdfToImagesConfig) {
        onApplyPdfToImagesConfig?.(proposal.pdfToImagesConfig);
      }
    } else if (toolId === 'pdf-to-word') {
      if (proposal.pdfToWordConfig) {
        onApplyPdfToWordConfig?.(proposal.pdfToWordConfig);
      } else if (proposal.pageNumbers && proposal.pageNumbers.length > 0) {
        onApplyPdfToWordConfig?.({
          pageScope: 'custom',
          selectedPages: proposal.pageNumbers,
        });
      }
    } else if (toolId === 'pdf-to-excel') {
      if (proposal.pdfToExcelConfig) {
        onApplyPdfToExcelConfig?.(proposal.pdfToExcelConfig);
      } else if (proposal.pageNumbers && proposal.pageNumbers.length > 0) {
        onApplyPdfToExcelConfig?.({
          pageScope: 'custom',
          selectedPages: proposal.pageNumbers,
        });
      }
    } else if (toolId === 'pdf-to-powerpoint') {
      if (proposal.pdfToPowerPointConfig) {
        onApplyPdfToPowerPointConfig?.(proposal.pdfToPowerPointConfig);
      } else if (proposal.pageNumbers && proposal.pageNumbers.length > 0) {
        onApplyPdfToPowerPointConfig?.({
          pageScope: 'custom',
          selectedPages: proposal.pageNumbers,
        });
      }
    } else if (toolId === 'scan-to-pdf') {
      const order = proposal.scanToPdfConfig?.fileOrder || proposal.fileOrder;
      if (order && order.length > 0) {
        if (onApplyScanOrder) {
          onApplyScanOrder(order);
        } else {
          onApplyFileOrder?.(order);
        }
      }
    }
  };

  const effectiveCount = imageCount ?? files?.length ?? 0;
  const isInputDisabled =
    isLoading ||
    (toolId === 'merge-pdf'
      ? !files || files.length < 2
      : (toolId === 'jpg-to-pdf' || toolId === 'scan-to-pdf')
      ? effectiveCount < 2
      : totalPages < 1);

  return (
    <div className="p-4 rounded-md bg-brand-50/50 dark:bg-brand-950/20 border border-brand-200/70 dark:border-brand-800/40 space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-bold text-brand-700 dark:text-brand-300">
          <Sparkles className="w-3.5 h-3.5 text-brand" />
          <span>Natural-Language Assistant</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-brand-100 dark:bg-brand-900/40 text-brand-800 dark:text-brand-200 font-semibold">
            No Document Upload
          </span>
        </div>
        <span className="text-[11px] text-muted">
          {toolId === 'merge-pdf'
            ? `Files: ${files?.length || 0} document${(files?.length || 0) === 1 ? '' : 's'}`
            : (toolId === 'jpg-to-pdf' || toolId === 'scan-to-pdf')
            ? `${toolId === 'scan-to-pdf' ? 'Scans' : 'Images'}: ${effectiveCount} file${effectiveCount === 1 ? '' : 's'}`
            : `Doc: ${totalPages} page${totalPages === 1 ? '' : 's'}`}
        </span>
      </div>

      <form onSubmit={handleSubmit} className="flex gap-2">
        <input
          type="text"
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          placeholder={placeholderText}
          disabled={isInputDisabled}
          aria-describedby="instruction-privacy-notice"
          className="flex-1 px-3 py-2 rounded-md border border-border bg-surface text-xs font-medium text-ink placeholder:text-muted/70 focus:outline-none focus:ring-2 focus:ring-brand disabled:opacity-60"
        />
        <button
          type="submit"
          disabled={isInputDisabled || !instruction.trim()}
          className="px-3.5 py-2 rounded-md bg-brand text-white text-xs font-bold hover:bg-brand-600 transition-colors disabled:opacity-50 flex items-center gap-1.5"
        >
          {isLoading ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <>
              <span>Apply</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </>
          )}
        </button>
      </form>

      {/* Accessible, visible privacy warning distinguishing structural metadata from user instructions */}
      <p id="instruction-privacy-notice" className="text-[11px] text-muted dark:text-muted/80 leading-normal">
        <span className="font-semibold text-ink dark:text-white">Privacy Notice:</span> PDF files, images, and document text are never uploaded or extracted. When remote AI assistance is enabled, structural metadata (page counts or anonymous file indices) and your user-entered instruction may be sent to a remote AI provider. Do not paste confidential document text, passwords, personal IDs, or sensitive information into the instruction field.
      </p>

      {feedback.type && (
        <div
          className={`flex items-start gap-2 p-2 rounded text-xs ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800/40'
              : feedback.type === 'warning'
              ? 'bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-200 border border-amber-200 dark:border-amber-800/40'
              : 'bg-rose-50 dark:bg-rose-950/30 text-rose-800 dark:text-rose-200 border border-rose-200 dark:border-rose-800/40'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-3.5 h-3.5 mt-0.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" />
          )}
          <div className="flex-1 leading-snug">
            <span>{feedback.message}</span>
            {feedback.source && (
              <span className="block text-[10px] opacity-75 mt-0.5">
                Processed via: {feedback.source === 'local_deterministic' ? 'Local Deterministic Rules' : 'AI Assistant Proposal'}
              </span>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
