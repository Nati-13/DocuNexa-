/**
 * DocuNexa 2.0 — Natural-Language Instruction Parser for PDF Unit Cutter
 *
 * Implements a hybrid architecture:
 * 1. Fast deterministic local regex parser for standard English & multilingual patterns.
 * 2. Optional server-side NVIDIA Nemotron fallback for complex instructions.
 * 3. Strict privacy preservation: Never transmits PDF bytes, document text, or images.
 * 4. Validation against contradictory, ambiguous, or out-of-bounds instructions.
 */

import { DetectedPart } from '@/types';
import { sanitizeFilename } from './validator';

export type InstructionParseMode = 'units' | 'ranges' | 'chunks' | 'remove_pages' | 'custom';

export interface InstructionTarget {
  type: 'unit' | 'chapter' | 'range' | 'chunk';
  unitNumber?: number;
  start?: number;
  end?: number;
  chunkSize?: number;
  label?: string;
}

export interface InstructionContext {
  totalPages: number;
  detectedParts?: DetectedPart[];
  detectedUnitCount?: number;
  hasFrontMatter?: boolean;
  frontMatterRange?: { start: number; end: number };
}

export interface InstructionParseResult {
  success: boolean;
  confidence: number; // 0 - 100
  source: 'local_deterministic' | 'nvidia_nemotron';
  mode: InstructionParseMode;
  targets: InstructionTarget[];
  groups?: Array<{
    id: string;
    name: string;
    pageRanges?: Array<{ start: number; end: number }>;
    unitNumbers?: number[];
    outputFilename?: string;
  }>;
  skipFrontMatter?: boolean;
  frontMatterRange?: { start: number; end: number };
  chunkSize?: number;
  explanation: string;
  error?: string;
  clarificationNeeded?: string;
  clarificationOptions?: string[];
  warnings?: string[];
}

/**
 * Normalizes numbers from English, Amharic, Afaan Oromo, Tigrinya, and Roman numerals.
 */
function normalizeNumber(token: string): number | null {
  // Strip common suffixes such as Tigrinya conjunction 'ን' (e.g. '1ን' -> '1')
  const clean = token.trim().toLowerCase().replace(/ን$/, '');

  // Digits
  if (/^\d+$/.test(clean)) {
    return parseInt(clean, 10);
  }

  // English words
  const words: Record<string, number> = {
    one: 1, two: 2, three: 3, four: 4, five: 5,
    six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
    sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
    first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
  };
  if (words[clean] !== undefined) return words[clean];

  // Ge'ez / Ethiopic numerals
  const ethiopic: Record<string, number> = {
    '፩': 1, '፪': 2, '፫': 3, '፬': 4, '፭': 5,
    '፮': 6, '፯': 7, '፰': 8, '፱': 9, '፲': 10,
    '፲፩': 11, '፲፪': 12, '፲፫': 13, '፲፬': 14, '፲፭': 15,
    '፲፮': 16, '፲፯': 17, '፲፰': 18, '፲፱': 19, '፳': 20,
    // Amharic number words
    አንድ: 1, ሁለት: 2, ሦስት: 3, ሶስት: 3, አራት: 4, አምስት: 5,
    ስድስት: 6, ሰባት: 7, ስምንት: 8, ዘጠኝ: 9, አስር: 10,
    // Tigrinya words
    ሓደ: 1, ክልተ: 2, ሰለስተ: 3, ኣርባዕተ: 4, ሓሙሽተ: 5,
    // Afaan Oromo words
    tokko: 1, lama: 2, sadii: 3, afur: 4, shan: 5,
    ja: 6, torba: 7, saddeet: 8, sagal: 9, kudhan: 10,
  };
  if (ethiopic[clean] !== undefined) return ethiopic[clean];

  // Roman numerals
  const roman: Record<string, number> = {
    i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10,
    xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15, xvi: 16, xvii: 17, xviii: 18, xix: 19, xx: 20,
  };
  if (roman[clean] !== undefined) return roman[clean];

  return null;
}

/**
 * Deterministic local parser: fast-path for supported instruction patterns.
 */
