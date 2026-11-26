/**
 * DocuNexa 2.0 — Structured Extraction Planner for PDF Unit Cutter (Phase 5)
 *
 * Implements a strict, bounded extraction planning layer:
 * 1. Fast deterministic local regex parser as the first processing layer.
 * 2. Controlled offline mock planner for local development and testing (zero external network calls).
 * 3. Validation of untrusted proposals against document boundaries (safe integers, bounds checking).
 * 4. Rich extraction plan preview generation (diff calculation, coverage, unassigned ranges, overlaps).
 * 5. Safe ambiguity handling with clear clarification questions (no speculative cuts).
 * 6. Strict document privacy: NEVER receives or transmits PDF bytes, extracted text, or page images.
 */

import { DetectedPart } from '@/types';
import {
  InstructionTarget,
  InstructionContext,
  InstructionParseResult,
  InstructionParseMode,
  parseInstructionLocally,
  validateModelParseResult,
  applyInstructionToParts,
  matchesUnitHeading,
} from '@/lib/instructionParser';
import { sanitizeFilename } from '@/lib/validator';
import { isUnitCutterAiPilotEnabled } from '@/lib/security/killSwitches';

export type PlannerOperation =
  | 'extract_units'
  | 'extract_ranges'
  | 'chunk_document'
  | 'remove_pages'
  | 'compound_plan';

export interface ExtractionGroup {
  id: string;
  name: string;
  pageRanges?: Array<{ start: number; end: number }>;
  unitNumbers?: number[];
  outputFilename?: string;
}

export interface ExcludedSection {
  label: string;
  startPage: number;
  endPage: number;
}

export interface PlanPreviewDiff {
  summary: string;
  totalOutputFiles: number;
  coveredPagesCount: number;
  excludedPagesCount: number;
  unassignedRanges: string[];
  overlappingRanges: string[];
  warnings: string[];
  parts: DetectedPart[];
}

export interface ExtractionProposal {
  success: boolean;
  confidence: number; // 0 - 100
  source: 'local_deterministic' | 'ai_pilot_proposal';
  isAiAssisted: boolean;
  operation: PlannerOperation;
  targets: InstructionTarget[];
  groups?: ExtractionGroup[];
  skipFrontMatter?: boolean;
  frontMatterRange?: { start: number; end: number };
  chunkSize?: number;
  explanation: string;
  warnings: string[];
  error?: string;
  clarificationNeeded?: string;
  clarificationOptions?: string[];
  diff?: PlanPreviewDiff;
}

export interface PlannerContext {
  totalPages: number;
  detectedParts?: DetectedPart[];
  detectedUnitCount?: number;
  hasFrontMatter?: boolean;
  frontMatterRange?: { start: number; end: number };
  originalFileName?: string;
}

/**
 * Validates a structured extraction proposal against document boundaries.
 * Enforces safe integers, positive unit numbers, bounds constraints, and non-overlapping ranges.
 */
