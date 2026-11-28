'use client';

import React, { useState, useRef } from 'react';
import {
  Sparkles,
  ArrowRight,
  RotateCcw,
  AlertCircle,
  CheckCircle2,
  Cpu,
  Loader2,
  Info,
  Check,
  X,
  Edit3,
  HelpCircle,
  Layers,
  AlertTriangle,
} from 'lucide-react';
import { DetectedPart } from '@/types';
import {
  parseInstructionLocally,
  InstructionParseResult,
  InstructionContext,
} from '@/lib/instructionParser';
import {
  generatePlanPreviewDiff,
  PlanPreviewDiff,
  ExtractionProposal,
} from '@/lib/ai/unitCutterPlanner';

interface InstructionBarProps {
  totalPages: number;
  detectedParts: DetectedPart[];
  hasFrontMatter?: boolean;
  frontMatterRange?: { start: number; end: number };
  onApplyResult: (result: InstructionParseResult) => { success: boolean; error?: string } | void;
  onReset: () => void;
  isCustomized?: boolean;
}

export const InstructionBar: React.FC<InstructionBarProps> = ({
  totalPages,
  detectedParts,
  hasFrontMatter,
  frontMatterRange,
  onApplyResult,
  onReset,
  isCustomized = false,
}) => {
  const [instruction, setInstruction] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Standard feedback banner
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'clarification';
    message: string;
    source?: 'local_deterministic' | 'nvidia_nemotron';
    confidence?: number;
  } | null>(null);

  // Dedicated AI extraction plan preview state (Requires explicit user confirmation before applying)
  const [pendingProposal, setPendingProposal] = useState<InstructionParseResult | null>(null);
  const [pendingDiff, setPendingDiff] = useState<PlanPreviewDiff | null>(null);

  // Clarification state for ambiguous queries
  const [clarification, setClarification] = useState<{
    question: string;
    options?: string[];
  } | null>(null);

  const sampleSuggestions = [
    'Extract Units 1 and 3',
    'Extract Chapters 2 through 5',
    'Skip pages 1-8',
    'Split this textbook into 15-page parts',
    'Extract pages 20-80',
  ];

  const handleExecute = async (inputStr?: string) => {
    const text = (inputStr !== undefined ? inputStr : instruction).trim();
    if (!text) {
      setFeedback({
        type: 'clarification',
        message: 'Please enter an instruction (e.g. "Extract Units 1 and 3" or "Skip pages 1-8").',
      });
      return;
    }

    setIsLoading(true);
    setFeedback(null);
    setPendingProposal(null);
    setPendingDiff(null);
    setClarification(null);

    const context: InstructionContext = {
      totalPages,
      detectedParts,
      hasFrontMatter,
      frontMatterRange,
    };

    try {
      // ----------------------------------------------------------------------
      // 1. Fast deterministic local parsing path (Zero network, 0ms)
      // ----------------------------------------------------------------------
      const localResult = parseInstructionLocally(text, context);

      if (localResult && localResult.success && localResult.confidence >= 85) {
        const applyRes = onApplyResult(localResult);
        if (applyRes && !applyRes.success) {
          setFeedback({
            type: 'error',
            message: applyRes.error || 'Could not apply instruction to detected units.',
            source: 'local_deterministic',
          });
        } else {
          setFeedback({
            type: 'success',
            message: localResult.explanation,
            source: 'local_deterministic',
            confidence: localResult.confidence,
          });
        }
        setIsLoading(false);
        return;
      }

      if (localResult && !localResult.success && localResult.error) {
        setFeedback({
          type: 'error',
          message: localResult.error + (localResult.clarificationNeeded ? ` ${localResult.clarificationNeeded}` : ''),
          source: 'local_deterministic',
        });
        setIsLoading(false);
        return;
      }

      // ----------------------------------------------------------------------
      // 2. Server-Side AI Pilot Fallback (Privacy-Preserved: Zero PDF bytes, document text, or unit names sent)
      // ----------------------------------------------------------------------
      const aiResponse = await fetch('/api/ai/instruction-parser', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instruction: text,
          context: {
            totalPages,
            detectedUnitCount: detectedParts.length,
          },
        }),
      });

      if (!aiResponse.ok) {
        const errJson = await aiResponse.json().catch(() => ({}));
        throw new Error(errJson.message || errJson.error || `Server responded with HTTP ${aiResponse.status}`);
      }

      const responseData = await aiResponse.json();

      if (responseData && typeof responseData.success === 'boolean') {
        const proposal: InstructionParseResult = responseData.result;

        // Check if clarification is needed or confidence is low
        if (proposal?.clarificationNeeded || !proposal?.success) {
          const question =
            proposal?.clarificationNeeded ||
            proposal?.error ||
            responseData.message ||
            'Could not interpret this instruction with sufficient confidence.';
          setClarification({
            question,
            options: proposal?.clarificationOptions || [
              'Extract Units 1 and 3',
              'Extract Pages 20 to 80',
              'Split into 15-page parts',
            ],
          });
          setIsLoading(false);
          return;
        }

        // Confident AI Proposal: Calculate preview diff and display for user confirmation (Do NOT apply automatically)
        const proposalAsPlanner: ExtractionProposal = {
          success: proposal.success,
          confidence: proposal.confidence,
          source: 'ai_pilot_proposal',
          isAiAssisted: true,
          operation:
            proposal.mode === 'chunks'
              ? 'chunk_document'
              : proposal.mode === 'units'
                ? 'extract_units'
                : proposal.mode === 'remove_pages'
                  ? 'remove_pages'
                  : proposal.mode === 'ranges'
                    ? 'extract_ranges'
                    : 'compound_plan',
          targets: proposal.targets,
          groups: proposal.groups,
          skipFrontMatter: proposal.skipFrontMatter,
          frontMatterRange: proposal.frontMatterRange,
          chunkSize: proposal.chunkSize,
          explanation: proposal.explanation,
          warnings: proposal.warnings || [],
        };

        const diff = generatePlanPreviewDiff(detectedParts, proposalAsPlanner, totalPages);
        setPendingProposal(proposal);
        setPendingDiff(diff);
      } else {
        throw new Error('Unrecognized response format from server.');
      }
    } catch (err: any) {
      console.warn('Instruction parsing fallback notice:', err);
      // Fail closed gracefully to helpful clarification
      setFeedback({
        type: 'clarification',
        message:
          'Could not parse this instruction. Please use standard format like "Extract Units 1 and 3", "Chapters 2 to 5", or "Pages 20-80".',
      });
    } finally {
      setIsLoading(false);
    }
  };

  // User explicitly confirms AI proposal -> apply to parts table
  const handleConfirmAiPlan = () => {
    if (!pendingProposal) return;
    const applyRes = onApplyResult(pendingProposal);
    if (applyRes && !applyRes.success) {
      setFeedback({
        type: 'error',
        message: applyRes.error || 'Could not apply AI proposal to detected units.',
        source: 'nvidia_nemotron',
      });
    } else {
      setFeedback({
        type: 'success',
        message: pendingProposal.explanation,
        source: 'nvidia_nemotron',
        confidence: pendingProposal.confidence,
      });
    }
    setPendingProposal(null);
    setPendingDiff(null);
  };

  // User cancels AI proposal -> discard without modifying table
  const handleCancelAiPlan = () => {
    setPendingProposal(null);
    setPendingDiff(null);
  };

  // User selects edit instruction
  const handleEditInstruction = () => {
    inputRef.current?.focus();
  };

  const handleSuggestionClick = (sug: string) => {
    setInstruction(sug);
    handleExecute(sug);
  };

  const handleClear = () => {
    setInstruction('');
    setFeedback(null);
    setPendingProposal(null);
    setPendingDiff(null);
    setClarification(null);
    onReset();
  };

  return (
    <div className="p-4 rounded-md bg-paper border border-border space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center space-x-2">
          <div className="w-6 h-6 rounded-md bg-brand/10 border border-brand/20 flex items-center justify-center text-brand">
            <Sparkles className="w-3.5 h-3.5" />
          </div>
          <div>
            <h4 className="text-xs font-bold text-ink">Natural-Language Extraction Assistant</h4>
            <p className="text-[11px] text-muted">
              Filter units, specify ranges, skip front matter, or chunk into equal parts
            </p>
          </div>
        </div>

        {isCustomized && (
          <button
            type="button"
            onClick={handleClear}
            className="inline-flex items-center px-2 py-1 rounded-md text-[11px] font-medium text-muted hover:text-ink hover:bg-surface border border-border transition-colors cursor-pointer"
            title="Reset parts table to initial auto-detected units"
          >
            <RotateCcw className="w-3 h-3 mr-1" />
            Reset to Detected Units
          </button>
        )}
      </div>

      {/* Input Bar Form */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleExecute();
        }}
        className="flex flex-col sm:flex-row gap-2"
      >
        <div className="relative flex-1">
          <input
            ref={inputRef}
            type="text"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            disabled={isLoading}
            placeholder='e.g. "Extract Units 1 and 3", "Chapters 2 through 5", "Skip pages 1-8", "Split into 15-page parts"'
            className="w-full px-3 py-2 pr-8 text-xs rounded-md border border-border bg-surface text-ink placeholder:text-muted focus:outline-hidden focus:border-brand transition-colors"
          />
          {instruction && !isLoading && (
            <button
              type="button"
              onClick={() => setInstruction('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink text-xs cursor-pointer"
            >
              ×
            </button>
          )}
        </div>

        <button
          type="submit"
          disabled={isLoading || !instruction.trim()}
          className="inline-flex items-center justify-center px-4 py-2 rounded-md bg-brand text-brand-fg font-semibold text-xs hover:bg-brand/90 transition-colors shadow-subtle cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0"
        >
          {isLoading ? (
            <>
              <Loader2 className="w-3.5 h-3.5 mr-1.5 animate-spin" />
              Interpreting...
            </>
          ) : (
            <>
              Apply Instruction
              <ArrowRight className="w-3.5 h-3.5 ml-1.5" />
            </>
          )}
        </button>
      </form>

      {/* Suggestion Chips */}
      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
        <span className="text-muted font-medium mr-1">Quick examples:</span>
        {sampleSuggestions.map((sug) => (
          <button
            key={sug}
            type="button"
            onClick={() => handleSuggestionClick(sug)}
            disabled={isLoading}
            className="px-2 py-0.5 rounded-md bg-surface hover:bg-paper border border-border text-muted hover:text-ink transition-colors cursor-pointer"
          >
            {sug}
          </button>
        ))}
      </div>

      {/* AI Extraction Proposal Preview Card (Phase 5 Requirement: User must confirm before applying) */}
      {pendingProposal && pendingDiff && (
        <div className="p-3.5 rounded-md bg-brand/5 border border-brand/30 space-y-3 animate-in fade-in duration-150">
          <div className="flex items-center justify-between gap-2 border-b border-brand/20 pb-2">
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center px-2 py-0.5 rounded-md text-[10px] font-bold bg-brand text-brand-fg">
                <Sparkles className="w-3 h-3 mr-1" />
                AI-Assisted Proposal (Pilot Preview)
              </span>
              <span className="text-[11px] font-mono text-muted">
                Confidence: {pendingProposal.confidence}%
              </span>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleEditInstruction}
                className="inline-flex items-center px-2 py-1 rounded-md text-[11px] font-medium text-muted hover:text-ink hover:bg-surface border border-border transition-colors cursor-pointer"
                title="Edit instruction string"
              >
                <Edit3 className="w-3 h-3 mr-1" />
                Edit
              </button>
              <button
                type="button"
                onClick={handleCancelAiPlan}
                className="inline-flex items-center px-2 py-1 rounded-md text-[11px] font-medium text-muted hover:text-rose-600 hover:bg-surface border border-border transition-colors cursor-pointer"
                title="Discard this AI proposal"
              >
                <X className="w-3 h-3 mr-1" />
                Discard
              </button>
            </div>
          </div>

          <div>
            <h5 className="text-xs font-semibold text-ink">{pendingProposal.explanation}</h5>
          </div>

          {/* Key Metrics Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-[11px]">
            <div className="p-2 rounded-md bg-surface border border-border">
              <span className="text-muted block text-[10px]">Files to Create</span>
              <span className="font-bold text-ink">{pendingDiff.totalOutputFiles} files</span>
            </div>
            <div className="p-2 rounded-md bg-surface border border-border">
              <span className="text-muted block text-[10px]">Pages Covered</span>
              <span className="font-bold text-brand">
                {pendingDiff.coveredPagesCount} / {totalPages}
              </span>
            </div>
            <div className="p-2 rounded-md bg-surface border border-border">
              <span className="text-muted block text-[10px]">Excluded Pages</span>
              <span className={`font-bold ${pendingDiff.excludedPagesCount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-muted'}`}>
                {pendingDiff.excludedPagesCount} pages
              </span>
            </div>
            <div className="p-2 rounded-md bg-surface border border-border">
              <span className="text-muted block text-[10px]">Extraction Mode</span>
              <span className="font-bold text-ink uppercase text-[10px]">{pendingProposal.mode}</span>
            </div>
          </div>

          {/* Warnings (if any) */}
          {pendingDiff.warnings.length > 0 && (
            <div className="p-2 rounded-md bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-900 dark:text-amber-200 space-y-1">
              <div className="flex items-center gap-1.5 font-semibold">
                <AlertTriangle className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                Plan Considerations:
              </div>
              <ul className="pl-5 list-disc space-y-0.5 text-[10px]">
                {pendingDiff.warnings.map((w, idx) => (
                  <li key={idx}>{w}</li>
                ))}
              </ul>
            </div>
          )}

          {/* Explicit User Confirmation Action Bar */}
          <div className="flex flex-col sm:flex-row items-center justify-between gap-2 pt-1 border-t border-brand/20">
            <span className="text-[11px] text-muted">
              Confirm to apply this cutting plan to your document parts table.
            </span>
            <div className="flex items-center gap-2 w-full sm:w-auto">
              <button
                type="button"
                onClick={handleCancelAiPlan}
                className="flex-1 sm:flex-none px-3 py-1.5 rounded-md text-xs font-medium text-muted hover:text-ink hover:bg-surface border border-border transition-colors cursor-pointer"
              >
                Discard
              </button>
              <button
                type="button"
                onClick={handleConfirmAiPlan}
                className="flex-1 sm:flex-none inline-flex items-center justify-center px-4 py-1.5 rounded-md bg-brand text-brand-fg font-semibold text-xs hover:bg-brand/90 transition-colors shadow-subtle cursor-pointer"
              >
                <Check className="w-3.5 h-3.5 mr-1.5" />
                Confirm & Apply Plan
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Clarification Alert (Safe Ambiguity Handling) */}
      {clarification && (
        <div className="p-3 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs space-y-2">
          <div className="flex items-start gap-2">
            <HelpCircle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            <div>
              <span className="font-semibold text-amber-900 dark:text-amber-200">Clarification Needed:</span>
              <p className="text-muted mt-0.5">{clarification.question}</p>
            </div>
          </div>

          {clarification.options && clarification.options.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 pt-1 pl-6">
              <span className="text-muted text-[10px]">Suggested clarifications:</span>
              {clarification.options.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  onClick={() => handleSuggestionClick(opt)}
                  className="px-2 py-0.5 rounded-md bg-surface hover:bg-paper border border-border text-[11px] text-ink transition-colors cursor-pointer"
                >
                  {opt}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Standard Feedback Banner */}
      {feedback && (
        <div
          className={`p-2.5 rounded-md border text-xs flex items-start justify-between gap-2 transition-all ${
            feedback.type === 'success'
              ? 'bg-brand/10 border-brand/30 text-ink'
              : feedback.type === 'error'
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-200'
              : 'bg-amber-500/10 border-amber-500/30 text-amber-800 dark:text-amber-200'
          }`}
        >
          <div className="flex items-start gap-2">
            {feedback.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-brand shrink-0 mt-0.5" />
            ) : feedback.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            ) : (
              <Info className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
            )}
            <div>
              <span className="font-semibold">{feedback.message}</span>
              {feedback.source && (
                <span className="ml-2 inline-flex items-center font-mono text-[10px] text-muted">
                  <Cpu className="w-3 h-3 mr-1" />
                  {feedback.source === 'local_deterministic' ? 'Fast Local Engine' : 'AI Proposal Applied'}
                  {feedback.confidence !== undefined ? ` (${feedback.confidence}% match)` : ''}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="text-muted hover:text-ink text-xs cursor-pointer ml-2"
          >
            ×
          </button>
        </div>
      )}
    </div>
  );
};