export function parseInstructionLocally(
  instruction: string,
  context: InstructionContext
): InstructionParseResult | null {
  const text = instruction.trim();
  if (!text) {
    return {
      success: false,
      confidence: 0,
      source: 'local_deterministic',
      mode: 'custom',
      targets: [],
      explanation: 'Empty instruction provided.',
      clarificationNeeded: 'Please enter a target unit, chapter, or page range to extract (e.g. "Extract Units 1 and 3").',
    };
  }

  const { totalPages, detectedParts = [] } = context;
  const maxUnits =
    context.detectedUnitCount && Number.isInteger(context.detectedUnitCount) && context.detectedUnitCount > 0
      ? context.detectedUnitCount
      : detectedParts && detectedParts.length > 0
        ? detectedParts.length
        : null;

  // --------------------------------------------------------------------------
  // Check 0: Contradiction / Paradox checks
  // --------------------------------------------------------------------------
  if (
    (/\b(extract|keep)\b/i.test(text) && /\b(skip|exclude|remove)\s+(all|everything)\b/i.test(text)) ||
    (/\b(extract|keep)\s+(all|everything)\b/i.test(text) && /\b(skip|exclude|remove)\s+(all|everything)\b/i.test(text))
  ) {
    return {
      success: false,
      confidence: 100,
      source: 'local_deterministic',
      mode: 'custom',
      targets: [],
      explanation: 'Contradictory instruction detected.',
      error: 'Cannot simultaneously extract everything and skip everything. Please specify which units or pages to keep.',
      clarificationNeeded: 'Did you mean to extract specific chapters (e.g. "Chapters 1 to 4") or skip front matter?',
    };
  }

  // --------------------------------------------------------------------------
  // Check 0.5: Removal / Deletion of pages ("Remove pages 4, 7, and 11", "Delete pages 10 to 15 from document", "Delete page 7 and page 9")
  // --------------------------------------------------------------------------
  const removalRegex =
    /^(?:please\s+)?(?:remove|delete|drop|exclude)\s+pages?\s+((?:[0-9,\s&–-]|and|to|page)+)(?:\s+(?:from|in)\s+(?:the\s+)?(?:document|pdf|file))?$/i;
  const removalMatch = text.match(removalRegex);
  if (removalMatch) {
    const rawTargetStr = removalMatch[1].trim();
    const targets: InstructionTarget[] = [];

    // Check for range removal: e.g. "10 to 15"
    const rangeMatch = rawTargetStr.match(/^(\d+)\s*(?:to|through|–|-)\s*(\d+)$/i);
    if (rangeMatch) {
      const start = parseInt(rangeMatch[1], 10);
      const end = parseInt(rangeMatch[2], 10);
      if (start > end) {
        return {
          success: false,
          confidence: 100,
          source: 'local_deterministic',
          mode: 'remove_pages',
          targets: [],
          explanation: 'Inverted page range to remove.',
          error: `Invalid page range: start page (${start}) cannot be greater than end page (${end}).`,
        };
      }
      if (start < 1) {
        return {
          success: false,
          confidence: 100,
          source: 'local_deterministic',
          mode: 'remove_pages',
          targets: [],
          explanation: 'Page number below 1.',
          error: `Invalid page number: (${start}) must be at least 1.`,
        };
      }
      if (totalPages > 0 && end > totalPages) {
        return {
          success: false,
          confidence: 95,
          source: 'local_deterministic',
          mode: 'remove_pages',
          targets: [],
          explanation: 'Page number exceeds document boundaries.',
          error: `End page (${end}) exceeds total document pages (${totalPages}).`,
        };
      }
      targets.push({ type: 'range', start, end, label: `Pages ${start}–${end}` });
    } else {
      // Discrete list: e.g. "4, 7, and 11" or "page 7 and page 9"
      const tokens = rawTargetStr.split(/[,&+]|\s+(?:and)\s+/i);
      const pages: number[] = [];
      for (const tok of tokens) {
        const cleanTok = tok.replace(/pages?/gi, '').trim();
        if (/^\d+$/.test(cleanTok)) {
          const p = parseInt(cleanTok, 10);
          if (p >= 1 && (totalPages === 0 || p <= totalPages) && !pages.includes(p)) {
            pages.push(p);
          }
        }
      }
      if (pages.length > 0) {
        pages.sort((a, b) => a - b);
        for (const p of pages) {
          targets.push({ type: 'range', start: p, end: p, label: `Page ${p}` });
        }
      }
    }

    if (targets.length > 0) {
      return {
        success: true,
        confidence: 96,
        source: 'local_deterministic',
        mode: 'remove_pages',
        targets,
        explanation: `Remove specified pages (${targets.map((t) => t.label).join(', ')}) from document.`,
      };
    }
  }

  // --------------------------------------------------------------------------
  // Check 0.7: Compound: Skip preface + extract page range
  // "Skip preface (pages 1-12) and extract pages 13-80"
  // "Skip preface pages 1 to 6 and extract pages 7 to 50"
  // --------------------------------------------------------------------------
  const skipAndExtractRegex =
    /^(?:skip|ignore|exclude)\s+(?:the\s+)?(?:preface|front\s*matter|intro)?\s*(?:\(?pages?\s*(\d+)\s*(?:to|–|-)\s*(\d+)\)?)?\s*(?:(?:and|then|\&|,)\s*(?:extract|cut|keep|get)?|(?:extract|cut|keep|get))\s*pages?\s*(\d+)\s*(?:to|through|–|-)\s*(\d+)$/i;
  const skipExtractMatch = text.match(skipAndExtractRegex);
  if (skipExtractMatch) {
    const skipStart = skipExtractMatch[1] ? parseInt(skipExtractMatch[1], 10) : 1;
    const skipEnd = skipExtractMatch[2]
      ? parseInt(skipExtractMatch[2], 10)
      : context.frontMatterRange
        ? context.frontMatterRange.end
        : 8;
    const rangeStart = parseInt(skipExtractMatch[3], 10);
    const rangeEnd = parseInt(skipExtractMatch[4], 10);

    return {
      success: true,
      confidence: 96,
      source: 'local_deterministic',
      mode: 'ranges',
      targets: [{ type: 'range', start: rangeStart, end: rangeEnd, label: `Pages ${rangeStart}–${rangeEnd}` }],
      skipFrontMatter: true,
      frontMatterRange: { start: skipStart, end: skipEnd },
      explanation: `Exclude front matter pages ${skipStart}–${skipEnd} and extract page range ${rangeStart} through ${rangeEnd}.`,
    };
  }

  // --------------------------------------------------------------------------
  // Check 0.8: Compound: Unit + Page range
  // "Extract Unit 1 and pages 150 to 180"
  // --------------------------------------------------------------------------
  const unitAndRangeRegex =
    /^(?:extract|cut|keep|get)?\s*(?:unit|chapter)\s*([0-9ivxlcdm፩-፳a-zA-Z]+)\s*(?:and|\&|\+)\s*pages?\s*(\d+)\s*(?:to|through|–|-)\s*(\d+)$/i;
  const unitRangeMixedMatch = text.match(unitAndRangeRegex);
  if (unitRangeMixedMatch) {
    const unitNum = normalizeNumber(unitRangeMixedMatch[1]);
    const rStart = parseInt(unitRangeMixedMatch[2], 10);
    const rEnd = parseInt(unitRangeMixedMatch[3], 10);

    if (unitNum !== null) {
      if (maxUnits !== null && (unitNum > maxUnits || unitNum < 1)) {
        return {
          success: false,
          confidence: 95,
          source: 'local_deterministic',
          mode: 'custom',
          targets: [],
          explanation: 'Requested unit exceeds detected document structure.',
          error: `Requested Unit (${unitNum}) exceeds detected unit count (${maxUnits}).`,
        };
      }

      return {
        success: true,
        confidence: 95,
        source: 'local_deterministic',
        mode: 'custom',
        targets: [
          { type: 'unit', unitNumber: unitNum, label: `Unit ${unitNum}` },
          { type: 'range', start: rStart, end: rEnd, label: `Pages ${rStart}–${rEnd}` },
        ],
        explanation: `Extract Unit ${unitNum} and pages ${rStart} through ${rEnd}.`,
      };
    }
  }

  // --------------------------------------------------------------------------
  // Pattern 1: Chunking ("Split into 15-page parts", "chunks of 20 pages", "every 10 pages", "Slice pages 1 through 100 in 10-page segments")
  // --------------------------------------------------------------------------
  const sliceChunkMatch = text.match(
    /^(?:split|chunk|divide|cut|slice)\s+pages?\s+(\d+)\s*(?:to|through|–|-)\s*(\d+)\s+(?:in|into|by)\s+(\d+|one|two|three|four|five|ten|fifteen|twenty)[-\s]*(?:pages?|segments?|parts?)/i
  );
  if (sliceChunkMatch) {
    const pStart = parseInt(sliceChunkMatch[1], 10);
    const pEnd = parseInt(sliceChunkMatch[2], 10);
    const size = normalizeNumber(sliceChunkMatch[3]);
    if (size && size >= 1) {
      return {
        success: true,
        confidence: 98,
        source: 'local_deterministic',
        mode: 'chunks',
        chunkSize: size,
        targets: [{ type: 'range', start: pStart, end: pEnd, label: `Pages ${pStart}–${pEnd}` }],
        explanation: `Slice pages ${pStart} through ${pEnd} into chunks of ${size} pages each.`,
      };
    }
  }

  const chunkMatch = text.match(
    /(?:split|chunk|divide|cut)(?:\s+this)?(?:\s+document|\s+textbook|\s+pdf)?\s+(?:in|into|by)\s+(?:parts\s+of\s+|chunks\s+of\s+|every\s+)?(\d+|one|two|three|four|five|ten|fifteen|twenty)[-\s]*(?:pages?|page-parts?|parts?)(?:\s+each|\s+parts?)?/i
  ) || text.match(/(?:chunks?\s+of|every)\s+(\d+)\s*pages?/i);

  if (chunkMatch) {
    const size = normalizeNumber(chunkMatch[1]);
    if (!size || size < 1) {
      return {
        success: false,
        confidence: 95,
        source: 'local_deterministic',
        mode: 'chunks',
        targets: [],
        explanation: 'Invalid chunk size.',
        error: 'Chunk size must be at least 1 page.',
      };
    }
    if (totalPages > 0 && size > totalPages) {
      return {
        success: false,
        confidence: 95,
        source: 'local_deterministic',
        mode: 'chunks',
        targets: [],
        explanation: `Chunk size (${size}) exceeds total document pages (${totalPages}).`,
        error: `Chunk size (${size}) cannot exceed total document pages (${totalPages}).`,
      };
    }

    return {
      success: true,
      confidence: 98,
      source: 'local_deterministic',
      mode: 'chunks',
      targets: [{ type: 'chunk', chunkSize: size }],
      chunkSize: size,
      explanation: `Split entire document into fixed chunks of ${size} pages each.`,
    };
  }

  // --------------------------------------------------------------------------
  // Pattern 2: Unit / Chapter range ("Extract Chapters 2 through 5", "Units 1 to 4", "Extract Chapter I through Chapter IV")
  // Multilingual prefixes: unit, chapter, module, ምዕራፍ, አሃድ, boqonnaa, ክፍሊ
  // --------------------------------------------------------------------------
  const unitRangeRegex =
    /(?:extract|cut|keep|get|select|አውጣ|baasi|ኣውጽእ)?\s*(?:units?|chapters?|modules?|ምዕራፍ|አሃድ|boqonnaa|ክፍሊ)\s*([0-9ivxlcdm፩-፳a-zA-Z]+)\s*(?:through|to|thru|until|–|-|እስከ|hanga|ክሳብ)\s*(?:(?:units?|chapters?|modules?|ምዕራፍ|አሃድ|boqonnaa|ክፍሊ)\s+)?([0-9ivxlcdm፩-፳a-zA-Z]+)(?:\s*(?:extract|cut|keep|get|select|አውጣ|baasi|ኣውጽእ))?/i;

  const unitRangeMatch = text.match(unitRangeRegex);
  if (unitRangeMatch) {
    const startUnit = normalizeNumber(unitRangeMatch[1]);
    const endUnit = normalizeNumber(unitRangeMatch[2]);

    if (startUnit === null || endUnit === null) {
      return {
        success: false,
        confidence: 80,
        source: 'local_deterministic',
        mode: 'units',
        targets: [],
        explanation: 'Could not parse unit numbers from range.',
        error: `Could not parse unit numbers from "${unitRangeMatch[1]}" and "${unitRangeMatch[2]}".`,
      };
    }

    if (startUnit > endUnit) {
      return {
        success: false,
        confidence: 100,
        source: 'local_deterministic',
        mode: 'units',
        targets: [],
        explanation: 'Invalid unit range order.',
        error: `Invalid unit range: Start unit (${startUnit}) is greater than end unit (${endUnit}).`,
      };
    }

    // Semantic bounds check
    if (maxUnits !== null && (endUnit > maxUnits || startUnit < 1)) {
      return {
        success: false,
        confidence: 95,
        source: 'local_deterministic',
        mode: 'units',
        targets: [],
        explanation: 'Requested unit range exceeds detected document structure.',
        error: `End unit (${endUnit}) exceeds detected unit count (${maxUnits}).`,
        clarificationNeeded: `Please select units between 1 and ${maxUnits}, or specify exact page ranges.`,
      };
    }

    const targets: InstructionTarget[] = [];
    for (let u = startUnit; u <= endUnit; u++) {
      targets.push({ type: 'unit', unitNumber: u, label: `Unit ${u}` });
    }

    return {
      success: true,
      confidence: 98,
      source: 'local_deterministic',
      mode: 'units',
      targets,
      explanation: `Extract Units/Chapters ${startUnit} through ${endUnit} (${targets.length} units total).`,
    };
  }

  // --------------------------------------------------------------------------
  // Pattern 3: Discrete Units List ("Extract Units 1 and 3", "Units 1, 2, 4", "ምዕራፍ 1 እና 3")
  // --------------------------------------------------------------------------
  const unitListRegex =
    /(?:extract|cut|keep|get|select|አውጣ|baasi|ኣውጽእ)?\s*(?:units?|chapters?|modules?|ምዕራፍ|አሃድ|boqonnaa|ክፍሊ)\s+([0-9ivxlcdm፩-፳a-zA-Z,\s& እና fi ን]+?)(?:\s*(?:extract|cut|keep|get|select|አውጣ|baasi|ኣውጽእ|$))/i;

  const unitListMatch = text.match(unitListRegex);
  if (unitListMatch) {
    const rawTokens = unitListMatch[1].split(/[,&+]|\s+(?:and|fi|እና)\s+|\s*ን\s*/i);
    const parsedUnits: number[] = [];
    let hasUnparsedToken = false;

    for (const tok of rawTokens) {
      const trimmed = tok.trim();
      if (!trimmed) continue;
      // Allow optional repeated unit keyword prefix inside discrete list tokens (e.g. "Unit 1 and Unit 3", "Module 2 and Module 4")
      const cleaned = trimmed.replace(
        /^(?:units?|chapters?|modules?|ምዕራፍ|አሃድ|boqonnaa|ክፍሊ)\s+/i,
        ''
      );
      const num = normalizeNumber(cleaned);
      if (num !== null) {
        if (!parsedUnits.includes(num)) {
          parsedUnits.push(num);
        }
      } else {
        hasUnparsedToken = true;
      }
    }

    // If an instruction has unparsed clauses (like "and pages 150 to 180"), DO NOT silently truncate!
    if (hasUnparsedToken) {
      return null; // Defer compound instruction to AI Gateway
    }

    if (parsedUnits.length > 0) {
      // Semantic bounds check
      if (maxUnits !== null) {
        const outOfBounds = parsedUnits.filter((u) => u > maxUnits || u < 1);
        if (outOfBounds.length > 0) {
          return {
            success: false,
            confidence: 95,
            source: 'local_deterministic',
            mode: 'units',
            targets: [],
            explanation: 'Requested unit exceeds detected document structure.',
            error: `Requested unit (${outOfBounds.join(', ')}) exceeds detected unit count (${maxUnits}).`,
            clarificationNeeded: `Please select units between 1 and ${maxUnits}, or specify exact page ranges.`,
          };
        }
      }

      parsedUnits.sort((a, b) => a - b);
      const targets: InstructionTarget[] = parsedUnits.map((u) => ({
        type: 'unit',
        unitNumber: u,
        label: `Unit ${u}`,
      }));

      return {
        success: true,
        confidence: 95,
        source: 'local_deterministic',
        mode: 'units',
        targets,
        explanation: `Extract ${targets.map((t) => t.label).join(', ')}.`,
      };
    }
  }

  // --------------------------------------------------------------------------
  // Pattern 4: Front-Matter / Page Skipping ("Skip pages 1-8", "Ignore preface", "Exclude pages 1 to 10")
  // --------------------------------------------------------------------------
  const skipMatch =
    text.match(
      /^(?:skip|ignore|exclude)\s+(?:the\s+)?(?:preface|front\s*matter|intro|pages?\s*(\d+)\s*(?:to|–|-)\s*(\d+))$/i
    ) || text.match(/^(?:skip|ignore|exclude)\s+(?:first\s+)?(\d+)\s*pages?$/i);

  if (skipMatch) {
    let start = 1;
    let end = 8;
    if (skipMatch[1] && skipMatch[2]) {
      start = parseInt(skipMatch[1], 10);
      end = parseInt(skipMatch[2], 10);
    } else if (skipMatch[1] && !skipMatch[2]) {
      start = 1;
      end = parseInt(skipMatch[1], 10);
    } else if (context.frontMatterRange) {
      start = context.frontMatterRange.start;
      end = context.frontMatterRange.end;
    }

    return {
      success: true,
      confidence: 94,
      source: 'local_deterministic',
      mode: 'custom',
      targets: [],
      skipFrontMatter: true,
      frontMatterRange: { start, end },
      explanation: `Exclude front matter pages ${start} through ${end} from cutting plan.`,
    };
  }

  // --------------------------------------------------------------------------
  // Pattern 5: Page Ranges ("Extract pages 20-80", "Pages 15 to 45", "10-25, 30-50")
  // --------------------------------------------------------------------------
  const pageRangeRegex =
    /(?:extract|cut|keep|get)?\s*pages?\s*(\d+)\s*(?:to|through|–|-)\s*(\d+)/i;

  const pageRangeMatch = text.match(pageRangeRegex);
  if (pageRangeMatch) {
    const start = parseInt(pageRangeMatch[1], 10);
    const end = parseInt(pageRangeMatch[2], 10);

    if (start > end) {
      return {
        success: false,
        confidence: 100,
        source: 'local_deterministic',
        mode: 'ranges',
        targets: [],
        explanation: 'Inverted page range.',
        error: `Invalid page range: start page (${start}) cannot be greater than end page (${end}).`,
      };
    }

    if (start < 1) {
      return {
        success: false,
        confidence: 100,
        source: 'local_deterministic',
        mode: 'ranges',
        targets: [],
        explanation: 'Page range start below 1.',
        error: `Invalid page range: start page (${start}) must be at least 1.`,
      };
    }

    if (totalPages > 0 && end > totalPages) {
      return {
        success: false,
        confidence: 95,
        source: 'local_deterministic',
        mode: 'ranges',
        targets: [],
        explanation: 'Page range exceeds document boundary.',
        error: `End page (${end}) exceeds total document pages (${totalPages}).`,
      };
    }

    return {
      success: true,
      confidence: 98,
      source: 'local_deterministic',
      mode: 'ranges',
      targets: [{ type: 'range', start, end, label: `Pages ${start}–${end}` }],
      explanation: `Extract explicit page range ${start} through ${end} (${end - start + 1} pages).`,
    };
  }

  // --------------------------------------------------------------------------
  // Pattern 6: Single Page Extraction ("Extract page 5", "page 12")
  // --------------------------------------------------------------------------
  const singlePageMatch = text.match(/(?:extract|cut|keep|get)?\s*pages?\s*(\d+)(?!\s*[-to])/i);
  if (singlePageMatch) {
    const pageNum = parseInt(singlePageMatch[1], 10);
    if (pageNum < 1) {
      return {
        success: false,
        confidence: 100,
        source: 'local_deterministic',
        mode: 'ranges',
        targets: [],
        explanation: 'Invalid page number.',
        error: `Invalid page number: (${pageNum}) must be at least 1.`,
      };
    }
    if (totalPages > 0 && pageNum > totalPages) {
      return {
        success: false,
        confidence: 95,
        source: 'local_deterministic',
        mode: 'ranges',
        targets: [],
        explanation: 'Page exceeds total pages.',
        error: `Page (${pageNum}) exceeds total document pages (${totalPages}).`,
      };
    }

    return {
      success: true,
      confidence: 95,
      source: 'local_deterministic',
      mode: 'ranges',
      targets: [{ type: 'range', start: pageNum, end: pageNum, label: `Page ${pageNum}` }],
      explanation: `Extract single page ${pageNum}.`,
    };
  }

  // If local pattern did not match with high certainty, return null to allow NVIDIA AI fallback
  return null;
}