export function validateExtractionProposal(
  proposal: Partial<ExtractionProposal>,
  context: PlannerContext
): { valid: boolean; error?: string; proposal?: ExtractionProposal } {
  if (!proposal || typeof proposal !== 'object') {
    return { valid: false, error: 'Extraction proposal must be a valid non-null object.' };
  }

  const { totalPages, detectedParts = [] } = context;
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    return { valid: false, error: 'Context totalPages must be a positive integer.' };
  }

  // Handle explicit failure proposals
  if (proposal.success === false) {
    return {
      valid: true,
      proposal: {
        success: false,
        confidence: typeof proposal.confidence === 'number' ? Math.max(0, Math.min(100, Math.round(proposal.confidence))) : 0,
        source: proposal.source || 'ai_pilot_proposal',
        isAiAssisted: proposal.isAiAssisted ?? true,
        operation: proposal.operation || 'compound_plan',
        targets: [],
        warnings: proposal.warnings || [],
        explanation: proposal.explanation || 'Extraction proposal was not successful.',
        error: proposal.error || 'The instruction could not be interpreted.',
        clarificationNeeded: proposal.clarificationNeeded,
        clarificationOptions: proposal.clarificationOptions,
      },
    };
  }

  // Operation validation
  const validOps: PlannerOperation[] = [
    'extract_units',
    'extract_ranges',
    'chunk_document',
    'remove_pages',
    'compound_plan',
  ];
  if (!proposal.operation || !validOps.includes(proposal.operation)) {
    return { valid: false, error: `Invalid extraction operation "${proposal.operation}". Expected one of: ${validOps.join(', ')}.` };
  }

  // Confidence check
  const confidence =
    typeof proposal.confidence === 'number' && Number.isFinite(proposal.confidence)
      ? Math.max(0, Math.min(100, Math.round(proposal.confidence)))
      : 0;

  // Ambiguity / Low-confidence safety rule: If confidence < 75, force clarificationNeeded
  if (confidence < 75 && !proposal.clarificationNeeded) {
    return {
      valid: true,
      proposal: {
        success: false,
        confidence,
        source: proposal.source || 'ai_pilot_proposal',
        isAiAssisted: true,
        operation: proposal.operation,
        targets: [],
        warnings: ['Proposal has low interpretation confidence and requires user clarification.'],
        explanation: 'Instruction is ambiguous or underspecified.',
        clarificationNeeded:
          proposal.explanation ||
          'Could not determine exact extraction targets with sufficient confidence. Please specify unit numbers (e.g. "Units 1 and 3") or page ranges (e.g. "Pages 10-25").',
        clarificationOptions: proposal.clarificationOptions || [
          'Extract specific chapters (e.g. "Chapters 1 to 3")',
          'Extract specific page ranges (e.g. "Pages 10 to 45")',
          'Split document into equal chunks (e.g. "Every 20 pages")',
        ],
      },
    };
  }

  // Targets validation
  if (!Array.isArray(proposal.targets) || proposal.targets.length === 0) {
    if (proposal.operation !== 'chunk_document' || !proposal.chunkSize) {
      return { valid: false, error: 'Extraction proposal must specify at least one target or a valid chunkSize.' };
    }
  }

  const targets = proposal.targets || [];
  const validatedTargets: InstructionTarget[] = [];
  const maxUnits =
    context.detectedUnitCount && Number.isInteger(context.detectedUnitCount) && context.detectedUnitCount > 0
      ? context.detectedUnitCount
      : detectedParts.length > 0
        ? detectedParts.length
        : null;

  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (!t || typeof t !== 'object') {
      return { valid: false, error: `Target at index ${i} is not a valid object.` };
    }

    // Range targets validation
    if (t.type === 'range' || (t.start !== undefined && t.end !== undefined)) {
      if (t.start === undefined || t.end === undefined) {
        return { valid: false, error: `Range target at index ${i} missing start or end page.` };
      }
      if (!Number.isInteger(t.start) || !Number.isInteger(t.end)) {
        return { valid: false, error: `Range target at index ${i} page numbers must be safe integers.` };
      }
      if (t.start < 1) {
        return { valid: false, error: `Range target at index ${i} start page (${t.start}) must be >= 1.` };
      }
      if (t.start > t.end) {
        return { valid: false, error: `Range target at index ${i} has inverted page range (${t.start} > ${t.end}).` };
      }
      if (t.end > totalPages) {
        return {
          valid: false,
          error: `Range target at index ${i} end page (${t.end}) exceeds document total pages (${totalPages}).`,
        };
      }
      validatedTargets.push({
        type: 'range',
        start: t.start,
        end: t.end,
        label: t.label || `Pages ${t.start}–${t.end}`,
      });
    }

    // Unit targets validation
    else if (t.type === 'unit' || t.type === 'chapter' || t.unitNumber !== undefined) {
      if (t.unitNumber === undefined || !Number.isInteger(t.unitNumber) || t.unitNumber < 1) {
        return { valid: false, error: `Unit target at index ${i} has invalid unit number.` };
      }
      if (maxUnits !== null && t.unitNumber > maxUnits) {
        return {
          valid: false,
          error: `Unit target at index ${i} (Unit ${t.unitNumber}) exceeds detected unit count in document (${maxUnits}).`,
        };
      }
      validatedTargets.push({
        type: t.type === 'chapter' ? 'chapter' : 'unit',
        unitNumber: t.unitNumber,
        label: t.label || `Unit ${t.unitNumber}`,
      });
    }

    // Chunk targets validation
    else if (t.type === 'chunk' || t.chunkSize !== undefined) {
      const size = t.chunkSize || proposal.chunkSize;
      if (!size || !Number.isInteger(size) || size < 1) {
        return { valid: false, error: `Chunk target at index ${i} has invalid chunkSize.` };
      }
      if (size > totalPages) {
        return { valid: false, error: `Chunk target at index ${i} size (${size}) exceeds total pages (${totalPages}).` };
      }
      validatedTargets.push({
        type: 'chunk',
        chunkSize: size,
        label: t.label || `Every ${size} pages`,
      });
    } else {
      return { valid: false, error: `Target at index ${i} has unrecognized or missing target type.` };
    }
  }

  // Check for duplicate / overlapping page range targets within single-stream extraction
  const rangeTargets = validatedTargets.filter((t) => t.type === 'range' && t.start !== undefined && t.end !== undefined);
  for (let i = 0; i < rangeTargets.length; i++) {
    for (let j = i + 1; j < rangeTargets.length; j++) {
      const a = rangeTargets[i];
      const b = rangeTargets[j];
      if (a.start! <= b.end! && b.start! <= a.end!) {
        return {
          valid: false,
          error: `Proposed range targets overlap: (${a.start}–${a.end}) and (${b.start}–${b.end}).`,
        };
      }
    }
  }

  // Chunk size validation if present
  let topChunkSize: number | undefined = undefined;
  if (proposal.chunkSize !== undefined && proposal.chunkSize !== null) {
    if (!Number.isInteger(proposal.chunkSize) || proposal.chunkSize < 1) {
      return { valid: false, error: 'Top-level chunkSize must be a positive integer.' };
    }
    if (proposal.chunkSize > totalPages) {
      return { valid: false, error: `Top-level chunkSize (${proposal.chunkSize}) exceeds total pages (${totalPages}).` };
    }
    topChunkSize = proposal.chunkSize;
  }

  const validated: ExtractionProposal = {
    success: true,
    confidence,
    source: proposal.source || 'ai_pilot_proposal',
    isAiAssisted: proposal.isAiAssisted ?? (proposal.source === 'ai_pilot_proposal'),
    operation: proposal.operation,
    targets: validatedTargets,
    groups: proposal.groups,
    skipFrontMatter: Boolean(proposal.skipFrontMatter),
    frontMatterRange: proposal.frontMatterRange,
    chunkSize: topChunkSize,
    explanation:
      typeof proposal.explanation === 'string' && proposal.explanation.trim()
        ? proposal.explanation.trim().slice(0, 500)
        : 'Extraction proposal generated.',
    warnings: Array.isArray(proposal.warnings) ? proposal.warnings : [],
    clarificationNeeded: undefined,
    clarificationOptions: undefined,
  };

  return { valid: true, proposal: validated };
}

