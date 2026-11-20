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
  hasFrontMatter?: boolean;
  frontMatterRange?: { start: number; end: number };
}

export interface InstructionParseResult {
  success: boolean;
  confidence: number; // 0 - 100
  source: 'local_deterministic' | 'nvidia_nemotron';
  mode: InstructionParseMode;
  targets: InstructionTarget[];
  skipFrontMatter?: boolean;
  frontMatterRange?: { start: number; end: number };
  chunkSize?: number;
  explanation: string;
  error?: string;
  clarificationNeeded?: string;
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
  // Pattern 1: Chunking ("Split into 15-page parts", "chunks of 20 pages", "every 10 pages")
  // --------------------------------------------------------------------------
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
  // Pattern 2: Unit / Chapter range ("Extract Chapters 2 through 5", "Units 1 to 4")
  // Multilingual prefixes: unit, chapter, module, ምዕራፍ, አሃድ, boqonnaa, ክፍሊ
  // --------------------------------------------------------------------------
  const unitRangeRegex =
    /(?:extract|cut|keep|get|select|አውጣ|baasi|ኣውጽእ)?\s*(?:units?|chapters?|modules?|ምዕራፍ|አሃድ|boqonnaa|ክፍሊ)\s*([0-9ivxlcdm፩-፳a-zA-Z]+)\s*(?:through|to|thru|until|–|-|እስከ|hanga|ክሳብ)\s*([0-9ivxlcdm፩-፳a-zA-Z]+)(?:\s*(?:extract|cut|keep|get|select|አውጣ|baasi|ኣውጽእ))?/i;
  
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

    for (const tok of rawTokens) {
      const num = normalizeNumber(tok);
      if (num !== null && !parsedUnits.includes(num)) {
        parsedUnits.push(num);
      }
    }

    if (parsedUnits.length > 0) {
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
  const skipMatch = text.match(
    /(?:skip|ignore|exclude|remove)\s+(?:the\s+)?(?:preface|front\s*matter|intro|pages?\s*(\d+)\s*(?:to|–|-)\s*(\d+))/i
  ) || text.match(/(?:skip|ignore|exclude|remove)\s+(?:first\s+)?(\d+)\s*pages?/i);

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

/**
 * Applies a successfully parsed instruction result to the current DetectedPart array.
 * Reconstructs or filters the parts list deterministically without losing metadata.
 */
export function applyInstructionToParts(
  parsed: InstructionParseResult,
  currentParts: DetectedPart[],
  totalPages: number,
  originalFileName = 'Document'
): { parts: DetectedPart[]; summary: string } {
  const baseName = sanitizeFilename(originalFileName.replace(/\.pdf$/i, ''));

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
        confidence: 'High',
        confidenceScore: 98,
        source: 'instruction',
      });
      start = end + 1;
      partNum++;
    }

    return {
      parts: newParts,
      summary: `Document divided into ${newParts.length} parts (${size} pages each).`,
    };
  }

  // Case 2: Specific Units Selection
  if (parsed.mode === 'units' && parsed.targets.length > 0) {
    const targetUnitNums = new Set(
      parsed.targets
        .filter((t) => t.unitNumber !== undefined)
        .map((t) => t.unitNumber!)
    );

    // If currentParts has detected units, match by unit number in title
    const matchedParts = currentParts.filter((p) => {
      // Check if title or originalHeading matches any target unit number
      for (const u of targetUnitNums) {
        const regex = new RegExp(`\\b(unit|chapter|ምዕራፍ|boqonnaa|ክፍሊ)\\s*${u}\\b`, 'i');
        if (regex.test(p.title) || (p.originalHeading && regex.test(p.originalHeading))) {
          return true;
        }
      }
      return false;
    });

    if (matchedParts.length > 0) {
      return {
        parts: matchedParts,
        summary: `Filtered to ${matchedParts.length} selected units: ${matchedParts.map((p) => p.title).join(', ')}.`,
      };
    }

    // Fallback: If currentParts was empty or no match, synthesize unit parts
    const synthesized: DetectedPart[] = parsed.targets.map((t, idx) => ({
      id: `unit_${t.unitNumber || idx + 1}`,
      title: t.label || `Unit ${t.unitNumber || idx + 1}`,
      startPage: t.start || (idx * 20 + 1),
      endPage: t.end || Math.min((idx + 1) * 20, totalPages),
      filename: `${baseName} - ${t.label || `Unit ${t.unitNumber || idx + 1}`}.pdf`,
      confidence: 'Medium',
      confidenceScore: 75,
      source: 'instruction',
    }));

    return {
      parts: synthesized,
      summary: `Created ${synthesized.length} unit partitions from instruction.`,
    };
  }

  // Case 3: Explicit Page Ranges
  if (parsed.mode === 'ranges' && parsed.targets.length > 0) {
    const rangeParts: DetectedPart[] = parsed.targets.map((t, idx) => {
      const start = t.start || 1;
      const end = t.end || totalPages;
      return {
        id: `range_${idx + 1}_${start}_${end}`,
        title: t.label || `Pages ${start}–${end}`,
        startPage: start,
        endPage: end,
        filename: `${baseName} - Pages ${start}-${end}.pdf`,
        confidence: 'High',
        confidenceScore: 98,
        source: 'instruction',
      };
    });

    return {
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

    return {
      parts: adjusted,
      summary: `Excluded front-matter pages 1–${cutoff}. Updated ${adjusted.length} remaining units.`,
    };
  }

  return {
    parts: currentParts,
    summary: 'No changes applied.',
  };
}