export interface ApplyInstructionResult {
  success: boolean;
  parts: DetectedPart[];
  summary: string;
  error?: string;
}

export interface ModelValidationResult {
  valid: boolean;
  result?: InstructionParseResult;
  error?: string;
}

/**
 * Validates untrusted model outputs against the strict DocuNexa 2.0 Instruction schema.
 * Enforces boolean success, safe integers, bounded page ranges, non-overlapping targets,
 * and valid mode enumerations.
 */
export function validateModelParseResult(
  data: any,
  context?: { totalPages?: number; detectedUnitCount?: number }
): ModelValidationResult {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { valid: false, error: 'Model response must be a non-null JSON object.' };
  }

  // 1. Success must be a strict boolean. Never convert missing, null, undefined, or string to true!
  if (typeof data.success !== 'boolean') {
    return { valid: false, error: 'Model response missing valid boolean "success" property.' };
  }

  // Handle explicit model failure proposal
  if (data.success === false) {
    return {
      valid: true,
      result: {
        success: false,
        confidence:
          typeof data.confidence === 'number' && Number.isFinite(data.confidence)
            ? Math.max(0, Math.min(100, Math.round(data.confidence)))
            : 0,
        source: 'nvidia_nemotron',
        mode: typeof data.mode === 'string' ? data.mode : 'custom',
        targets: [],
        explanation:
          typeof data.explanation === 'string' && data.explanation.trim()
            ? data.explanation.trim()
            : 'Instruction could not be interpreted by the AI assistant.',
        error:
          typeof data.error === 'string' && data.error.trim()
            ? data.error.trim()
            : 'Instruction could not be processed.',
        clarificationNeeded:
          typeof data.clarificationNeeded === 'string' && data.clarificationNeeded.trim()
            ? data.clarificationNeeded.trim()
            : undefined,
      },
    };
  }

  // 2. Mode validation
  const allowedModes: InstructionParseMode[] = ['units', 'ranges', 'chunks', 'remove_pages', 'custom'];
  if (!data.mode || !allowedModes.includes(data.mode)) {
    return {
      valid: false,
      error: `Invalid mode "${data.mode}". Expected one of: ${allowedModes.join(', ')}.`,
    };
  }

  // 3. Confidence validation (0 - 100)
  if (
    typeof data.confidence !== 'number' ||
    !Number.isFinite(data.confidence) ||
    data.confidence < 0 ||
    data.confidence > 100
  ) {
    return { valid: false, error: 'Confidence score must be a number between 0 and 100.' };
  }

  // 4. Targets validation
  if (!Array.isArray(data.targets)) {
    return { valid: false, error: 'Targets field must be an array.' };
  }

  const totalPages =
    context?.totalPages && Number.isInteger(context.totalPages) && context.totalPages > 0
      ? context.totalPages
      : null;

  // Mode consistency validation
  if (data.mode === 'ranges') {
    if (data.targets.length === 0) {
      return { valid: false, error: 'Mode "ranges" requires at least one target page range.' };
    }
    if (totalPages === null) {
      return { valid: false, error: 'A valid totalPages context (> 0) is required to validate page range targets.' };
    }
  }

  if (data.mode === 'units') {
    if (data.targets.length === 0) {
      return { valid: false, error: 'Mode "units" requires at least one target unit.' };
    }
  }

  const validatedTargets: InstructionTarget[] = [];
  const allowedTypes = ['unit', 'chapter', 'range', 'chunk'];

  for (let i = 0; i < data.targets.length; i++) {
    const t = data.targets[i];
    if (!t || typeof t !== 'object' || Array.isArray(t)) {
      return { valid: false, error: `Target at index ${i} is not a valid object.` };
    }

    const targetType =
      t.type ||
      (data.mode === 'ranges' ? 'range' : data.mode === 'units' ? 'unit' : data.mode === 'chunks' ? 'chunk' : undefined);

    if (t.type && !allowedTypes.includes(t.type)) {
      return { valid: false, error: `Target at index ${i} has invalid type "${t.type}".` };
    }

    // Enforce target matches declared instruction mode
    if (data.mode === 'ranges' && targetType !== 'range') {
      return {
        valid: false,
        error: `Target at index ${i} with type "${targetType}" contradicts declared mode "ranges".`,
      };
    }
    if (data.mode === 'units' && targetType !== 'unit' && targetType !== 'chapter') {
      return {
        valid: false,
        error: `Target at index ${i} with type "${targetType}" contradicts declared mode "units".`,
      };
    }
    if (data.mode === 'chunks' && targetType !== 'chunk') {
      return {
        valid: false,
        error: `Target at index ${i} with type "${targetType}" contradicts declared mode "chunks".`,
      };
    }
    if (data.mode === 'remove_pages' && targetType !== 'range') {
      return {
        valid: false,
        error: `Target at index ${i} with type "${targetType}" contradicts declared mode "remove_pages".`,
      };
    }

    // Page range validation: every range target MUST have both start and end as safe integers
    if (targetType === 'range' || t.start !== undefined || t.end !== undefined) {
      if (totalPages === null) {
        return {
          valid: false,
          error: 'A valid totalPages context (> 0) is required to validate page range targets.',
        };
      }
      if (t.start === undefined || t.end === undefined) {
        return {
          valid: false,
          error: `Target at index ${i} has incomplete range: both start and end page numbers are strictly required. Missing ${t.start === undefined ? 'start' : 'end'}.`,
        };
      }
      if (!Number.isInteger(t.start) || !Number.isInteger(t.end)) {
        return { valid: false, error: `Target at index ${i} page numbers must be safe integers.` };
      }
      if (t.start < 1) {
        return { valid: false, error: `Target at index ${i} start page (${t.start}) must be >= 1.` };
      }
      if (t.start > t.end) {
        return {
          valid: false,
          error: `Target at index ${i} has inverted page range: start (${t.start}) > end (${t.end}).`,
        };
      }
      if (t.end > totalPages) {
        return {
          valid: false,
          error: `Target at index ${i} page range (${t.start}–${t.end}) exceeds total document pages (${totalPages}).`,
        };
      }
    }

    // Unit number validation
    if (targetType === 'unit' || targetType === 'chapter' || t.unitNumber !== undefined) {
      if (t.unitNumber === undefined) {
        return { valid: false, error: `Target at index ${i} of type unit requires a valid unitNumber.` };
      }
      if (!Number.isInteger(t.unitNumber) || t.unitNumber < 1) {
        return { valid: false, error: `Target at index ${i} unit number must be a positive integer.` };
      }
    }

    // Chunk size validation
    if (targetType === 'chunk' || t.chunkSize !== undefined) {
      const size = t.chunkSize || data.chunkSize;
      if (size === undefined || !Number.isInteger(size) || size < 1) {
        return { valid: false, error: `Target at index ${i} chunk size must be a positive integer >= 1.` };
      }
      if (totalPages !== null && size > totalPages) {
        return {
          valid: false,
          error: `Target at index ${i} chunk size (${size}) exceeds total document pages (${totalPages}).`,
        };
      }
    }

    validatedTargets.push({
      type: (targetType || (t.chunkSize ? 'chunk' : t.unitNumber ? 'unit' : 'range')) as any,
      unitNumber: t.unitNumber,
      start: t.start,
      end: t.end,
      chunkSize: t.chunkSize,
      label: typeof t.label === 'string' ? t.label.slice(0, 100) : undefined,
    });
  }

  // 5. Check for overlapping target ranges when concrete page numbers are provided
  const rangeTargets = validatedTargets.filter(
    (t) => t.start !== undefined && t.end !== undefined
  );
  for (let i = 0; i < rangeTargets.length; i++) {
    for (let j = i + 1; j < rangeTargets.length; j++) {
      const a = rangeTargets[i];
      const b = rangeTargets[j];
      if (a.start! <= b.end! && b.start! <= a.end!) {
        return {
          valid: false,
          error: `Proposed target ranges overlap: (${a.start}–${a.end}) and (${b.start}–${b.end}).`,
        };
      }
    }
  }

  // 6. Top-level chunk size
  let topChunkSize: number | undefined = undefined;
  if (data.chunkSize !== undefined && data.chunkSize !== null) {
    if (!Number.isInteger(data.chunkSize) || data.chunkSize < 1) {
      return { valid: false, error: 'Top-level chunkSize must be a positive integer >= 1.' };
    }
    if (totalPages !== null && data.chunkSize > totalPages) {
      return {
        valid: false,
        error: `Chunk size (${data.chunkSize}) exceeds total document pages (${totalPages}).`,
      };
    }
    topChunkSize = data.chunkSize;
  }

  return {
    valid: true,
    result: {
      success: true,
      confidence: Math.round(data.confidence),
      source: 'nvidia_nemotron',
      mode: data.mode,
      targets: validatedTargets,
      groups: Array.isArray(data.groups) ? data.groups : undefined,
      skipFrontMatter: Boolean(data.skipFrontMatter),
      frontMatterRange:
        data.frontMatterRange && typeof data.frontMatterRange === 'object'
          ? { start: Number(data.frontMatterRange.start) || 1, end: Number(data.frontMatterRange.end) || 1 }
          : undefined,
      chunkSize: topChunkSize,
      explanation:
        typeof data.explanation === 'string' && data.explanation.trim()
          ? data.explanation.trim().slice(0, 500)
          : 'Natural-language instruction proposal generated.',
      warnings: Array.isArray(data.warnings) ? data.warnings : undefined,
      clarificationOptions: Array.isArray(data.clarificationOptions) ? data.clarificationOptions : undefined,
      error: undefined,
      clarificationNeeded: undefined,
    },
  };
}