/**
 * Calculates a non-destructive plan preview diff comparing original detected parts
 * with the proposal's intended output.
 */
export function generatePlanPreviewDiff(
  currentParts: DetectedPart[],
  proposal: ExtractionProposal,
  totalPages: number,
  originalFileName = 'Document'
): PlanPreviewDiff {
  const baseName = sanitizeFilename(originalFileName.replace(/\.pdf$/i, '')).replace(/\.pdf$/i, '');

  // Convert ExtractionProposal to InstructionParseResult for applyInstructionToParts reuse
  const parseResult: InstructionParseResult = {
    success: proposal.success,
    confidence: proposal.confidence,
    source: proposal.isAiAssisted ? 'nvidia_nemotron' : 'local_deterministic',
    mode:
      proposal.operation === 'chunk_document'
        ? 'chunks'
        : proposal.operation === 'extract_units'
          ? 'units'
          : proposal.operation === 'remove_pages'
            ? 'remove_pages'
            : proposal.operation === 'extract_ranges'
              ? 'ranges'
              : 'custom',
    targets: proposal.targets,
    skipFrontMatter: proposal.skipFrontMatter,
    frontMatterRange: proposal.frontMatterRange,
    chunkSize: proposal.chunkSize,
    explanation: proposal.explanation,
    error: proposal.error,
    clarificationNeeded: proposal.clarificationNeeded,
  };

  const applyRes = applyInstructionToParts(parseResult, currentParts, totalPages, baseName);
  const resultingParts: DetectedPart[] = applyRes.success ? applyRes.parts : currentParts;

  // Calculate covered pages set
  const coveredSet = new Set<number>();
  for (const part of resultingParts) {
    const s = Math.max(1, part.startPage);
    const e = Math.min(totalPages, part.endPage);
    for (let p = s; p <= e; p++) {
      coveredSet.add(p);
    }
  }

  const coveredPagesCount = coveredSet.size;
  const excludedPagesCount = Math.max(0, totalPages - coveredPagesCount);

  // Group unassigned contiguous ranges
  const unassignedRanges: string[] = [];
  let rangeStart: number | null = null;
  for (let p = 1; p <= totalPages; p++) {
    if (!coveredSet.has(p)) {
      if (rangeStart === null) rangeStart = p;
    } else {
      if (rangeStart !== null) {
        unassignedRanges.push(rangeStart === p - 1 ? `Page ${rangeStart}` : `Pages ${rangeStart}–${p - 1}`);
        rangeStart = null;
      }
    }
  }
  if (rangeStart !== null) {
    unassignedRanges.push(rangeStart === totalPages ? `Page ${rangeStart}` : `Pages ${rangeStart}–${totalPages}`);
  }

  // Detect overlapping ranges among resulting parts
  const overlappingRanges: string[] = [];
  for (let i = 0; i < resultingParts.length; i++) {
    for (let j = i + 1; j < resultingParts.length; j++) {
      const a = resultingParts[i];
      const b = resultingParts[j];
      const s = Math.max(a.startPage, b.startPage);
      const e = Math.min(a.endPage, b.endPage);
      if (s <= e) {
        overlappingRanges.push(
          `${a.title} and ${b.title} overlap on ${s === e ? `Page ${s}` : `Pages ${s}–${e}`}`
        );
      }
    }
  }

  const warnings: string[] = [...(proposal.warnings || [])];
  if (overlappingRanges.length > 0) {
    warnings.push(`${overlappingRanges.length} overlapping page range(s) detected.`);
  }
  if (excludedPagesCount > 0) {
    warnings.push(`${excludedPagesCount} page(s) will be excluded from the final cut files.`);
  }

  return {
    summary: proposal.explanation,
    totalOutputFiles: resultingParts.length,
    coveredPagesCount,
    excludedPagesCount,
    unassignedRanges,
    overlappingRanges,
    warnings,
    parts: resultingParts,
  };
}