/**
 * Unicode-aware matching for unit/chapter headings across English, Amharic,
 * Afaan Oromo, and Tigrinya.
 * Handles Ethiopic script (ምዕራፍ, አሃድ, ክፍሊ) without relying on ASCII-only \b word boundaries.
 */
export function matchesUnitHeading(title: string, u: number): boolean {
  if (!title) return false;
  const clean = title.trim();

  // Ethiopic numeral equivalent for 1-20
  const ethiopicNumerals: Record<number, string> = {
    1: '፩', 2: '፪', 3: '፫', 4: '፬', 5: '፭',
    6: '፮', 7: '፯', 8: '፰', 9: '፱', 10: '፲',
    11: '፲፩', 12: '፲፪', 13: '፲፫', 14: '፲፬', 15: '፲፭',
    16: '፲፮', 17: '፲፯', 18: '፲፰', 19: '፲፱', 20: '፳',
  };
  const ethNum = ethiopicNumerals[u];
  const numPattern = ethNum ? `(?:${u}|${ethNum})` : `${u}`;

  // Multilingual keywords: English, Amharic, Afaan Oromo, Tigrinya
  const keywordPattern = '(?:unit|chapter|module|section|ምዕራፍ|አሃድ|boqonnaa|ክፍሊ)';

  // Match keyword followed by separator and the unit number, respecting Unicode character boundaries
  const keywordRegex = new RegExp(
    `(?:^|[^\\p{L}\\p{N}])` + keywordPattern + `(?:[\\s.:\\-_]+|\\s*)` + numPattern + `(?![0-9\\p{N}])`,
    'iu'
  );
  if (keywordRegex.test(clean)) return true;

  // Match leading number prefix: e.g. "1. Introduction", "1: Introduction", "1 - Introduction"
  const prefixRegex = new RegExp(`^(?:` + numPattern + `)[.:\\-\\s]`, 'u');
  if (prefixRegex.test(clean)) return true;

  // Direct identifier matching
  if (clean.toLowerCase() === `unit ${u}` || clean.toLowerCase() === `chapter ${u}`) {
    return true;
  }

  return false;
}