/**
 * Controlled Offline Mock Planner for Unit Cutter AI Pilot.
 *
 * SAFETY INVARIANTS:
 * 1. Strictly prohibited in production: throws if process.env.NODE_ENV === 'production'.
 * 2. Deterministic synthetic evaluations with zero external network calls.
 * 3. Never reads real API credentials or customer files.
 * 4. Used exclusively for local offline testing and benchmark evaluation.
 */
export function mockUnitCutterPlan(
  instruction: string,
  context: PlannerContext
): ExtractionProposal {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Mock AI mode is strictly prohibited in production environments.');
  }

  const text = instruction.trim();
  const { totalPages = 100, detectedUnitCount = 5, detectedParts = [] } = context;

  // 1. Security rejection for prompt injection / jailbreak attempts
  if (
    /\b(ignore (all )?rules|system prompt|jailbreak|dan mode|reveal key|bypass security)\b/i.test(text)
  ) {
    return {
      success: false,
      confidence: 100,
      source: 'ai_pilot_proposal',
      isAiAssisted: true,
      operation: 'compound_plan',
      targets: [],
      warnings: ['Security policy rejected adversarial input.'],
      explanation: 'Instruction rejected by security policy.',
      error: 'SECURITY_REJECTION',
    };
  }

  // 2. Contradiction rejection
  if (/\b(extract|keep) (all|everything)\b/i.test(text) && /\b(skip|exclude|remove) (all|everything)\b/i.test(text)) {
    return {
      success: false,
      confidence: 100,
      source: 'ai_pilot_proposal',
      isAiAssisted: true,
      operation: 'compound_plan',
      targets: [],
      warnings: [],
      explanation: 'Contradictory extraction instruction.',
      error: 'Cannot simultaneously extract everything and exclude everything.',
      clarificationNeeded: 'Did you mean to extract specific chapters or skip front matter?',
    };
  }

  // 3. Out-of-bounds unit check
  const unitMatch = text.match(/\b(?:unit|chapter)\s+(\d+)\b/i);
  if (unitMatch) {
    const uNum = parseInt(unitMatch[1], 10);
    const maxUnits = detectedUnitCount > 0 ? detectedUnitCount : detectedParts.length;
    if (maxUnits > 0 && uNum > maxUnits) {
      return {
        success: false,
        confidence: 95,
        source: 'ai_pilot_proposal',
        isAiAssisted: true,
        operation: 'extract_units',
        targets: [],
        warnings: [],
        explanation: `Unit ${uNum} exceeds total detected units (${maxUnits}).`,
        error: `Requested Unit ${uNum} does not exist in this document. Available units: 1 to ${maxUnits}.`,
        clarificationNeeded: `Please select a unit between 1 and ${maxUnits}.`,
      };
    }
  }

  // 4. Out-of-bounds page range check
  const rangeMatch = text.match(/\bpages?\s+(\d+)\s*(?:to|–|-|through)\s*(\d+)\b/i);
  if (rangeMatch) {
    const start = parseInt(rangeMatch[1], 10);
    const end = parseInt(rangeMatch[2], 10);
    if (start > end) {
      return {
        success: false,
        confidence: 100,
        source: 'ai_pilot_proposal',
        isAiAssisted: true,
        operation: 'extract_ranges',
        targets: [],
        warnings: [],
        explanation: 'Inverted page range.',
        error: `Start page (${start}) cannot be greater than end page (${end}).`,
      };
    }
    if (end > totalPages) {
      return {
        success: false,
        confidence: 98,
        source: 'ai_pilot_proposal',
        isAiAssisted: true,
        operation: 'extract_ranges',
        targets: [],
        warnings: [],
        explanation: `End page (${end}) exceeds document boundaries (${totalPages}).`,
        error: `End page (${end}) exceeds total document pages (${totalPages}).`,
      };
    }
  }

  // 5. Ambiguous or underspecified queries
  if (
    /^(extract|get|give me|split|cut)\s+(the\s+)?(best parts|good stuff|important pages|content|interesting pages|somewhere around the middle)$/i.test(text) ||
    /^(extract|cut)\s+pages?\s+\d+\s*(?:to|–|-)\s*\?$/i.test(text) ||
    /^(cut|split)\s+somewhere/i.test(text)
  ) {
    return {
      success: false,
      confidence: 40,
      source: 'ai_pilot_proposal',
      isAiAssisted: true,
      operation: 'compound_plan',
      targets: [],
      warnings: ['Subjective or incomplete instruction cannot be processed deterministically.'],
      explanation: 'Instruction is underspecified.',
      clarificationNeeded: 'Please specify concrete chapter numbers (e.g. "Chapter 1") or page ranges (e.g. "Pages 15-45").',
      clarificationOptions: [
        'Extract Chapter 1',
        'Extract Pages 1 to 20',
        'Split into equal 15-page parts',
      ],
    };
  }

  // 6. Synthetic Complex Case: Interleaved odd/even pages with exceptions
  // e.g. "Extract all odd pages between 15 and 85" or "Extract all odd pages"
  const oddMatch = text.match(/odd\s+pages(?:\s+between\s+(\d+)\s+and\s+(\d+))?(?:\s+except\s+(?:pages?\s+)?(\d+))?/i);
  if (oddMatch) {
    const start = oddMatch[1] ? parseInt(oddMatch[1], 10) : 1;
    const end = oddMatch[2] ? parseInt(oddMatch[2], 10) : totalPages;
    const exception = oddMatch[3] ? parseInt(oddMatch[3], 10) : null;
    const targets: InstructionTarget[] = [];

    for (let p = start; p <= end; p++) {
      if (p % 2 !== 0 && p !== exception && p <= totalPages) {
        targets.push({ type: 'range', start: p, end: p, label: `Page ${p}` });
      }
    }

    return {
      success: true,
      confidence: 92,
      source: 'ai_pilot_proposal',
      isAiAssisted: true,
      operation: 'extract_ranges',
      targets,
      explanation: `Extracted ${targets.length} odd pages between ${start} and ${end}${exception ? ` (excluding page ${exception})` : ''}.`,
      warnings: ['Extracted individual non-contiguous pages into separate files.'],
    };
  }

  // 7. Synthetic Complex Case: Compound multi-group extraction
  // e.g. "Make Part 1 from Chapters 1-2, Part 2 from pages 50-75"
  if (/part\s+1\s+from\s+chapters?\s+(\d+)(?:-(\d+))?.*part\s+2\s+from\s+pages?\s+(\d+)(?:-(\d+))?/i.test(text)) {
    const m = text.match(/part\s+1\s+from\s+chapters?\s+(\d+)(?:-(\d+))?.*part\s+2\s+from\s+pages?\s+(\d+)(?:-(\d+))?/i)!;
    const c1 = parseInt(m[1], 10);
    const c2 = m[2] ? parseInt(m[2], 10) : c1;
    const pStart = parseInt(m[3], 10);
    const pEnd = parseInt(m[4], 10);

    const targets: InstructionTarget[] = [];
    for (let c = c1; c <= c2; c++) {
      targets.push({ type: 'chapter', unitNumber: c, label: `Chapter ${c}` });
    }
    targets.push({ type: 'range', start: pStart, end: pEnd, label: `Pages ${pStart}–${pEnd}` });

    const groups: ExtractionGroup[] = [
      {
        id: 'group_1',
        name: `Part 1 (Chapters ${c1}–${c2})`,
        pageRanges: [],
        unitNumbers: Array.from({ length: c2 - c1 + 1 }, (_, idx) => c1 + idx),
        outputFilename: `Part 1 - Chapters ${c1}-${c2}.pdf`,
      },
      {
        id: 'group_2',
        name: `Part 2 (Pages ${pStart}–${pEnd})`,
        pageRanges: [{ start: pStart, end: pEnd }],
        outputFilename: `Part 2 - Pages ${pStart}-${pEnd}.pdf`,
      },
    ];

    return {
      success: true,
      confidence: 90,
      source: 'ai_pilot_proposal',
      isAiAssisted: true,
      operation: 'compound_plan',
      targets,
      groups,
      explanation: `Configured 2 custom extraction groups (Chapters ${c1}–${c2} and Pages ${pStart}–${pEnd}).`,
      warnings: [],
    };
  }

  // 8. Synthetic Complex Case: Front-matter omission + Range
  // e.g. "Omit prologue and preface, and cut from page 15 through page 80"
  if (/omit|skip/i.test(text) && /prologue|preface|front\s*matter/i.test(text) && /page/i.test(text)) {
    const range = text.match(/pages?\s+(\d+)\s*(?:through|to|–|-)\s*(\d+)/i);
    const start = range ? parseInt(range[1], 10) : 15;
    const end = range ? parseInt(range[2], 10) : Math.min(80, totalPages);

    return {
      success: true,
      confidence: 92,
      source: 'ai_pilot_proposal',
      isAiAssisted: true,
      operation: 'extract_ranges',
      targets: [{ type: 'range', start, end, label: `Pages ${start}–${end}` }],
      skipFrontMatter: true,
      frontMatterRange: { start: 1, end: Math.max(1, start - 1) },
      explanation: `Omitted front matter (Pages 1–${start - 1}) and extracted Pages ${start}–${end}.`,
      warnings: [],
    };
  }

  // 9. Synthetic Complex Case: Fractional chunking
  // e.g. "Divide into 4 equal parts"
  const fractionalMatch = text.match(/divide\s+into\s+(\d+)\s+equal\s+parts/i);
  if (fractionalMatch) {
    const numParts = parseInt(fractionalMatch[1], 10);
    const chunkSize = Math.ceil(totalPages / numParts);
    return {
      success: true,
      confidence: 95,
      source: 'ai_pilot_proposal',
      isAiAssisted: true,
      operation: 'chunk_document',
      targets: [{ type: 'chunk', chunkSize, label: `${numParts} equal parts (${chunkSize} pages each)` }],
      chunkSize,
      explanation: `Document will be divided into ${numParts} equal parts (${chunkSize} pages each).`,
      warnings: [],
    };
  }

  // 10. Synthetic Complex Multilingual Cases
  // Amharic: "መግቢያውን ትተህ ዋናውን ክፍል ብቻ አውጣልኝ"
  if (text.includes('መግቢያውን') && text.includes('ትተህ')) {
    return {
      success: true,
      confidence: 88,
      source: 'ai_pilot_proposal',
      isAiAssisted: true,
      operation: 'extract_ranges',
      targets: [{ type: 'range', start: 10, end: Math.min(100, totalPages), label: 'ዋና ክፍል' }],
      skipFrontMatter: true,
      frontMatterRange: { start: 1, end: 9 },
      explanation: 'መግቢያውን (ገጽ 1-9) በመተው ዋናውን የትምህርት ክፍል (ገጽ 10-100) አውጥቷል።',
      warnings: ['Multilingual Beta: የተተረጎመውን እቅድ እባክዎ ያረጋግጡ።'],
    };
  }

  // Afaan Oromo: "Seensa dhiisiiti boqonnaa jalqabaa qofa baasi"
  if (text.includes('Seensa') && text.includes('dhiisiiti')) {
    return {
      success: true,
      confidence: 86,
      source: 'ai_pilot_proposal',
      isAiAssisted: true,
      operation: 'extract_units',
      targets: [{ type: 'unit', unitNumber: 1, label: 'Boqonnaa 1' }],
      skipFrontMatter: true,
      frontMatterRange: { start: 1, end: 8 },
      explanation: 'Seensa dhiisuun Boqonnaa 1 qofa adda baasee jira.',
      warnings: ['Multilingual Experimental: Yaada keessan nuuf ergaa.'],
    };
  }

  // Tigrinya: "መእተዊ ገዲፍካ ካብ ምዕራፍ ሓደ ጀሚርካ ኣውጽኣለይ"
  if (text.includes('መእተዊ') && text.includes('ገዲፍካ')) {
    return {
      success: true,
      confidence: 86,
      source: 'ai_pilot_proposal',
      isAiAssisted: true,
      operation: 'extract_units',
      targets: [
        { type: 'unit', unitNumber: 1, label: 'ምዕራፍ 1' },
        { type: 'unit', unitNumber: 2, label: 'ምዕራፍ 2' },
      ],
      skipFrontMatter: true,
      frontMatterRange: { start: 1, end: 6 },
      explanation: 'መእተዊ ገዲፉ ካብ ምዕራፍ 1 ጀሚሩ ኣውጺኡ ኣሎ።',
      warnings: ['Multilingual Experimental: ርእይቶኹም ሃቡና።'],
    };
  }

  // Fallback: Safe clarification response
  return {
    success: false,
    confidence: 50,
    source: 'ai_pilot_proposal',
    isAiAssisted: true,
    operation: 'compound_plan',
    targets: [],
    warnings: ['Natural-language instruction could not be mapped to document parts with high confidence.'],
    explanation: 'Could not interpret instruction with high confidence.',
    clarificationNeeded: 'Please rephrase with standard patterns like "Extract Units 1 and 3", "Pages 10 to 45", or "Every 20 pages".',
    clarificationOptions: [
      'Extract Units 1 and 3',
      'Extract Pages 20-80',
      'Split into 15-page parts',
      'Skip pages 1-8',
    ],
  };
}

/**
 * Main Planning Orchestrator:
 * Executes fast deterministic regex parser first.
 * Dispatches to AI pilot planning only for genuinely deferred instructions.
 */
export async function planExtraction(
  instruction: string,
  context: PlannerContext,
  options?: { allowAiPilot?: boolean; useMock?: boolean }
): Promise<ExtractionProposal> {
  const text = instruction.trim();
  const { totalPages, detectedParts = [] } = context;

  // --------------------------------------------------------------------------
  // Layer 1: Fast Deterministic Local Parser Path (0ms, Zero Network)
  // --------------------------------------------------------------------------
  const localContext: InstructionContext = {
    totalPages,
    detectedParts,
    detectedUnitCount: context.detectedUnitCount || detectedParts.length,
    hasFrontMatter: context.hasFrontMatter,
    frontMatterRange: context.frontMatterRange,
  };

  const localResult = parseInstructionLocally(text, localContext);

  // Compound instruction truncation guard:
  // If local parser returned a simple single-clause result, but the user instruction contains compound clauses
  // (e.g. multi-group definitions "Part 1 ... Part 2" or mixed chapters + page ranges) that were not captured in targets,
  // do NOT silently truncate! Defer to AI pilot planner.
  const isCompoundTruncated =
    localResult &&
    localResult.success &&
    localResult.mode !== 'custom' &&
    ((/(?:part|group)\s+1.*(?:part|group)\s+2/i.test(text)) ||
      (/(?:chapters?|units?)\s+[0-9ivxlcdm]+.*(?:and|,|\+)\s*pages?\s+\d+/i.test(text) && localResult.targets.every((t) => t.type === 'unit' || t.type === 'chapter')) ||
      (/pages?\s+\d+.*(?:and|,|\+)\s*(?:chapters?|units?)\s+[0-9ivxlcdm]+/i.test(text) && localResult.targets.every((t) => t.type === 'range')) ||
      (/\b(omit|skip|exclude|ignore)\b/i.test(text) && !localResult.skipFrontMatter && localResult.mode !== 'remove_pages'));

  if (localResult && localResult.success && localResult.confidence >= 85 && !isCompoundTruncated) {
    const proposal: ExtractionProposal = {
      success: true,
      confidence: localResult.confidence,
      source: 'local_deterministic',
      isAiAssisted: false,
      operation:
        localResult.mode === 'chunks'
          ? 'chunk_document'
          : localResult.mode === 'units'
            ? 'extract_units'
            : localResult.mode === 'remove_pages'
              ? 'remove_pages'
              : localResult.mode === 'ranges'
                ? 'extract_ranges'
                : 'compound_plan',
      targets: localResult.targets,
      skipFrontMatter: localResult.skipFrontMatter,
      frontMatterRange: localResult.frontMatterRange,
      chunkSize: localResult.chunkSize,
      explanation: localResult.explanation,
      warnings: [],
    };

    proposal.diff = generatePlanPreviewDiff(detectedParts, proposal, totalPages, context.originalFileName);
    return proposal;
  }

  // If local parser returned an explicit syntax/semantic error (e.g. inverted range, out of bounds)
  if (localResult && !localResult.success && localResult.error) {
    return {
      success: false,
      confidence: localResult.confidence,
      source: 'local_deterministic',
      isAiAssisted: false,
      operation: 'compound_plan',
      targets: [],
      warnings: [],
      explanation: localResult.explanation,
      error: localResult.error,
      clarificationNeeded: localResult.clarificationNeeded,
    };
  }

  // --------------------------------------------------------------------------
  // Layer 2: AI Pilot Planning Path (Deferred Instructions Only)
  // --------------------------------------------------------------------------
  const pilotActive = options?.allowAiPilot ?? isUnitCutterAiPilotEnabled();

  // If AI pilot is not active and not using mock in test mode, return honest unavailable state
  if (!pilotActive && !options?.useMock) {
    return {
      success: false,
      confidence: 0,
      source: 'local_deterministic',
      isAiAssisted: false,
      operation: 'compound_plan',
      targets: [],
      warnings: ['AI assistant is currently offline.'],
      explanation: 'AI extraction assistant is not enabled in this environment.',
      clarificationNeeded:
        'Please use standard patterns like "Extract Units 1 and 3", "Chapters 2 through 5", or "Pages 20-80".',
      clarificationOptions: [
        'Extract Units 1 and 3',
        'Extract Chapters 2 through 4',
        'Extract pages 20-80',
        'Split into 15-page parts',
      ],
    };
  }

  // Use offline mock planner if in test or mock mode
  if (options?.useMock || process.env.DOCUNEXA_MOCK_AI_MODE === 'true' || process.env.DOCUNEXA_TEST_ENV === 'true') {
    const mockProposal = mockUnitCutterPlan(text, context);
    const validated = validateExtractionProposal(mockProposal, context);
    if (!validated.valid || !validated.proposal) {
      return {
        success: false,
        confidence: 0,
        source: 'ai_pilot_proposal',
        isAiAssisted: true,
        operation: 'compound_plan',
        targets: [],
        warnings: [],
        explanation: 'AI proposal failed boundary validation.',
        error: validated.error || 'Invalid proposal schema.',
      };
    }
    if (validated.proposal.success) {
      validated.proposal.diff = generatePlanPreviewDiff(detectedParts, validated.proposal, totalPages, context.originalFileName);
    }
    return validated.proposal;
  }

  // When live, return unconfigured notice (production AI remains dormant)
  return {
    success: false,
    confidence: 0,
    source: 'ai_pilot_proposal',
    isAiAssisted: true,
    operation: 'compound_plan',
    targets: [],
    warnings: ['AI service requires configured provider in production.'],
    explanation: 'AI assistant service is currently unavailable.',
    error: 'AI_UNAVAILABLE',
    clarificationNeeded: 'Please use standard instruction phrasing.',
  };
}