/**
 * Applies a successfully parsed instruction result to the current DetectedPart array.
 * Reconstructs or filters the parts list deterministically without losing metadata.
 * Never invents fabricated unit boundaries when units are missing.
 */
export function applyInstructionToParts(
  parsed: InstructionParseResult,
  currentParts: DetectedPart[],
  totalPages: number,
  originalFileName = 'Document'
): ApplyInstructionResult {
  const baseName = sanitizeFilename(originalFileName.replace(/\.pdf$/i, '')).replace(/\.pdf$/i, '');

  // Case 1: Chunks Mode
  if (parsed.mode === 'chunks' && parsed.chunkSize) {
    const size = parsed.chunkSize;
    const newParts: DetectedPart[] = [];
    let start = 1;
    let partNum = 1;

    while (start <= totalPages) {
      const end = Math.min(start + size - 1, totalPages);
      newParts.push({
        id: `chunk_${partNum}_${start}_${end}`,
        title: `Part ${partNum} (Pages ${start}–${end})`,
        startPage: start,
        endPage: end,
        filename: `${baseName} - Part ${partNum}.pdf`,
        confidence: 'Medium',
        confidenceScore: 70, // Heuristic score for generated equal chunks
        source: 'instruction',
      });
      start = end + 1;
      partNum++;
    }

    return {
      success: true,
      parts: newParts,
      summary: `Document divided into ${newParts.length} parts (${size} pages each).`,
    };
  }

  // Case 2: Specific Units Selection
  if (parsed.mode === 'units' && parsed.targets.length > 0) {
    const targetUnitNums = new Set<number>();
    for (const t of parsed.targets) {
      if (t.unitNumber !== undefined && Number.isInteger(t.unitNumber)) {
        targetUnitNums.add(t.unitNumber);
      }
    }

    if (targetUnitNums.size === 0) {
      return {
        success: false,
        parts: currentParts,
        summary: 'No specific units identified.',
        error: 'No valid unit numbers were specified in the instruction.',
      };
    }

    // Safety: If current document has 0 detected units, never fabricate 20-page blocks!
    if (currentParts.length === 0) {
      return {
        success: false,
        parts: currentParts,
        summary: 'No detected units available in document.',
        error:
          'No units have been detected in this document yet. Please analyze the document first or specify exact page ranges (e.g. "Extract pages 1-20").',
      };
    }

    // Match requested unit numbers against current detected parts using Unicode-aware matching
    const matchedParts: DetectedPart[] = [];
    const matchedUnitNums = new Set<number>();

    for (const u of targetUnitNums) {
      const foundPart = currentParts.find((p) => {
        if (matchesUnitHeading(p.title, u)) {
          return true;
        }
        if (p.originalHeading && matchesUnitHeading(p.originalHeading, u)) {
          return true;
        }
        if (p.id === `unit_${u}` || p.id === `part_${u}`) {
          return true;
        }
        return false;
      });

      if (foundPart) {
        matchedUnitNums.add(u);
        if (!matchedParts.some((mp) => mp.id === foundPart.id)) {
          matchedParts.push(foundPart);
        }
      }
    }

    const missingUnits = Array.from(targetUnitNums).filter((u) => !matchedUnitNums.has(u));

    // If ANY requested unit is missing, return clear clarification/error and preserve original parts
    if (missingUnits.length > 0) {
      const foundList = Array.from(matchedUnitNums);
      return {
        success: false,
        parts: currentParts, // PRESERVE ORIGINAL UNTOUCHED
        summary: `Requested unit${missingUnits.length > 1 ? 's' : ''} not found.`,
        error:
          foundList.length > 0
            ? `Requested Unit ${missingUnits.join(', ')} not found in document. Available matching units: Unit ${foundList.join(', ')}.`
            : `Requested units (${Array.from(targetUnitNums).join(', ')}) were not found in the detected document structure.`,
      };
    }

    // Sort matched parts by startPage order
    matchedParts.sort((a, b) => a.startPage - b.startPage);

    return {
      success: true,
      parts: matchedParts,
      summary: `Filtered to ${matchedParts.length} selected units: ${matchedParts.map((p) => p.title).join(', ')}.`,
    };
  }

  // Case 3: Explicit Page Ranges (Strictly validates start and end; NEVER defaults to 1 or totalPages)
  if (parsed.mode === 'ranges') {
    if (!parsed.targets || parsed.targets.length === 0) {
      return {
        success: false,
        parts: currentParts,
        summary: 'No page ranges specified in instruction.',
        error: 'No target page ranges were specified in the instruction. Preserving original detected units.',
      };
    }

    const rangeParts: DetectedPart[] = [];
    for (let idx = 0; idx < parsed.targets.length; idx++) {
      const t = parsed.targets[idx];

      // Incomplete range check - NEVER fallback to 1 or totalPages!
      if (
        t.start === undefined ||
        t.end === undefined ||
        !Number.isInteger(t.start) ||
        !Number.isInteger(t.end) ||
        t.start < 1 ||
        t.start > t.end ||
        (totalPages > 0 && t.end > totalPages)
      ) {
        return {
          success: false,
          parts: currentParts,
          summary: 'Incomplete or invalid page range rejected.',
          error: `Target range at index ${idx} is incomplete or invalid (start: ${t.start}, end: ${t.end}). Both start and end are strictly required within total pages (${totalPages}). Preserving original detected units.`,
        };
      }

      const start = t.start;
      const end = t.end;
      rangeParts.push({
        id: `range_${idx + 1}_${start}_${end}`,
        title: t.label || `Pages ${start}–${end}`,
        startPage: start,
        endPage: end,
        filename: `${baseName} - Pages ${start}-${end}.pdf`,
        confidence: 'Medium',
        confidenceScore: 75, // Heuristic score for custom ranges
        source: 'instruction',
      });
    }

    return {
      success: true,
      parts: rangeParts,
      summary: `Configured ${rangeParts.length} explicit page range${rangeParts.length > 1 ? 's' : ''}.`,
    };
  }

  // Case 4: Front Matter Exclusion
  if (parsed.skipFrontMatter && parsed.frontMatterRange) {
    const cutoff = parsed.frontMatterRange.end;
    const adjusted = currentParts
      .filter((p) => p.endPage > cutoff)
      .map((p) => ({
        ...p,
        startPage: Math.max(p.startPage, cutoff + 1),
      }));

    if (adjusted.length === 0) {
      return {
        success: false,
        parts: currentParts,
        summary: 'Front-matter exclusion would remove all units.',
        error: `Skipping pages 1–${cutoff} would exclude all detected units in the document.`,
      };
    }

    return {
      success: true,
      parts: adjusted,
      summary: `Excluded front-matter pages 1–${cutoff}. Updated ${adjusted.length} remaining units.`,
    };
  }

  // Case 5: Removal of Pages
  if (parsed.mode === 'remove_pages' && parsed.targets && parsed.targets.length > 0) {
    const removedPages = new Set<number>();
    for (const t of parsed.targets) {
      if (t.start !== undefined && t.end !== undefined) {
        for (let p = t.start; p <= t.end; p++) {
          removedPages.add(p);
        }
      }
    }

    if (removedPages.size === 0) {
      return {
        success: false,
        parts: currentParts,
        summary: 'No valid pages to remove.',
        error: 'No valid page targets were provided for removal.',
      };
    }

    if (totalPages > 0 && removedPages.size >= totalPages) {
      return {
        success: false,
        parts: currentParts,
        summary: 'Cannot remove all pages.',
        error: 'Cannot remove all pages from the document.',
      };
    }

    // If currentParts has detected units, exclude removed pages from parts
    if (currentParts.length > 0) {
      const newParts: DetectedPart[] = [];
      let partCounter = 1;
      for (const part of currentParts) {
        let segStart: number | null = null;
        const segments: Array<{ start: number; end: number }> = [];
        for (let page = part.startPage; page <= part.endPage; page++) {
          if (!removedPages.has(page)) {
            if (segStart === null) segStart = page;
          } else {
            if (segStart !== null) {
              segments.push({ start: segStart, end: page - 1 });
              segStart = null;
            }
          }
        }
        if (segStart !== null) {
          segments.push({ start: segStart, end: part.endPage });
        }

        if (segments.length === 1 && segments[0].start === part.startPage && segments[0].end === part.endPage) {
          newParts.push(part);
        } else {
          segments.forEach((seg, sIdx) => {
            newParts.push({
              id: `${part.id}_seg_${sIdx + 1}`,
              title: segments.length === 1 ? part.title : `${part.title} (Part ${sIdx + 1})`,
              startPage: seg.start,
              endPage: seg.end,
              filename: `${baseName} - Part ${partCounter++}.pdf`,
              confidence: part.confidence,
              confidenceScore: part.confidenceScore,
              source: 'instruction',
            });
          });
        }
      }

      if (newParts.length === 0) {
        return {
          success: false,
          parts: currentParts,
          summary: 'Page removal would empty all detected units.',
          error: 'Removing the specified pages would delete all content in the detected units.',
        };
      }

      return {
        success: true,
        parts: newParts,
        summary: `Removed ${removedPages.size} pages from document. Preserved ${newParts.length} updated parts.`,
      };
    } else {
      // Document has no pre-detected units; build retained contiguous page ranges
      const docTotal = totalPages > 0 ? totalPages : Math.max(...Array.from(removedPages));
      const retainedRanges: Array<{ start: number; end: number }> = [];
      let segStart: number | null = null;
      for (let p = 1; p <= docTotal; p++) {
        if (!removedPages.has(p)) {
          if (segStart === null) segStart = p;
        } else {
          if (segStart !== null) {
            retainedRanges.push({ start: segStart, end: p - 1 });
            segStart = null;
          }
        }
      }
      if (segStart !== null) {
        retainedRanges.push({ start: segStart, end: docTotal });
      }

      const newParts: DetectedPart[] = retainedRanges.map((r, idx) => ({
        id: `retained_${idx + 1}_${r.start}_${r.end}`,
        title: r.start === r.end ? `Page ${r.start}` : `Pages ${r.start}–${r.end}`,
        startPage: r.start,
        endPage: r.end,
        filename: `${baseName} - ${r.start === r.end ? `Page ${r.start}` : `Pages ${r.start}-${r.end}`}.pdf`,
        confidence: 'High',
        confidenceScore: 85,
        source: 'instruction',
      }));

      return {
        success: true,
        parts: newParts,
        summary: `Removed ${removedPages.size} pages from document. Retained ${newParts.length} ranges.`,
      };
    }
  }

  // Case 6: Custom / Mixed Targets (e.g. Unit 1 + Pages 150-180)
  if (parsed.mode === 'custom' && parsed.targets && parsed.targets.length > 0) {
    const combinedParts: DetectedPart[] = [];
    let customPartIdx = 1;

    for (const t of parsed.targets) {
      if (t.type === 'unit' && t.unitNumber !== undefined) {
        const foundPart = currentParts.find(
          (p) =>
            matchesUnitHeading(p.title, t.unitNumber!) ||
            (p.originalHeading && matchesUnitHeading(p.originalHeading, t.unitNumber!)) ||
            p.id === `unit_${t.unitNumber}` ||
            p.id === `part_${t.unitNumber}`
        );
        if (foundPart) {
          if (!combinedParts.some((cp) => cp.id === foundPart.id)) {
            combinedParts.push(foundPart);
          }
        } else if (currentParts.length > 0) {
          return {
            success: false,
            parts: currentParts,
            summary: `Requested unit ${t.unitNumber} not found.`,
            error: `Requested Unit ${t.unitNumber} not found in document parts.`,
          };
        }
      } else if (t.type === 'range' && t.start !== undefined && t.end !== undefined) {
        combinedParts.push({
          id: `custom_range_${customPartIdx++}_${t.start}_${t.end}`,
          title: t.label || `Pages ${t.start}–${t.end}`,
          startPage: t.start,
          endPage: t.end,
          filename: `${baseName} - Pages ${t.start}-${t.end}.pdf`,
          confidence: 'Medium',
          confidenceScore: 75,
          source: 'instruction',
        });
      }
    }

    if (combinedParts.length > 0) {
      combinedParts.sort((a, b) => a.startPage - b.startPage);
      return {
        success: true,
        parts: combinedParts,
        summary: `Configured ${combinedParts.length} parts from compound instruction.`,
      };
    }
  }

  return {
    success: false,
    parts: currentParts,
    summary: 'No changes applied.',
    error: 'The instruction did not yield any changes to the current parts.',
  };
}
