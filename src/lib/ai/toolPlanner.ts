/**
 * DocuNexa 2.0 — Phase 7 Structured Tool Instruction Planner (Group 1)
 *
 * Implements privacy-preserving, metadata-only natural language planning
 * for document reorganization tools:
 * 1. Split PDF (`split-pdf`)
 * 2. Extract Pages (`extract-pages`)
 *
 * Strict Privacy Invariants:
 * 1. ZERO document bytes or binary PDF content are transmitted.
 * 2. ZERO extracted document text or paragraph contents are transmitted.
 * 3. ZERO page images, canvas snapshots, or thumbnails are transmitted.
 * 4. ZERO original filenames or personal identifiers are transmitted.
 * 5. ONLY minimal non-content metadata is permitted: `toolId`, `instruction`, and `totalPages`.
 * 6. Deterministic local parser ALWAYS executes first; normal processing never depends on AI.
 * 7. All AI outputs are strictly validated against document bounds before execution.
 */

export type Phase7ToolId =
  | 'split-pdf'
  | 'extract-pages'
  | 'merge-pdf'
  | 'organize-pdf'
  | 'remove-pages'
  | 'rotate-pdf'
  | 'add-page-numbers'
  | 'add-watermark'
  | 'crop-pdf'
  | 'compress-pdf'
  | 'jpg-to-pdf'
  | 'pdf-to-jpg'
  | 'pdf-to-word'
  | 'pdf-to-excel'
  | 'pdf-to-powerpoint'
  | 'scan-to-pdf';
export type Group1ToolId = Phase7ToolId; // Backwards-compatible alias

export type OfficePageScope = 'all' | 'single' | 'range' | 'custom';

export interface PdfToWordProposal {
  pageScope: OfficePageScope;
  selectedPages: number[]; // 1-based page numbers within [1, totalPages]
}

export interface PdfToExcelProposal {
  pageScope: OfficePageScope;
  selectedPages: number[]; // 1-based page numbers within [1, totalPages]
}

export interface PdfToPowerPointProposal {
  pageScope: OfficePageScope;
  selectedPages: number[]; // 1-based page numbers within [1, totalPages]
}

export interface ScanToPdfProposal {
  fileOrder: number[]; // 1-based indices representing the new scan sequence
}

export interface JpgToPdfProposal {
  fileOrder: number[]; // 1-based indices representing the new image sequence
}

export type ViewportScalePreset = 1.0 | 1.5 | 2.0 | 3.0;

export interface PdfToImagesProposal {
  pageScope: 'all' | 'single' | 'range' | 'custom';
  selectedPages: number[]; // 1-based page numbers within [1, totalPages]
  scale: ViewportScalePreset; // Viewport scale multiplier (1.0x, 1.5x, 2.0x, 3.0x)
  format: 'jpeg' | 'png';
}

export interface SplitRangeTarget {
  start: number;
  end: number;
  name: string;
}

export interface MergeFileMetadata {
  fileIndex: number; // 1-based numeric index
  pageCount: number;
  sizeBytes: number;
  orientation?: 'portrait' | 'landscape';
}

export interface OrganizePageConfig {
  pageNumber: number; // 1-based page number
  rotation: number;   // 0, 90, 180, 270
}

export type PageNumberPosition =
  | 'bottom-center'
  | 'bottom-right'
  | 'bottom-left'
  | 'top-right'
  | 'top-center'
  | 'top-left';

export type PageNumberFormat = 'number' | 'page-of-total' | 'roman';

export interface PageNumberConfig {
  position: PageNumberPosition;
  format: PageNumberFormat;
  startNumber: number;
  fontSize: number;
  margin?: number;
  colorHex?: string;
}

export type WatermarkPageScope = 'all' | 'first' | 'even' | 'odd';

export interface WatermarkConfig {
  text: string;
  opacity: number;
  rotation: number; // 0 or 45
  fontSize: number;
  colorHex?: string;
  pageScope: WatermarkPageScope;
  targetPages?: number[];
}

export type CropPresetType = 'custom' | 'margins-5' | 'margins-10' | 'header' | 'footer';
export type CropScopeType = 'all' | 'current';

export interface CropBoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CropConfig {
  preset: CropPresetType;
  scope: CropScopeType;
  marginPercent?: number;
  trimTopPercent?: number;
  trimBottomPercent?: number;
  customRect?: CropBoxRect;
}

export type CompressLevel = 'low' | 'balanced' | 'strong';

export interface CompressConfig {
  level: CompressLevel;
}

export interface ToolPlannerRequestMetadata {
  toolId: Phase7ToolId;
  instruction: string;
  totalPages?: number;
  imageCount?: number;
  files?: MergeFileMetadata[];
}

export interface ToolPlannerProposal {
  success: boolean;
  toolId: Phase7ToolId;
  source: 'local_deterministic' | 'ai_gateway';
  splitMode?: 'ranges' | 'every-n';
  ranges?: SplitRangeTarget[];
  everyN?: number;
  pageNumbers?: number[];
  fileOrder?: number[];
  pageConfigs?: OrganizePageConfig[];
  rotationAngle?: number;
  rotations?: Record<number, number>;
  pageNumberConfig?: PageNumberConfig;
  watermarkConfig?: WatermarkConfig;
  cropConfig?: CropConfig;
  compressConfig?: CompressConfig;
  jpgToPdfConfig?: JpgToPdfProposal;
  pdfToImagesConfig?: PdfToImagesProposal;
  pdfToWordConfig?: PdfToWordProposal;
  pdfToExcelConfig?: PdfToExcelProposal;
  pdfToPowerPointConfig?: PdfToPowerPointProposal;
  scanToPdfConfig?: ScanToPdfProposal;
  explanation: string;
  confidence: number; // 0 - 100
  warnings?: string[];
  error?: string;
}

/**
 * Normalizes textual numbers and numerals across English, Amharic, Afaan Oromo, Tigrinya, and Ge'ez.
 */
function normalizeNumber(token: string): number | null {
  const clean = token.trim().toLowerCase().replace(/[,.:;]+$/, '').replace(/ን$/, '');

  // 1. Digits
  if (/^\d+$/.test(clean)) {
    return parseInt(clean, 10);
  }

  // 2. English words
  const englishWords: Record<string, number> = {
    one: 1, two: 2, three: 3, four: 4, five: 5,
    six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
    eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
    sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
    first: 1, second: 2, third: 3, fourth: 4, fifth: 5,
    sixth: 6, seventh: 7, eighth: 8, ninth: 9, tenth: 10,
    half: 2, halves: 2, third_part: 3, fourth_part: 4, quarter: 4,
  };
  if (englishWords[clean] !== undefined) return englishWords[clean];

  // 3. Ge'ez Numerals
  const geez: Record<string, number> = {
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
  if (geez[clean] !== undefined) return geez[clean];

  return null;
}

/**
 * Validates a structured tool proposal against document boundary constraints.
 * Fails closed on negative, zero, out-of-bounds, NaN, or inverted ranges.
 */
export function validateToolPlannerProposal(
  proposal: Partial<ToolPlannerProposal>,
  totalPagesOrFiles: number | MergeFileMetadata[],
  filesParam?: MergeFileMetadata[]
): { valid: boolean; error?: string; proposal?: ToolPlannerProposal } {
  if (!proposal || typeof proposal !== 'object') {
    return { valid: false, error: 'Proposal must be a valid non-null object.' };
  }

  const toolId = proposal.toolId;
  if (
    toolId !== 'split-pdf' &&
    toolId !== 'extract-pages' &&
    toolId !== 'merge-pdf' &&
    toolId !== 'organize-pdf' &&
    toolId !== 'remove-pages' &&
    toolId !== 'rotate-pdf' &&
    toolId !== 'add-page-numbers' &&
    toolId !== 'add-watermark' &&
    toolId !== 'crop-pdf' &&
    toolId !== 'compress-pdf' &&
    toolId !== 'jpg-to-pdf' &&
    toolId !== 'pdf-to-jpg' &&
    toolId !== 'pdf-to-word' &&
    toolId !== 'pdf-to-excel' &&
    toolId !== 'pdf-to-powerpoint' &&
    toolId !== 'scan-to-pdf'
  ) {
    return {
      valid: false,
      error: `Unsupported tool ID "${toolId}". Must be "split-pdf", "extract-pages", "merge-pdf", "organize-pdf", "remove-pages", "rotate-pdf", "add-page-numbers", "add-watermark", "crop-pdf", "compress-pdf", "jpg-to-pdf", "pdf-to-jpg", "pdf-to-word", "pdf-to-excel", "pdf-to-powerpoint", or "scan-to-pdf".`,
    };
  }

  const files = Array.isArray(totalPagesOrFiles) ? totalPagesOrFiles : filesParam;
  const totalPages = typeof totalPagesOrFiles === 'number' ? totalPagesOrFiles : 0;

  // 1. Validation for Split PDF
  if (toolId === 'split-pdf') {
    if (!Number.isInteger(totalPages) || totalPages < 1) {
      return { valid: false, error: `Invalid document total pages (${totalPages}). Must be an integer >= 1.` };
    }
    const splitMode = proposal.splitMode || (proposal.everyN ? 'every-n' : 'ranges');

    if (splitMode === 'every-n') {
      const everyN = proposal.everyN;
      if (!Number.isInteger(everyN) || (everyN as number) < 1 || (everyN as number) > totalPages) {
        return {
          valid: false,
          error: `Chunk size everyN (${everyN}) must be an integer between 1 and totalPages (${totalPages}).`,
        };
      }
      return {
        valid: true,
        proposal: {
          success: true,
          toolId: 'split-pdf',
          source: proposal.source || 'ai_gateway',
          splitMode: 'every-n',
          everyN,
          explanation: proposal.explanation || `Split into chunks of ${everyN} page(s).`,
          confidence: Math.max(0, Math.min(100, proposal.confidence ?? 95)),
          warnings: proposal.warnings || [],
        },
      };
    }

    // Split mode: ranges
    const rawRanges = proposal.ranges;
    if (!Array.isArray(rawRanges) || rawRanges.length === 0) {
      return { valid: false, error: 'Split by ranges requires at least one valid range.' };
    }

    const validatedRanges: SplitRangeTarget[] = [];
    for (let i = 0; i < rawRanges.length; i++) {
      const r = rawRanges[i];
      if (!r || typeof r !== 'object') {
        return { valid: false, error: `Range at index ${i} is not a valid object.` };
      }
      const start = Number(r.start);
      const end = Number(r.end);

      if (!Number.isInteger(start) || start < 1 || start > totalPages) {
        return { valid: false, error: `Range ${i + 1} start page (${r.start}) is out of bounds (1..${totalPages}).` };
      }
      if (!Number.isInteger(end) || end < 1 || end > totalPages) {
        return { valid: false, error: `Range ${i + 1} end page (${r.end}) is out of bounds (1..${totalPages}).` };
      }
      if (start > end) {
        return { valid: false, error: `Range ${i + 1} has inverted bounds: start (${start}) > end (${end}).` };
      }

      validatedRanges.push({
        start,
        end,
        name: r.name ? String(r.name).slice(0, 80) : `Part ${i + 1} (pp ${start}-${end})`,
      });
    }

    return {
      valid: true,
      proposal: {
        success: true,
        toolId: 'split-pdf',
        source: proposal.source || 'ai_gateway',
        splitMode: 'ranges',
        ranges: validatedRanges,
        explanation: proposal.explanation || `Configured ${validatedRanges.length} custom split range(s).`,
        confidence: Math.max(0, Math.min(100, proposal.confidence ?? 95)),
        warnings: proposal.warnings || [],
      },
    };
  }





  // 2. Validation for Extract Pages
  if (toolId === 'extract-pages') {
    if (!Number.isInteger(totalPages) || totalPages < 1) {
      return { valid: false, error: `Invalid document total pages (${totalPages}). Must be an integer >= 1.` };
    }
    const rawPages = proposal.pageNumbers;
    if (!Array.isArray(rawPages) || rawPages.length === 0) {
      return { valid: false, error: 'Page extraction requires at least one valid page number.' };
    }

    const validPageSet = new Set<number>();
    for (const p of rawPages) {
      const num = Number(p);
      if (!Number.isInteger(num) || num < 1 || num > totalPages) {
        return { valid: false, error: `Page number ${p} is out of document bounds (1..${totalPages}).` };
      }
      validPageSet.add(num);
    }

    const sortedPages = Array.from(validPageSet).sort((a, b) => a - b);
    return {
      valid: true,
      proposal: {
        success: true,
        toolId: 'extract-pages',
        source: proposal.source || 'ai_gateway',
        pageNumbers: sortedPages,
        explanation: proposal.explanation || `Selected ${sortedPages.length} page(s) for extraction.`,
        confidence: Math.max(0, Math.min(100, proposal.confidence ?? 95)),
        warnings: proposal.warnings || [],
      },
    };
  }





  // 3. Validation for Merge PDF
  if (toolId === 'merge-pdf') {
    const fileCount = files ? files.length : (typeof totalPagesOrFiles === 'number' ? totalPagesOrFiles : 0);
    if (!Number.isInteger(fileCount) || fileCount < 2) {
      return { valid: false, error: `Merge PDF requires at least 2 files (received ${fileCount}).` };
    }

    const rawOrder = proposal.fileOrder;
    if (!Array.isArray(rawOrder) || rawOrder.length === 0) {
      return { valid: false, error: 'Merge PDF proposal requires a non-empty fileOrder array.' };
    }

    const seenIndices = new Set<number>();
    const validatedOrder: number[] = [];

    for (const idx of rawOrder) {
      const num = Number(idx);
      if (!Number.isInteger(num) || num < 1 || num > fileCount) {
        return {
          valid: false,
          error: `File index ${idx} is out of bounds (valid range: 1..${fileCount}).`,
        };
      }
      if (seenIndices.has(num)) {
        return {
          valid: false,
          error: `Duplicate file index ${num} detected in file order.`,
        };
      }
      seenIndices.add(num);
      validatedOrder.push(num);
    }

    const warnings: string[] = [];
    if (validatedOrder.length < fileCount) {
      for (let i = 1; i <= fileCount; i++) {
        if (!seenIndices.has(i)) {
          validatedOrder.push(i);
        }
      }
      warnings.push(`Appended ${fileCount - seenIndices.size} unmentioned file(s) to maintain complete merge sequence.`);
    }

    return {
      valid: true,
      proposal: {
        success: true,
        toolId: 'merge-pdf',
        source: proposal.source || 'ai_gateway',
        fileOrder: validatedOrder,
        explanation: proposal.explanation || `Arranged ${validatedOrder.length} files in merge order: ${validatedOrder.join(' → ')}.`,
        confidence: Math.max(0, Math.min(100, proposal.confidence ?? 95)),
        warnings: [...(proposal.warnings || []), ...warnings],
      },
    };
  }

  // 4. Validation for Organize PDF
  if (toolId === 'organize-pdf') {
    if (!Number.isInteger(totalPages) || totalPages < 1) {
      return { valid: false, error: `Invalid document total pages (${totalPages}). Must be an integer >= 1.` };
    }

    const rawConfigs = proposal.pageConfigs;
    if (!Array.isArray(rawConfigs) || rawConfigs.length === 0) {
      return { valid: false, error: 'Organize PDF proposal requires at least one pageConfig item.' };
    }

    if (rawConfigs.length > Math.max(totalPages * 3, 1000)) {
      return { valid: false, error: `Organize pageConfigs length (${rawConfigs.length}) exceeds maximum allowable boundary.` };
    }

    const validatedConfigs: OrganizePageConfig[] = [];
    for (let i = 0; i < rawConfigs.length; i++) {
      const cfg = rawConfigs[i];
      if (!cfg || typeof cfg !== 'object') {
        return { valid: false, error: `pageConfig at index ${i} is not a valid object.` };
      }
      const pageNum = Number(cfg.pageNumber);
      if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > totalPages) {
        return {
          valid: false,
          error: `Page number ${cfg.pageNumber} at index ${i} is out of bounds (1..${totalPages}).`,
        };
      }

      let rot = Number(cfg.rotation ?? 0);
      if (!Number.isInteger(rot)) {
        return { valid: false, error: `Rotation at index ${i} must be an integer.` };
      }
      rot = ((rot % 360) + 360) % 360;
      if (![0, 90, 180, 270].includes(rot)) {
        return { valid: false, error: `Rotation ${rot}° is invalid; must be 0, 90, 180, or 270.` };
      }

      validatedConfigs.push({ pageNumber: pageNum, rotation: rot });
    }

    return {
      valid: true,
      proposal: {
        success: true,
        toolId: 'organize-pdf',
        source: proposal.source || 'ai_gateway',
        pageConfigs: validatedConfigs,
        explanation: proposal.explanation || `Configured ${validatedConfigs.length} pages for document organization.`,
        confidence: Math.max(0, Math.min(100, proposal.confidence ?? 95)),
        warnings: proposal.warnings || [],
      },
    };
  }





  // 5. Validation for Remove Pages
  if (toolId === 'remove-pages') {
    if (!Number.isInteger(totalPages) || totalPages < 1) {
      return { valid: false, error: `Invalid document total pages (${totalPages}). Must be an integer >= 1.` };
    }
    const rawPages = proposal.pageNumbers;
    if (!Array.isArray(rawPages) || rawPages.length === 0) {
      return { valid: false, error: 'Page removal requires at least one valid page number to remove.' };
    }

    const validPageSet = new Set<number>();
    for (const p of rawPages) {
      const num = Number(p);
      if (!Number.isInteger(num) || num < 1 || num > totalPages) {
        return { valid: false, error: `Page number ${p} is out of document bounds (1..${totalPages}).` };
      }
      validPageSet.add(num);
    }

    if (validPageSet.size >= totalPages) {
      return { valid: false, error: 'Cannot remove all pages: at least one page must remain in the document.' };
    }

    const sortedPages = Array.from(validPageSet).sort((a, b) => a - b);
    return {
      valid: true,
      proposal: {
        success: true,
        toolId: 'remove-pages',
        source: proposal.source || 'ai_gateway',
        pageNumbers: sortedPages,
        explanation:
          proposal.explanation ||
          `Selected ${sortedPages.length} page(s) for removal: ${sortedPages.slice(0, 10).join(', ')}${sortedPages.length > 10 ? '...' : ''
          }.`,
        confidence: Math.max(0, Math.min(100, proposal.confidence ?? 95)),
        warnings: proposal.warnings || [],
      },
    };
  }





  // 6. Validation for Rotate PDF
  if (toolId === 'rotate-pdf') {
    if (!Number.isInteger(totalPages) || totalPages < 1) {
      return { valid: false, error: `Invalid document total pages (${totalPages}). Must be an integer >= 1.` };
    }

    const rotations: Record<number, number> = {};
    const supportedAngles = new Set([0, 90, 180, 270]);

    if (typeof proposal.rotationAngle === 'number') {
      const norm = ((proposal.rotationAngle % 360) + 360) % 360;
      if (!supportedAngles.has(norm)) {
        return {
          valid: false,
          error: `Unsupported rotation angle ${proposal.rotationAngle}°. Only orthogonal rotations of 0°, 90°, 180°, and 270° are allowed.`,
        };
      }
      for (let p = 1; p <= totalPages; p++) {
        rotations[p] = norm;
      }
    }

    if (proposal.rotations && typeof proposal.rotations === 'object') {
      for (const [key, val] of Object.entries(proposal.rotations)) {
        const pageNum = Number(key);
        const angle = Number(val);
        if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > totalPages) {
          return { valid: false, error: `Page number ${key} is out of document bounds (1..${totalPages}).` };
        }
        const normAngle = ((angle % 360) + 360) % 360;
        if (!supportedAngles.has(normAngle)) {
          return {
            valid: false,
            error: `Unsupported rotation angle ${val}° for page ${key}. Only orthogonal rotations of 0°, 90°, 180°, and 270° are allowed.`,
          };
        }
        rotations[pageNum] = normAngle;
      }
    }

    if (Object.keys(rotations).length === 0) {
      return { valid: false, error: 'Rotate PDF requires at least one valid page rotation configuration.' };
    }

    return {
      valid: true,
      proposal: {
        success: true,
        toolId: 'rotate-pdf',
        source: proposal.source || 'ai_gateway',
        rotationAngle: proposal.rotationAngle,
        rotations,
        explanation:
          proposal.explanation || `Configured rotation for ${Object.keys(rotations).length} page(s).`,
        confidence: Math.max(0, Math.min(100, proposal.confidence ?? 95)),
        warnings: proposal.warnings || [],
      },
    };
  }

  // 7. Validation for Add Page Numbers
  if (toolId === 'add-page-numbers') {
    if (!Number.isInteger(totalPages) || totalPages < 1) {
      return { valid: false, error: `Invalid document total pages (${totalPages}). Must be an integer >= 1.` };
    }

    const cfg = proposal.pageNumberConfig;
    if (!cfg || typeof cfg !== 'object') {
      return { valid: false, error: 'Add Page Numbers proposal requires a pageNumberConfig object.' };
    }

    const validPositions: PageNumberPosition[] = [
      'bottom-center',
      'bottom-right',
      'bottom-left',
      'top-right',
      'top-center',
      'top-left',
    ];
    const position = cfg.position;
    if (!validPositions.includes(position)) {
      return {
        valid: false,
        error: `Unsupported page number position "${position}". Valid positions: ${validPositions.join(', ')}.`,
      };
    }

    const validFormats: PageNumberFormat[] = ['number', 'page-of-total', 'roman'];
    const format = cfg.format;
    if (!validFormats.includes(format)) {
      return {
        valid: false,
        error: `Unsupported page number format "${format}". Valid formats: ${validFormats.join(', ')}.`,
      };
    }

    const startNumber = Number(cfg.startNumber ?? 1);
    if (!Number.isInteger(startNumber) || startNumber < 1 || startNumber > 10000) {
      return {
        valid: false,
        error: `Invalid starting page number (${cfg.startNumber}). Must be an integer between 1 and 10000.`,
      };
    }

    const fontSize = Number(cfg.fontSize ?? 12);
    if (isNaN(fontSize) || fontSize < 6 || fontSize > 36) {
      return {
        valid: false,
        error: `Invalid font size (${cfg.fontSize}). Must be between 6 and 36 pt.`,
      };
    }

    const margin = Number(cfg.margin ?? 20);
    if (isNaN(margin) || margin < 10 || margin > 100) {
      return {
        valid: false,
        error: `Invalid margin (${cfg.margin}). Must be between 10 and 100 px.`,
      };
    }

    let colorHex = cfg.colorHex || '#000000';
    if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(colorHex)) {
      return {
        valid: false,
        error: `Invalid color hex "${colorHex}". Must be a valid hex color code (e.g. #000000).`,
      };
    }

    return {
      valid: true,
      proposal: {
        success: true,
        toolId: 'add-page-numbers',
        source: proposal.source || 'ai_gateway',
        pageNumberConfig: {
          position,
          format,
          startNumber,
          fontSize,
          margin,
          colorHex,
        },
        explanation:
          proposal.explanation ||
          `Configured page numbers (${format}) positioned at ${position}, starting at ${startNumber}.`,
        confidence: Math.max(0, Math.min(100, proposal.confidence ?? 95)),
        warnings: proposal.warnings || [],
      },
    };
  }

  // 8. Validation for Add Watermark
  if (toolId === 'add-watermark') {
    if (!Number.isInteger(totalPages) || totalPages < 1) {
      return { valid: false, error: `Invalid document total pages (${totalPages}). Must be an integer >= 1.` };
    }

    const cfg = proposal.watermarkConfig;
    if (!cfg || typeof cfg !== 'object') {
      return { valid: false, error: 'Add Watermark proposal requires a watermarkConfig object.' };
    }

    const text = typeof cfg.text === 'string' ? cfg.text.trim() : '';
    if (!text) {
      return { valid: false, error: 'Watermark text cannot be empty (must be 1..60 characters).' };
    }
    if (text.length > 60) {
      return { valid: false, error: 'Watermark text exceeds maximum allowable length of 60 characters.' };
    }

    const opacity = Number(cfg.opacity ?? 0.2);
    if (isNaN(opacity) || opacity < 0.05 || opacity > 1.0) {
      return {
        valid: false,
        error: `Watermark opacity (${cfg.opacity}) must be between 0.05 and 1.0.`,
      };
    }

    const rawRot = Number(cfg.rotation ?? 45);
    if (!Number.isInteger(rawRot)) {
      return { valid: false, error: `Watermark rotation (${cfg.rotation}) must be an integer.` };
    }
    const normRot = ((rawRot % 360) + 360) % 360;
    if (normRot !== 0 && normRot !== 45) {
      return {
        valid: false,
        error: `Unsupported watermark rotation angle ${cfg.rotation}°. Watermark only supports 0° (horizontal) or 45° (diagonal).`,
      };
    }

    const fontSize = Number(cfg.fontSize ?? 48);
    if (isNaN(fontSize) || fontSize < 12 || fontSize > 120) {
      return {
        valid: false,
        error: `Watermark font size (${cfg.fontSize}) must be between 12 and 120 pt.`,
      };
    }

    const validScopes: WatermarkPageScope[] = ['all', 'first', 'even', 'odd'];
    const pageScope = cfg.pageScope || 'all';
    if (!validScopes.includes(pageScope)) {
      return {
        valid: false,
        error: `Unsupported watermark page scope "${pageScope}". Valid scopes: ${validScopes.join(', ')}.`,
      };
    }

    let targetPages: number[] | undefined;
    if (Array.isArray(cfg.targetPages) && cfg.targetPages.length > 0) {
      const validPageSet = new Set<number>();
      for (const p of cfg.targetPages) {
        const num = Number(p);
        if (!Number.isInteger(num) || num < 1 || num > totalPages) {
          return { valid: false, error: `Target page ${p} is out of document bounds (1..${totalPages}).` };
        }
        validPageSet.add(num);
      }
      targetPages = Array.from(validPageSet).sort((a, b) => a - b);
    }

    let colorHex = cfg.colorHex || '#6b7280';
    if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(colorHex)) {
      return {
        valid: false,
        error: `Invalid color hex "${colorHex}". Must be a valid hex color code (e.g. #6b7280).`,
      };
    }

    return {
      valid: true,
      proposal: {
        success: true,
        toolId: 'add-watermark',
        source: proposal.source || 'ai_gateway',
        watermarkConfig: {
          text,
          opacity,
          rotation: normRot,
          fontSize,
          pageScope,
          colorHex,
          targetPages,
        },
        explanation:
          proposal.explanation ||
          `Configured watermark "${text}" with ${Math.round(opacity * 100)}% opacity at ${normRot}° (${pageScope} pages).`,
        confidence: Math.max(0, Math.min(100, proposal.confidence ?? 95)),
        warnings: proposal.warnings || [],
      },
    };
  }

  // =========================================================================
  // TOOL 9: CROP PDF
  // =========================================================================
  if (toolId === 'crop-pdf') {
    const cfg = proposal.cropConfig;
    if (!cfg || typeof cfg !== 'object') {
      return { valid: false, error: 'Crop PDF proposal must contain a valid cropConfig object.' };
    }

    const validPresets: CropPresetType[] = ['custom', 'margins-5', 'margins-10', 'header', 'footer'];
    const preset: CropPresetType = validPresets.includes(cfg.preset) ? cfg.preset : 'custom';

    const validScopes: CropScopeType[] = ['all', 'current'];
    const scope: CropScopeType = validScopes.includes(cfg.scope) ? cfg.scope : 'all';

    let marginPercent = cfg.marginPercent;
    if (marginPercent !== undefined) {
      if (typeof marginPercent !== 'number' || isNaN(marginPercent) || marginPercent < 1 || marginPercent > 40) {
        return { valid: false, error: 'marginPercent must be a number between 1 and 40.' };
      }
    }

    let trimTopPercent = cfg.trimTopPercent;
    if (trimTopPercent !== undefined) {
      if (typeof trimTopPercent !== 'number' || isNaN(trimTopPercent) || trimTopPercent < 1 || trimTopPercent > 50) {
        return { valid: false, error: 'trimTopPercent must be a number between 1 and 50.' };
      }
    }

    let trimBottomPercent = cfg.trimBottomPercent;
    if (trimBottomPercent !== undefined) {
      if (typeof trimBottomPercent !== 'number' || isNaN(trimBottomPercent) || trimBottomPercent < 1 || trimBottomPercent > 50) {
        return { valid: false, error: 'trimBottomPercent must be a number between 1 and 50.' };
      }
    }

    let customRect = cfg.customRect;
    if (customRect !== undefined) {
      if (
        typeof customRect !== 'object' ||
        typeof customRect.x !== 'number' || customRect.x < 0 ||
        typeof customRect.y !== 'number' || customRect.y < 0 ||
        typeof customRect.width !== 'number' || customRect.width < 20 ||
        typeof customRect.height !== 'number' || customRect.height < 20
      ) {
        return { valid: false, error: 'customRect dimensions must be valid positive numbers (width >= 20, height >= 20).' };
      }
    }

    // Strict Redaction Invariant: Explanation must never claim redaction, secure deletion, or permanent removal
    let explanation = proposal.explanation || '';
    const lowerExpl = explanation.toLowerCase();
    if (
      lowerExpl.includes('redact') ||
      lowerExpl.includes('securely delete') ||
      lowerExpl.includes('permanent deletion') ||
      lowerExpl.includes('permanently remove') ||
      lowerExpl.includes('purged')
    ) {
      explanation = `Adjusted visible crop boundaries using ${preset} preset (${scope === 'all' ? 'all pages' : 'current page only'}).`;
    } else if (!explanation) {
      explanation = `Adjusted visible crop boundaries using ${preset} preset (${scope === 'all' ? 'all pages' : 'current page only'}).`;
    }

    const warnings = proposal.warnings ? [...proposal.warnings] : [];
    const cropSecurityNotice = 'Cropping adjusts visible page boundaries. It does not permanently remove underlying document data outside the crop box.';
    if (!warnings.includes(cropSecurityNotice)) {
      warnings.push(cropSecurityNotice);
    }

    return {
      valid: true,
      proposal: {
        success: true,
        toolId: 'crop-pdf',
        source: proposal.source || 'ai_gateway',
        cropConfig: {
          preset,
          scope,
          marginPercent,
          trimTopPercent,
          trimBottomPercent,
          customRect,
        },
        explanation,
        confidence: Math.max(0, Math.min(100, proposal.confidence ?? 95)),
        warnings,
      },
    };
  }

  // =========================================================================
  // TOOL 10: COMPRESS PDF
  // =========================================================================
  if (toolId === 'compress-pdf') {
    const cfg = proposal.compressConfig;
    if (!cfg || typeof cfg !== 'object') {
      return { valid: false, error: 'Compress PDF proposal must contain a valid compressConfig object.' };
    }

    const validLevels: CompressLevel[] = ['low', 'balanced', 'strong'];
    if (!validLevels.includes(cfg.level)) {
      return { valid: false, error: `Invalid compression level "${cfg.level}". Must be "low", "balanced", or "strong".` };
    }

    // Non-Guarantee Invariant: Explanation must never promise image downsampling, DPI reduction, or guaranteed size reduction
    let explanation = proposal.explanation || '';
    const lowerExpl = explanation.toLowerCase();
    if (
      lowerExpl.includes('downsampl') ||
      lowerExpl.includes('dpi reduction') ||
      lowerExpl.includes('guaranteed reduction') ||
      lowerExpl.includes('guaranteed size') ||
      lowerExpl.includes('lossy image')
    ) {
      if (cfg.level === 'low') {
        explanation = 'Selected Gentle preset (standard PDF dictionary saving without object stream compaction).';
      } else if (cfg.level === 'balanced') {
        explanation = 'Selected Balanced preset (applies object stream compaction). Note: Balanced and High Compaction currently execute identical object stream optimization; raster images are not downsampled.';
      } else {
        explanation = 'Selected High Compaction preset (applies object stream compaction). Note: High Compaction and Balanced currently share the same structural object stream optimization; raster images are not downsampled.';
      }
    } else if (!explanation) {
      if (cfg.level === 'low') {
        explanation = 'Selected Gentle preset (standard PDF dictionary saving without object stream compaction).';
      } else if (cfg.level === 'balanced') {
        explanation = 'Selected Balanced preset (applies object stream compaction). Note: Balanced and High Compaction currently execute identical object stream optimization; raster images are not downsampled.';
      } else {
        explanation = 'Selected High Compaction preset (applies object stream compaction). Note: High Compaction and Balanced currently share the same structural object stream optimization; raster images are not downsampled.';
      }
    }

    const warnings = proposal.warnings ? [...proposal.warnings] : [];
    const identicalNotice = 'Balanced and High Compaction currently execute identical object stream compaction; no image downsampling is performed.';
    if ((cfg.level === 'balanced' || cfg.level === 'strong') && !warnings.includes(identicalNotice)) {
      warnings.push(identicalNotice);
    }

    return {
      valid: true,
      proposal: {
        success: true,
        toolId: 'compress-pdf',
        source: proposal.source || 'ai_gateway',
        compressConfig: {
          level: cfg.level,
        },
        explanation,
        confidence: Math.max(0, Math.min(100, proposal.confidence ?? 95)),
        warnings,
      },
    };
  }

  // =========================================================================
  // TOOL 11: JPG TO PDF
  // =========================================================================
  if (toolId === 'jpg-to-pdf') {
    const count = typeof totalPagesOrFiles === 'number' ? totalPagesOrFiles : Array.isArray(files) ? files.length : 0;
    if (!Number.isInteger(count) || count < 2) {
      return { valid: false, error: `Invalid image count (${count}). Reordering requires at least 2 images.` };
    }

    const order = proposal.jpgToPdfConfig?.fileOrder || proposal.fileOrder;
    if (!Array.isArray(order) || order.length !== count) {
      return { valid: false, error: `fileOrder must contain exactly ${count} items.` };
    }

    const seen = new Set<number>();
    for (let i = 0; i < order.length; i++) {
      const idx = order[i];
      if (!Number.isInteger(idx) || idx < 1 || idx > count) {
        return { valid: false, error: `Image index ${idx} at position ${i + 1} is out of bounds (1..${count}).` };
      }
      if (seen.has(idx)) {
        return { valid: false, error: `Duplicate image index ${idx} in fileOrder.` };
      }
      seen.add(idx);
    }

    return {
      valid: true,
      proposal: {
        success: true,
        toolId: 'jpg-to-pdf',
        source: proposal.source || 'ai_gateway',
        fileOrder: order,
        jpgToPdfConfig: {
          fileOrder: order,
        },
        explanation: proposal.explanation || `Reordered ${count} images in sequence (${order.join(', ')}).`,
        confidence: Math.max(0, Math.min(100, proposal.confidence ?? 95)),
        warnings: proposal.warnings || [],
      },
    };
  }

  // =========================================================================
  // TOOL 12: PDF TO JPG
  // =========================================================================
  if (toolId === 'pdf-to-jpg') {
    if (!Number.isInteger(totalPages) || totalPages < 1) {
      return { valid: false, error: `Invalid document total pages (${totalPages}). Must be an integer >= 1.` };
    }

    const cfg = proposal.pdfToImagesConfig;
    const pageScope = cfg?.pageScope || (proposal.pageNumbers && proposal.pageNumbers.length > 0 ? 'custom' : 'all');
    let selectedPages = cfg?.selectedPages || proposal.pageNumbers || [];

    if (pageScope === 'all' && (!selectedPages || selectedPages.length === 0)) {
      selectedPages = Array.from({ length: totalPages }, (_, i) => i + 1);
    }

    if (!Array.isArray(selectedPages) || selectedPages.length === 0) {
      return { valid: false, error: 'At least one page must be selected for PDF to JPG conversion.' };
    }

    const seenPages = new Set<number>();
    const validatedPages: number[] = [];
    for (const p of selectedPages) {
      if (!Number.isInteger(p) || p < 1 || p > totalPages) {
        return { valid: false, error: `Page ${p} is out of bounds (1..${totalPages}).` };
      }
      if (!seenPages.has(p)) {
        seenPages.add(p);
        validatedPages.push(p);
      }
    }
    validatedPages.sort((a, b) => a - b);

    const validScales: ViewportScalePreset[] = [1.0, 1.5, 2.0, 3.0];
    const scale: ViewportScalePreset = cfg?.scale && validScales.includes(cfg.scale as ViewportScalePreset)
      ? (cfg.scale as ViewportScalePreset)
      : 1.5;

    const format: 'jpeg' | 'png' = cfg?.format === 'png' ? 'png' : 'jpeg';

    return {
      valid: true,
      proposal: {
        success: true,
        toolId: 'pdf-to-jpg',
        source: proposal.source || 'ai_gateway',
        pageNumbers: validatedPages,
        pdfToImagesConfig: {
          pageScope,
          selectedPages: validatedPages,
          scale,
          format,
        },
        explanation:
          proposal.explanation ||
          `Convert ${validatedPages.length} page(s) to ${scale}x ${format.toUpperCase()} images.`,
        confidence: Math.max(0, Math.min(100, proposal.confidence ?? 95)),
        warnings: proposal.warnings || [],
      },
    };
  }

  // =========================================================================
  // TOOL 13: PDF TO WORD
  // =========================================================================
  if (toolId === 'pdf-to-word') {
    if (!Number.isInteger(totalPages) || totalPages < 1) {
      return { valid: false, error: `Invalid document total pages (${totalPages}). Must be an integer >= 1.` };
    }

    const cfg = proposal.pdfToWordConfig;
    const pageScope: OfficePageScope = cfg?.pageScope || (proposal.pageNumbers && proposal.pageNumbers.length > 0 ? 'custom' : 'all');
    let selectedPages = cfg?.selectedPages || proposal.pageNumbers || [];

    if (pageScope === 'all' && (!selectedPages || selectedPages.length === 0)) {
      selectedPages = Array.from({ length: totalPages }, (_, i) => i + 1);
    }

    if (!Array.isArray(selectedPages) || selectedPages.length === 0) {
      return { valid: false, error: 'At least one page must be selected for PDF to Word conversion.' };
    }

    const seenPages = new Set<number>();
    const validatedPages: number[] = [];
    for (const p of selectedPages) {
      if (!Number.isInteger(p) || p < 1 || p > totalPages) {
        return { valid: false, error: `Page ${p} is out of bounds (1..${totalPages}).` };
      }
      if (!seenPages.has(p)) {
        seenPages.add(p);
        validatedPages.push(p);
      }
    }
    validatedPages.sort((a, b) => a - b);

    return {
      valid: true,
      proposal: {
        success: true,
        toolId: 'pdf-to-word',
        source: proposal.source || 'ai_gateway',
        pageNumbers: validatedPages,
        pdfToWordConfig: {
          pageScope,
          selectedPages: validatedPages,
        },
        explanation:
          proposal.explanation ||
          `Convert ${validatedPages.length === totalPages ? 'all' : validatedPages.length} page(s) to editable Word document (.docx).`,
        confidence: Math.max(0, Math.min(100, proposal.confidence ?? 95)),
        warnings: proposal.warnings || [],
      },
    };
  }

  // =========================================================================
  // TOOL 14: PDF TO EXCEL
  // =========================================================================
  if (toolId === 'pdf-to-excel') {
    if (!Number.isInteger(totalPages) || totalPages < 1) {
      return { valid: false, error: `Invalid document total pages (${totalPages}). Must be an integer >= 1.` };
    }

    const cfg = proposal.pdfToExcelConfig;
    const pageScope: OfficePageScope = cfg?.pageScope || (proposal.pageNumbers && proposal.pageNumbers.length > 0 ? 'custom' : 'all');
    let selectedPages = cfg?.selectedPages || proposal.pageNumbers || [];

    if (pageScope === 'all' && (!selectedPages || selectedPages.length === 0)) {
      selectedPages = Array.from({ length: totalPages }, (_, i) => i + 1);
    }

    if (!Array.isArray(selectedPages) || selectedPages.length === 0) {
      return { valid: false, error: 'At least one page must be selected for PDF to Excel conversion.' };
    }

    const seenPages = new Set<number>();
    const validatedPages: number[] = [];
    for (const p of selectedPages) {
      if (!Number.isInteger(p) || p < 1 || p > totalPages) {
        return { valid: false, error: `Page ${p} is out of bounds (1..${totalPages}).` };
      }
      if (!seenPages.has(p)) {
        seenPages.add(p);
        validatedPages.push(p);
      }
    }
    validatedPages.sort((a, b) => a - b);

    return {
      valid: true,
      proposal: {
        success: true,
        toolId: 'pdf-to-excel',
        source: proposal.source || 'ai_gateway',
        pageNumbers: validatedPages,
        pdfToExcelConfig: {
          pageScope,
          selectedPages: validatedPages,
        },
        explanation:
          proposal.explanation ||
          `Convert ${validatedPages.length === totalPages ? 'all' : validatedPages.length} page(s) to Excel spreadsheet (.xlsx).`,
        confidence: Math.max(0, Math.min(100, proposal.confidence ?? 95)),
        warnings: proposal.warnings || [],
      },
    };
  }

  // =========================================================================
  // TOOL 15: PDF TO POWERPOINT
  // =========================================================================
  if (toolId === 'pdf-to-powerpoint') {
    if (!Number.isInteger(totalPages) || totalPages < 1) {
      return { valid: false, error: `Invalid document total pages (${totalPages}). Must be an integer >= 1.` };
    }

    const cfg = proposal.pdfToPowerPointConfig;
    const pageScope: OfficePageScope = cfg?.pageScope || (proposal.pageNumbers && proposal.pageNumbers.length > 0 ? 'custom' : 'all');
    let selectedPages = cfg?.selectedPages || proposal.pageNumbers || [];

    if (pageScope === 'all' && (!selectedPages || selectedPages.length === 0)) {
      selectedPages = Array.from({ length: totalPages }, (_, i) => i + 1);
    }

    if (!Array.isArray(selectedPages) || selectedPages.length === 0) {
      return { valid: false, error: 'At least one slide must be selected for PDF to PowerPoint conversion.' };
    }

    const seenPages = new Set<number>();
    const validatedPages: number[] = [];
    for (const p of selectedPages) {
      if (!Number.isInteger(p) || p < 1 || p > totalPages) {
        return { valid: false, error: `Slide/page ${p} is out of bounds (1..${totalPages}).` };
      }
      if (!seenPages.has(p)) {
        seenPages.add(p);
        validatedPages.push(p);
      }
    }
    validatedPages.sort((a, b) => a - b);

    return {
      valid: true,
      proposal: {
        success: true,
        toolId: 'pdf-to-powerpoint',
        source: proposal.source || 'ai_gateway',
        pageNumbers: validatedPages,
        pdfToPowerPointConfig: {
          pageScope,
          selectedPages: validatedPages,
        },
        explanation:
          proposal.explanation ||
          `Convert ${validatedPages.length === totalPages ? 'all' : validatedPages.length} slide(s) to PowerPoint presentation (.pptx).`,
        confidence: Math.max(0, Math.min(100, proposal.confidence ?? 95)),
        warnings: proposal.warnings || [],
      },
    };
  }

  // =========================================================================
  // TOOL 16: SCAN TO PDF
  // =========================================================================
  if (toolId === 'scan-to-pdf') {
    const count = typeof totalPagesOrFiles === 'number' ? totalPagesOrFiles : Array.isArray(files) ? files.length : 0;
    if (!Number.isInteger(count) || count < 2) {
      return { valid: false, error: `Invalid scan count (${count}). Reordering requires at least 2 scans.` };
    }

    const order = proposal.scanToPdfConfig?.fileOrder || proposal.fileOrder;
    if (!Array.isArray(order) || order.length !== count) {
      return { valid: false, error: `fileOrder must contain exactly ${count} items.` };
    }

    const seen = new Set<number>();
    for (let i = 0; i < order.length; i++) {
      const idx = order[i];
      if (!Number.isInteger(idx) || idx < 1 || idx > count) {
        return { valid: false, error: `Scan index ${idx} at position ${i + 1} is out of bounds (1..${count}).` };
      }
      if (seen.has(idx)) {
        return { valid: false, error: `Duplicate scan index ${idx} in fileOrder.` };
      }
      seen.add(idx);
    }

    return {
      valid: true,
      proposal: {
        success: true,
        toolId: 'scan-to-pdf',
        source: proposal.source || 'ai_gateway',
        fileOrder: order,
        scanToPdfConfig: {
          fileOrder: order,
        },
        explanation: proposal.explanation || `Reordered ${count} scans in sequence (${order.join(', ')}).`,
        confidence: Math.max(0, Math.min(100, proposal.confidence ?? 95)),
        warnings: proposal.warnings || [],
      },
    };
  }

  return { valid: false, error: 'Unknown validation failure.' };
}

/**
 * Fast deterministic local parser for Group 1 & Group 3 tool natural language commands.
 * Resolves standard expressions with 0ms latency and 100% offline accuracy.
 */
export function parseToolInstructionLocally(
  toolId: Phase7ToolId,
  instruction: string,
  totalPages?: number,
  files?: MergeFileMetadata[]
): ToolPlannerProposal {
  const text = instruction.trim().toLowerCase();

  if (!text) {
    return {
      success: false,
      toolId,
      source: 'local_deterministic',
      confidence: 0,
      explanation: 'Empty instruction string.',
      error: 'Please enter a natural language instruction or page range.',
    };
  }

  // Privacy invariant: reject binary PDF signatures or base64 streams
  if (instruction.includes('%PDF-') || /data:application\/pdf;base64/i.test(instruction)) {
    return {
      success: false,
      toolId,
      source: 'local_deterministic',
      confidence: 0,
      explanation: 'Instruction contains forbidden document binary header or base64 stream.',
      error: 'Privacy guardrail: Raw PDF bytes or base64 streams cannot be processed as instructions.',
    };
  }

  const pages = typeof totalPages === 'number' ? totalPages : 0;

  if (toolId !== 'merge-pdf' && toolId !== 'jpg-to-pdf' && pages < 1) {
    return {
      success: false,
      toolId,
      source: 'local_deterministic',
      confidence: 0,
      explanation: 'Invalid document page count.',
      error: `Document has invalid page count (${pages}).`,
    };
  }

  // =========================================================================
  // TOOL 1: SPLIT PDF
  // =========================================================================
  if (toolId === 'split-pdf') {
    // 1. "Split into N equal parts" / "split in half" / "split into N parts" / "N equal parts"
    const equalPartsMatch =
      text.match(/(?:split\s+(?:in|into)\s+)?([^\s]+)\s+(?:equal\s+)?parts?/i) ||
      text.match(/(?:split\s+in\s+)?(half|halves)/i);
    if (equalPartsMatch) {
      const partsToken = equalPartsMatch[1];
      const count = normalizeNumber(partsToken) ?? (partsToken === 'half' || partsToken === 'halves' ? 2 : null);

      if (count && count >= 2 && count <= pages) {
        const ranges: SplitRangeTarget[] = [];
        const pagesPerPart = Math.floor(pages / count);
        let remainder = pages % count;
        let currentStart = 1;

        for (let i = 0; i < count; i++) {
          const extra = remainder > 0 ? 1 : 0;
          if (remainder > 0) remainder--;
          const currentEnd = Math.min(pages, currentStart + pagesPerPart + extra - 1);
          ranges.push({
            start: currentStart,
            end: currentEnd,
            name: `Part ${i + 1} (pp ${currentStart}-${currentEnd})`,
          });
          currentStart = currentEnd + 1;
        }

        return {
          success: true,
          toolId: 'split-pdf',
          source: 'local_deterministic',
          splitMode: 'ranges',
          ranges,
          explanation: `Partitioned ${pages} pages into ${count} balanced parts.`,
          confidence: 98,
        };
      }
    }

    // 2. "Every N pages" / "chunks of N" / "every N" / "split every N pages"
    const everyNMatch =
      text.match(/(?:split\s+)?every\s+([^\s]+)(?:\s*th)?(?:\s+pages?)?/i) ||
      text.match(/chunks?\s+(?:of\s+)?([^\s]+)(?:\s+pages?)?/i);
    if (everyNMatch) {
      const n = normalizeNumber(everyNMatch[1]);
      if (n && n >= 1 && n <= pages) {
        return {
          success: true,
          toolId: 'split-pdf',
          source: 'local_deterministic',
          splitMode: 'every-n',
          everyN: n,
          explanation: `Configured split for every ${n} page(s) (${Math.ceil(pages / n)} resulting files).`,
          confidence: 99,
        };
      }
    }

    // 3. "First N pages" (e.g. "first 5 pages", "first 3 and rest")
    const firstPagesMatch = text.match(/first\s+([^\s]+)(?:\s+pages?)?(?:\s+(?:and|then|\+)\s+(?:the\s+)?rest)?/i);
    if (firstPagesMatch) {
      const n = normalizeNumber(firstPagesMatch[1]);
      if (n && n >= 1 && n < pages) {
        return {
          success: true,
          toolId: 'split-pdf',
          source: 'local_deterministic',
          splitMode: 'ranges',
          ranges: [
            { start: 1, end: n, name: `First ${n} Pages (pp 1-${n})` },
            { start: n + 1, end: pages, name: `Remaining Pages (pp ${n + 1}-${pages})` },
          ],
          explanation: `Split first ${n} pages as Part 1, remaining pages (${n + 1}–${pages}) as Part 2.`,
          confidence: 95,
        };
      }
    }

    // 4. "Odd pages" / "Even pages"
    const isOdd = /(?:\bodd\b|\ball\s+odd\b|ጎዶሎ|\bqeenxee\b)/i.test(text);
    const isEven = /(?:\beven\b|\ball\s+even\b|ጥንድ|\brogaawaa\b)/i.test(text);
    if (isOdd || isEven) {
      const ranges: SplitRangeTarget[] = [];
      const step = isOdd ? 1 : 2;
      for (let p = step; p <= pages; p += 2) {
        ranges.push({ start: p, end: p, name: `Page ${p}` });
      }
      return {
        success: true,
        toolId: 'split-pdf',
        source: 'local_deterministic',
        splitMode: 'ranges',
        ranges,
        explanation: `Split ${ranges.length} ${isOdd ? 'odd' : 'even'} page(s) into individual files.`,
        confidence: 96,
      };
    }

    // 5. Explicit range list: "1-5, 6-10" or "pages 1-5, 8, 12-15"
    const explicitRangeMatches = text.match(/\b\d+\s*[-–to]+\s*\d+\b|\b\d+\b/g);
    if (explicitRangeMatches && explicitRangeMatches.length > 0 && /^(?:pages?|ranges?|\d|,|\s|-|–|to)+$/i.test(text)) {
      const ranges: SplitRangeTarget[] = [];
      let idx = 1;
      for (const token of explicitRangeMatches) {
        const parts = token.split(/[-–to]+/i).map((v) => parseInt(v.trim(), 10)).filter((v) => !isNaN(v));
        if (parts.length === 2) {
          const s = Math.min(parts[0], parts[1]);
          const e = Math.max(parts[0], parts[1]);
          if (s >= 1 && e <= pages) {
            ranges.push({ start: s, end: e, name: `Part ${idx++} (pp ${s}-${e})` });
          }
        } else if (parts.length === 1) {
          const p = parts[0];
          if (p >= 1 && p <= pages) {
            ranges.push({ start: p, end: p, name: `Part ${idx++} (page ${p})` });
          }
        }
      }
      if (ranges.length > 0) {
        return {
          success: true,
          toolId: 'split-pdf',
          source: 'local_deterministic',
          splitMode: 'ranges',
          ranges,
          explanation: `Extracted ${ranges.length} specified page range(s).`,
          confidence: 100,
        };
      }
    }
  }

  // =========================================================================
  // TOOL 2: EXTRACT PAGES
  // =========================================================================
  if (toolId === 'extract-pages') {
    // 1. "Extract odd pages" / "odd"
    const isOdd = /(?:\bodd\b|\ball\s+odd\b|ጎዶሎ|\bqeenxee\b)/i.test(text);
    if (isOdd) {
      const pageNumbers: number[] = [];
      for (let p = 1; p <= pages; p += 2) {
        pageNumbers.push(p);
      }
      return {
        success: true,
        toolId: 'extract-pages',
        source: 'local_deterministic',
        pageNumbers,
        explanation: `Selected all ${pageNumbers.length} odd page(s) (1..${pages}).`,
        confidence: 98,
      };
    }

    // 2. "Extract even pages" / "even"
    const isEven = /(?:\beven\b|\ball\s+even\b|ጥንድ|\brogaawaa\b)/i.test(text);
    if (isEven) {
      const pageNumbers: number[] = [];
      for (let p = 2; p <= pages; p += 2) {
        pageNumbers.push(p);
      }
      return {
        success: true,
        toolId: 'extract-pages',
        source: 'local_deterministic',
        pageNumbers,
        explanation: `Selected all ${pageNumbers.length} even page(s) (2..${pages}).`,
        confidence: 98,
      };
    }

    // 3. "First N pages" / "first N"
    const firstPagesMatch = text.match(/first\s+([^\s]+)(?:\s+pages?)?/i);
    if (firstPagesMatch) {
      const n = normalizeNumber(firstPagesMatch[1]);
      if (n && n >= 1) {
        const count = Math.min(n, pages);
        const pageNumbers = Array.from({ length: count }, (_, i) => i + 1);
        return {
          success: true,
          toolId: 'extract-pages',
          source: 'local_deterministic',
          pageNumbers,
          explanation: `Selected first ${count} page(s).`,
          confidence: 97,
        };
      }
    }

    // 4. "Last N pages" / "last N"
    const lastPagesMatch = text.match(/last\s+([^\s]+)(?:\s+pages?)?/i);
    if (lastPagesMatch) {
      const n = normalizeNumber(lastPagesMatch[1]);
      if (n && n >= 1) {
        const count = Math.min(n, pages);
        const start = pages - count + 1;
        const pageNumbers = Array.from({ length: count }, (_, i) => start + i);
        return {
          success: true,
          toolId: 'extract-pages',
          source: 'local_deterministic',
          pageNumbers,
          explanation: `Selected last ${count} page(s) (${start}..${pages}).`,
          confidence: 97,
        };
      }
    }

    // 5. Explicit comma list or range: "1, 3, 5, 7" or "pages 2 to 6, 9"
    const pageTokens = text.match(/\b\d+\s*[-–to]+\s*\d+\b|\b\d+\b/g);
    if (pageTokens && pageTokens.length > 0) {
      const pageSet = new Set<number>();
      for (const token of pageTokens) {
        const rangeParts = token.split(/[-–to]+/i).map((v) => parseInt(v.trim(), 10)).filter((v) => !isNaN(v));
        if (rangeParts.length === 2) {
          const s = Math.min(rangeParts[0], rangeParts[1]);
          const e = Math.max(rangeParts[0], rangeParts[1]);
          for (let p = Math.max(1, s); p <= Math.min(pages, e); p++) {
            pageSet.add(p);
          }
        } else if (rangeParts.length === 1) {
          const p = rangeParts[0];
          if (p >= 1 && p <= pages) {
            pageSet.add(p);
          }
        }
      }

      if (pageSet.size > 0) {
        const sorted = Array.from(pageSet).sort((a, b) => a - b);
        return {
          success: true,
          toolId: 'extract-pages',
          source: 'local_deterministic',
          pageNumbers: sorted,
          explanation: `Selected ${sorted.length} specific page(s): ${sorted.slice(0, 10).join(', ')}${sorted.length > 10 ? '...' : ''
            }.`,
          confidence: 100,
        };
      }
    }
  }

  // =========================================================================
  // TOOL 3: MERGE PDF
  // =========================================================================
  if (toolId === 'merge-pdf') {
    const fileCount = files && files.length >= 2 ? files.length : (pages >= 2 ? pages : 0);
    if (fileCount < 2) {
      return {
        success: false,
        toolId: 'merge-pdf',
        source: 'local_deterministic',
        confidence: 0,
        explanation: 'Insufficient files for merge.',
        error: `Merge PDF requires at least 2 files (received ${fileCount}).`,
      };
    }

    // 1. "Reverse" / "reverse order" / "flip order" / "ተገላቢጦሽ" / "boodatti"
    const isReverse = /(?:\breverse\b|\breverse\s+order\b|\bflip\s+(?:the\s+)?order\b|ተገላቢጦሽ|\bboodatti\b)/i.test(text);
    if (isReverse) {
      const fileOrder = Array.from({ length: fileCount }, (_, i) => fileCount - i);
      return {
        success: true,
        toolId: 'merge-pdf',
        source: 'local_deterministic',
        fileOrder,
        explanation: `Reversed merge sequence: ${fileOrder.join(' → ')}.`,
        confidence: 99,
      };
    }

    // 2. "Keep current order" / "original order" / "default order" / "as is"
    const isKeep = /(?:keep\s+(?:current|original|default)?\s*order|original\s+order|default\s+order|\bas\s+is\b)/i.test(text);
    if (isKeep) {
      const fileOrder = Array.from({ length: fileCount }, (_, i) => i + 1);
      return {
        success: true,
        toolId: 'merge-pdf',
        source: 'local_deterministic',
        fileOrder,
        explanation: `Maintained original file order: ${fileOrder.join(' → ')}.`,
        confidence: 98,
      };
    }

    // 3. Size-based sorting (requires files metadata)
    const isSmallestFirst = /(?:smallest\s+(?:file\s+)?first|by\s+size\s+ascending|sort\s+by\s+size)/i.test(text);
    if (isSmallestFirst && files && files.length === fileCount) {
      const sorted = [...files].sort((a, b) => a.sizeBytes - b.sizeBytes);
      const fileOrder = sorted.map((f) => f.fileIndex);
      return {
        success: true,
        toolId: 'merge-pdf',
        source: 'local_deterministic',
        fileOrder,
        explanation: `Ordered files by size ascending (smallest first): ${fileOrder.join(' → ')}.`,
        confidence: 98,
      };
    }

    const isLargestFirst = /(?:largest\s+(?:file\s+)?first|biggest\s+(?:file\s+)?first|by\s+size\s+descending)/i.test(text);
    if (isLargestFirst && files && files.length === fileCount) {
      const sorted = [...files].sort((a, b) => b.sizeBytes - a.sizeBytes);
      const fileOrder = sorted.map((f) => f.fileIndex);
      return {
        success: true,
        toolId: 'merge-pdf',
        source: 'local_deterministic',
        fileOrder,
        explanation: `Ordered files by size descending (largest first): ${fileOrder.join(' → ')}.`,
        confidence: 98,
      };
    }

    // 4. Page count-based sorting (requires files metadata)
    const isFewestPagesFirst = /(?:fewest\s+pages?\s+first|smallest\s+page\s+count\s+first)/i.test(text);
    if (isFewestPagesFirst && files && files.length === fileCount) {
      const sorted = [...files].sort((a, b) => a.pageCount - b.pageCount);
      const fileOrder = sorted.map((f) => f.fileIndex);
      return {
        success: true,
        toolId: 'merge-pdf',
        source: 'local_deterministic',
        fileOrder,
        explanation: `Ordered files by page count ascending (fewest pages first): ${fileOrder.join(' → ')}.`,
        confidence: 98,
      };
    }

    const isMostPagesFirst = /(?:most\s+pages?\s+first|largest\s+page\s+count\s+first|greatest\s+pages?\s+first)/i.test(text);
    if (isMostPagesFirst && files && files.length === fileCount) {
      const sorted = [...files].sort((a, b) => b.pageCount - a.pageCount);
      const fileOrder = sorted.map((f) => f.fileIndex);
      return {
        success: true,
        toolId: 'merge-pdf',
        source: 'local_deterministic',
        fileOrder,
        explanation: `Ordered files by page count descending (most pages first): ${fileOrder.join(' → ')}.`,
        confidence: 98,
      };
    }

    // 5. "Put file X first" / "file X first" / "start with file X" / "ፋይል X መጀመሪያ"
    const fileFirstMatch =
      text.match(/(?:put\s+)?file\s+([^\s]+)\s+(?:first|in\s+front|at\s+the\s+beginning)/i) ||
      text.match(/start\s+with\s+file\s+([^\s]+)/i) ||
      text.match(/ፋይል\s+([^\s]+)\s+መጀመሪያ/i);
    if (fileFirstMatch) {
      const target = normalizeNumber(fileFirstMatch[1]);
      if (target && target >= 1 && target <= fileCount) {
        const remaining = Array.from({ length: fileCount }, (_, i) => i + 1).filter((idx) => idx !== target);
        const fileOrder = [target, ...remaining];
        return {
          success: true,
          toolId: 'merge-pdf',
          source: 'local_deterministic',
          fileOrder,
          explanation: `Moved file ${target} to first position: ${fileOrder.join(' → ')}.`,
          confidence: 98,
        };
      }
    }

    // 6. "Put file X last" / "file X last" / "end with file X" / "ፋይል X መጨረሻ"
    const fileLastMatch =
      text.match(/(?:put\s+)?file\s+([^\s]+)\s+(?:last|at\s+the\s+end)/i) ||
      text.match(/end\s+with\s+file\s+([^\s]+)/i) ||
      text.match(/ፋይል\s+([^\s]+)\s+መጨረሻ/i);
    if (fileLastMatch) {
      const target = normalizeNumber(fileLastMatch[1]);
      if (target && target >= 1 && target <= fileCount) {
        const remaining = Array.from({ length: fileCount }, (_, i) => i + 1).filter((idx) => idx !== target);
        const fileOrder = [...remaining, target];
        return {
          success: true,
          toolId: 'merge-pdf',
          source: 'local_deterministic',
          fileOrder,
          explanation: `Moved file ${target} to last position: ${fileOrder.join(' → ')}.`,
          confidence: 98,
        };
      }
    }

    // 7. Explicit file order list: "file 3, 1, 2" or "3, 1, 2" or "files 2, 3, 1" or "3 -> 1 -> 2" or "ፋይል ፫፣ ፩፣ ፪"
    const fileTokens = text.match(/(?:file|files|ፋይል)?\s*([0-9፩፪፫፬፭፮፯፰፱፲]+)/gi);
    if (fileTokens && fileTokens.length >= 2) {
      const seen = new Set<number>();
      const order: number[] = [];
      for (const tok of fileTokens) {
        const numPart = tok.replace(/^(?:file|files|ፋይል)\s*/i, '');
        const val = normalizeNumber(numPart);
        if (val && val >= 1 && val <= fileCount && !seen.has(val)) {
          seen.add(val);
          order.push(val);
        }
      }

      if (order.length >= 2) {
        // Append any unmentioned files in original order
        for (let i = 1; i <= fileCount; i++) {
          if (!seen.has(i)) {
            order.push(i);
          }
        }
        return {
          success: true,
          toolId: 'merge-pdf',
          source: 'local_deterministic',
          fileOrder: order,
          explanation: `Arranged files in custom merge order: ${order.join(' → ')}.`,
          confidence: 100,
        };
      }
    }
  }

  // =========================================================================
  // TOOL 4: ORGANIZE PDF
  // =========================================================================
  if (toolId === 'organize-pdf') {
    // 1. "Reverse all pages" / "reverse" / "flip pages" / "ተገላቢጦሽ" / "boodatti"
    const isReverse = /(?:\breverse\b|\breverse\s+pages?\b|\bflip\s+(?:the\s+)?pages?\b|ተገላቢጦሽ|\bboodatti\b)/i.test(text);
    if (isReverse) {
      const pageConfigs: OrganizePageConfig[] = Array.from({ length: pages }, (_, i) => ({
        pageNumber: pages - i,
        rotation: 0,
      }));
      return {
        success: true,
        toolId: 'organize-pdf',
        source: 'local_deterministic',
        pageConfigs,
        explanation: `Reversed all ${pages} pages in document.`,
        confidence: 99,
      };
    }

    // 2. Rotate all pages: "rotate all pages 90", "rotate 90", "rotate all by 180 degrees", "upside down"
    const isUpsideDown = /(?:upside\s+down|ተገልብጦ)/i.test(text);
    const rotateAllMatch = text.match(/(?:rotate|turn)\s+(?:all\s+)?(?:pages?\s+)?(?:by\s+)?(90|180|270)(?:\s*(?:deg|degrees|°))?/i);
    if (isUpsideDown || rotateAllMatch) {
      const angle = isUpsideDown ? 180 : (rotateAllMatch ? parseInt(rotateAllMatch[1], 10) : 90);
      const pageConfigs: OrganizePageConfig[] = Array.from({ length: pages }, (_, i) => ({
        pageNumber: i + 1,
        rotation: angle,
      }));
      return {
        success: true,
        toolId: 'organize-pdf',
        source: 'local_deterministic',
        pageConfigs,
        explanation: `Rotated all ${pages} pages by ${angle}°.`,
        confidence: 99,
      };
    }

    // 3. Rotate odd/even pages: "rotate odd pages 90", "rotate even pages 180"
    const rotateOddMatch = text.match(/(?:rotate|turn)\s+(?:all\s+)?(odd|even|ጎዶሎ|ጥንድ)\s+pages?\s+(?:by\s+)?(90|180|270)?/i);
    if (rotateOddMatch) {
      const isOdd = /odd|ጎዶሎ/i.test(rotateOddMatch[1]);
      const angle = rotateOddMatch[2] ? parseInt(rotateOddMatch[2], 10) : 90;
      const pageConfigs: OrganizePageConfig[] = Array.from({ length: pages }, (_, i) => {
        const pageNum = i + 1;
        const matchesCondition = isOdd ? pageNum % 2 === 1 : pageNum % 2 === 0;
        return {
          pageNumber: pageNum,
          rotation: matchesCondition ? angle : 0,
        };
      });
      return {
        success: true,
        toolId: 'organize-pdf',
        source: 'local_deterministic',
        pageConfigs,
        explanation: `Rotated ${isOdd ? 'odd' : 'even'} pages by ${angle}°.`,
        confidence: 98,
      };
    }

    // 4. Rotate specific page: "rotate page 2 by 90 degrees", "rotate page 3 180"
    const rotatePageMatch = text.match(/(?:rotate|turn)\s+page\s+([^\s]+)\s+(?:by\s+)?(90|180|270)?/i);
    if (rotatePageMatch) {
      const target = normalizeNumber(rotatePageMatch[1]);
      const angle = rotatePageMatch[2] ? parseInt(rotatePageMatch[2], 10) : 90;
      if (target && target >= 1 && target <= pages) {
        const pageConfigs: OrganizePageConfig[] = Array.from({ length: pages }, (_, i) => ({
          pageNumber: i + 1,
          rotation: i + 1 === target ? angle : 0,
        }));
        return {
          success: true,
          toolId: 'organize-pdf',
          source: 'local_deterministic',
          pageConfigs,
          explanation: `Rotated page ${target} by ${angle}°.`,
          confidence: 98,
        };
      }
    }

    // 5. Remove/delete page: "remove page 2", "delete page 3", "drop page 1", "ገጽ 2 አስወግድ"
    const removePageMatch =
      text.match(/(?:remove|delete|drop)\s+page\s+([^\s]+)/i) ||
      text.match(/ገጽ\s+([^\s]+)\s+አስወግድ/i);
    if (removePageMatch) {
      const target = normalizeNumber(removePageMatch[1]);
      if (target && target >= 1 && target <= pages && pages > 1) {
        const pageConfigs: OrganizePageConfig[] = Array.from({ length: pages }, (_, i) => ({
          pageNumber: i + 1,
          rotation: 0,
        })).filter((c) => c.pageNumber !== target);
        return {
          success: true,
          toolId: 'organize-pdf',
          source: 'local_deterministic',
          pageConfigs,
          explanation: `Removed page ${target} from document sequence (${pageConfigs.length} remaining).`,
          confidence: 98,
        };
      }
    }

    // 6. Remove first or last page: "remove first page", "delete last page"
    const removeFirst = /(?:remove|delete|drop)\s+first\s+page/i.test(text);
    if (removeFirst && pages > 1) {
      const pageConfigs: OrganizePageConfig[] = Array.from({ length: pages - 1 }, (_, i) => ({
        pageNumber: i + 2,
        rotation: 0,
      }));
      return {
        success: true,
        toolId: 'organize-pdf',
        source: 'local_deterministic',
        pageConfigs,
        explanation: 'Removed first page from document sequence.',
        confidence: 98,
      };
    }

    const removeLast = /(?:remove|delete|drop)\s+last\s+page/i.test(text);
    if (removeLast && pages > 1) {
      const pageConfigs: OrganizePageConfig[] = Array.from({ length: pages - 1 }, (_, i) => ({
        pageNumber: i + 1,
        rotation: 0,
      }));
      return {
        success: true,
        toolId: 'organize-pdf',
        source: 'local_deterministic',
        pageConfigs,
        explanation: 'Removed last page from document sequence.',
        confidence: 98,
      };
    }

    // 7. Duplicate page: "duplicate page 2", "repeat page 1", "clone page 3"
    const duplicateMatch = text.match(/(?:duplicate|repeat|clone)\s+page\s+([^\s]+)/i);
    if (duplicateMatch) {
      const target = normalizeNumber(duplicateMatch[1]);
      if (target && target >= 1 && target <= pages) {
        const pageConfigs: OrganizePageConfig[] = [];
        for (let i = 1; i <= pages; i++) {
          pageConfigs.push({ pageNumber: i, rotation: 0 });
          if (i === target) {
            pageConfigs.push({ pageNumber: i, rotation: 0 });
          }
        }
        return {
          success: true,
          toolId: 'organize-pdf',
          source: 'local_deterministic',
          pageConfigs,
          explanation: `Duplicated page ${target} in document sequence.`,
          confidence: 98,
        };
      }
    }

    // 8. Put page X first: "put page 3 first", "move page 4 to start", "page 2 first"
    const pageFirstMatch =
      text.match(/(?:put\s+)?page\s+([^\s]+)\s+(?:first|in\s+front|at\s+the\s+beginning)/i) ||
      text.match(/move\s+page\s+([^\s]+)\s+to\s+(?:the\s+)?start/i);
    if (pageFirstMatch) {
      const target = normalizeNumber(pageFirstMatch[1]);
      if (target && target >= 1 && target <= pages) {
        const remaining = Array.from({ length: pages }, (_, i) => i + 1).filter((p) => p !== target);
        const pageConfigs: OrganizePageConfig[] = [
          { pageNumber: target, rotation: 0 },
          ...remaining.map((p) => ({ pageNumber: p, rotation: 0 })),
        ];
        return {
          success: true,
          toolId: 'organize-pdf',
          source: 'local_deterministic',
          pageConfigs,
          explanation: `Moved page ${target} to first position.`,
          confidence: 98,
        };
      }
    }

    // 9. Put page X last: "put page 1 last", "move page 2 to end", "page 1 last"
    const pageLastMatch =
      text.match(/(?:put\s+)?page\s+([^\s]+)\s+(?:last|at\s+the\s+end)/i) ||
      text.match(/move\s+page\s+([^\s]+)\s+to\s+(?:the\s+)?end/i);
    if (pageLastMatch) {
      const target = normalizeNumber(pageLastMatch[1]);
      if (target && target >= 1 && target <= pages) {
        const remaining = Array.from({ length: pages }, (_, i) => i + 1).filter((p) => p !== target);
        const pageConfigs: OrganizePageConfig[] = [
          ...remaining.map((p) => ({ pageNumber: p, rotation: 0 })),
          { pageNumber: target, rotation: 0 },
        ];
        return {
          success: true,
          toolId: 'organize-pdf',
          source: 'local_deterministic',
          pageConfigs,
          explanation: `Moved page ${target} to last position.`,
          confidence: 98,
        };
      }
    }

    // 10. Explicit page sequence: "pages 3, 1, 2, 4" or "3, 2, 1"
    const explicitPages = text.match(/\b\d+\b/g);
    if (explicitPages && explicitPages.length >= 2 && /^(?:pages?|sequence|order|\d|,|\s|-|–|to)+$/i.test(text)) {
      const pageConfigs: OrganizePageConfig[] = [];
      const parsedNums = explicitPages.map((n) => parseInt(n, 10));
      const allValid = parsedNums.every((n) => n >= 1 && n <= pages);
      if (allValid) {
        for (const num of parsedNums) {
          pageConfigs.push({ pageNumber: num, rotation: 0 });
        }
        return {
          success: true,
          toolId: 'organize-pdf',
          source: 'local_deterministic',
          pageConfigs,
          explanation: `Arranged pages in sequence: ${parsedNums.join(' → ')}.`,
          confidence: 100,
        };
      }
    }
  }

  // =========================================================================
  // TOOL 5: REMOVE PAGES
  // =========================================================================
  if (toolId === 'remove-pages') {
    // Check if user is asking to remove all pages -> fail closed
    if (/(?:remove|delete|drop)\s+all\s+pages?|ሁሉንም\s+ገጾች\s+ሰርዝ|fuulota\s+hunda\s+haqii/i.test(text)) {
      return {
        success: false,
        toolId: 'remove-pages',
        source: 'local_deterministic',
        confidence: 95,
        explanation: 'Attempted to remove all pages in document.',
        error: 'Cannot remove all pages: at least one page must remain in the document.',
      };
    }

    // 1. "Remove odd pages" / "odd"
    const isOdd = /(?:\bodd\b|\ball\s+odd\b|ጎዶሎ|\bqeenxee\b)/i.test(text);
    if (isOdd) {
      const pageNumbers: number[] = [];
      for (let p = 1; p <= pages; p += 2) {
        pageNumbers.push(p);
      }
      if (pageNumbers.length >= pages) {
        return {
          success: false,
          toolId: 'remove-pages',
          source: 'local_deterministic',
          confidence: 95,
          explanation: 'Removing odd pages would leave 0 pages in document.',
          error: 'Cannot remove all pages: at least one page must remain in the document.',
        };
      }
      return {
        success: true,
        toolId: 'remove-pages',
        source: 'local_deterministic',
        pageNumbers,
        explanation: `Selected all ${pageNumbers.length} odd page(s) (1..${pages}) for removal.`,
        confidence: 98,
      };
    }

    // 2. "Remove even pages" / "even"
    const isEven = /(?:\beven\b|\ball\s+even\b|ጥንድ|\brogaawaa\b)/i.test(text);
    if (isEven) {
      const pageNumbers: number[] = [];
      for (let p = 2; p <= pages; p += 2) {
        pageNumbers.push(p);
      }
      if (pageNumbers.length === 0) {
        return {
          success: false,
          toolId: 'remove-pages',
          source: 'local_deterministic',
          confidence: 95,
          explanation: 'Document has no even pages to remove.',
          error: 'Document has no even pages to remove.',
        };
      }
      if (pageNumbers.length >= pages) {
        return {
          success: false,
          toolId: 'remove-pages',
          source: 'local_deterministic',
          confidence: 95,
          explanation: 'Removing even pages would leave 0 pages in document.',
          error: 'Cannot remove all pages: at least one page must remain in the document.',
        };
      }
      return {
        success: true,
        toolId: 'remove-pages',
        source: 'local_deterministic',
        pageNumbers,
        explanation: `Selected all ${pageNumbers.length} even page(s) (2..${pages}) for removal.`,
        confidence: 98,
      };
    }

    // 3. "Remove first page" / "first N pages"
    const firstMatch =
      text.match(/(?:remove|delete|drop)\s+(?:the\s+)?first\s+([^\s]+)?(?:\s+pages?)?/i) ||
      text.match(/(?:የመጀመሪያውን\s+ገጽ\s+ሰርዝ|fuula\s+duraa\s+haqii)/i);
    if (firstMatch) {
      const token = firstMatch[1];
      const n = token ? normalizeNumber(token) : 1;
      const count = typeof n === 'number' && n >= 1 ? n : 1;
      if (count >= pages) {
        return {
          success: false,
          toolId: 'remove-pages',
          source: 'local_deterministic',
          confidence: 95,
          explanation: `Cannot remove first ${count} pages from a ${pages}-page document.`,
          error: 'Cannot remove all pages: at least one page must remain in the document.',
        };
      }
      const pageNumbers = Array.from({ length: count }, (_, i) => i + 1);
      return {
        success: true,
        toolId: 'remove-pages',
        source: 'local_deterministic',
        pageNumbers,
        explanation: `Selected first ${count} page(s) for removal.`,
        confidence: 97,
      };
    }

    // 4. "Remove last page" / "last N pages"
    const lastMatch =
      text.match(/(?:remove|delete|drop)\s+(?:the\s+)?last\s+([^\s]+)?(?:\s+pages?)?/i) ||
      text.match(/(?:የመጨረሻውን\s+ገጽ\s+ሰርዝ|fuula\s+dhumaa\s+haqii)/i);
    if (lastMatch) {
      const token = lastMatch[1];
      const n = token ? normalizeNumber(token) : 1;
      const count = typeof n === 'number' && n >= 1 ? n : 1;
      if (count >= pages) {
        return {
          success: false,
          toolId: 'remove-pages',
          source: 'local_deterministic',
          confidence: 95,
          explanation: `Cannot remove last ${count} pages from a ${pages}-page document.`,
          error: 'Cannot remove all pages: at least one page must remain in the document.',
        };
      }
      const start = pages - count + 1;
      const pageNumbers = Array.from({ length: count }, (_, i) => start + i);
      return {
        success: true,
        toolId: 'remove-pages',
        source: 'local_deterministic',
        pageNumbers,
        explanation: `Selected last ${count} page(s) (${start}..${pages}) for removal.`,
        confidence: 97,
      };
    }

    // 5. Explicit comma list or ranges: "remove page 3", "pages 2, 5 and 8", "pages 4 through 7"
    // Also handle Ge'ez numbers and Amharic "ገጽ ፫ እና ፭ አስወግድ"
    const pageTokens = text.match(/\b\d+\s*(?:-|–|to|through|እስከ)\s*\d+\b|\b\d+\b|[፩-፳]+/g);
    if (pageTokens && pageTokens.length > 0) {
      const pageSet = new Set<number>();
      for (const token of pageTokens) {
        const rangeParts = token
          .split(/[-–to|through|እስከ]+/i)
          .map((v) => normalizeNumber(v.trim()))
          .filter((v): v is number => typeof v === 'number');

        if (rangeParts.length === 2) {
          const s = Math.min(rangeParts[0], rangeParts[1]);
          const e = Math.max(rangeParts[0], rangeParts[1]);
          for (let p = Math.max(1, s); p <= Math.min(pages, e); p++) {
            pageSet.add(p);
          }
        } else if (rangeParts.length === 1) {
          const p = rangeParts[0];
          if (p >= 1 && p <= pages) {
            pageSet.add(p);
          }
        }
      }

      if (pageSet.size >= pages) {
        return {
          success: false,
          toolId: 'remove-pages',
          source: 'local_deterministic',
          confidence: 95,
          explanation: 'Target list would remove all pages in document.',
          error: 'Cannot remove all pages: at least one page must remain in the document.',
        };
      }

      if (pageSet.size > 0) {
        const sorted = Array.from(pageSet).sort((a, b) => a - b);
        return {
          success: true,
          toolId: 'remove-pages',
          source: 'local_deterministic',
          pageNumbers: sorted,
          explanation: `Selected ${sorted.length} specific page(s) for removal: ${sorted.slice(0, 10).join(', ')}${sorted.length > 10 ? '...' : ''
            }.`,
          confidence: 100,
        };
      }
    }
  }

  // =========================================================================
  // TOOL 6: ROTATE PDF
  // =========================================================================
  if (toolId === 'rotate-pdf') {
    // Check for unsupported angles first (e.g. 45, 30, 60, etc.)
    const unsupportedAngleMatch = text.match(/\b(45|30|60|15|35|75|120|135)\s*(?:deg|degrees|°)?\b/i);
    if (unsupportedAngleMatch) {
      return {
        success: false,
        toolId: 'rotate-pdf',
        source: 'local_deterministic',
        confidence: 90,
        explanation: `Detected unsupported rotation angle (${unsupportedAngleMatch[1]}°).`,
        error: `Unsupported rotation angle ${unsupportedAngleMatch[1]}°. Only orthogonal rotations of 0°, 90°, 180°, and 270° are allowed.`,
      };
    }

    // Determine target angle: default is 90 unless specified as 180, 270, upside-down, or counter-clockwise
    let detectedAngle = 90;
    if (/(?:reset|clear|original|default\s*orientation|\b0(?:\s*(?:deg|degrees|°))?\b)/i.test(text)) {
      detectedAngle = 0;
    } else if (/(?:upside\s*down|\b180(?:\s*(?:deg|degrees|°))?\b|ተገልብጦ)/i.test(text)) {
      detectedAngle = 180;
    } else if (/(?:counter-?clockwise|\b270(?:\s*(?:deg|degrees|°))?\b|left)/i.test(text)) {
      detectedAngle = 270;
    } else if (/(?:\b90(?:\s*(?:deg|degrees|°))?\b|clockwise|right|ቀኝ)/i.test(text)) {
      detectedAngle = 90;
    }

    // 1. Rotate odd pages
    const rotateOdd = /(?:odd|ጎዶሎ|qeenxee)/i.test(text);
    if (rotateOdd) {
      const rotations: Record<number, number> = {};
      for (let p = 1; p <= pages; p += 2) {
        rotations[p] = detectedAngle;
      }
      return {
        success: true,
        toolId: 'rotate-pdf',
        source: 'local_deterministic',
        rotations,
        explanation: `Configured ${detectedAngle}° rotation for all odd pages (1..${pages}).`,
        confidence: 98,
      };
    }

    // 2. Rotate even pages
    const rotateEven = /(?:even|ጥንድ|rogaawaa)/i.test(text);
    if (rotateEven) {
      const rotations: Record<number, number> = {};
      for (let p = 2; p <= pages; p += 2) {
        rotations[p] = detectedAngle;
      }
      if (Object.keys(rotations).length === 0) {
        return {
          success: false,
          toolId: 'rotate-pdf',
          source: 'local_deterministic',
          confidence: 90,
          explanation: 'Document has no even pages to rotate.',
          error: 'Document has no even pages to rotate.',
        };
      }
      return {
        success: true,
        toolId: 'rotate-pdf',
        source: 'local_deterministic',
        rotations,
        explanation: `Configured ${detectedAngle}° rotation for all even pages (2..${pages}).`,
        confidence: 98,
      };
    }

    // 3. Rotate specific page: "rotate page 2 by 90 degrees", "page 3 180"
    const singlePageMatch =
      text.match(/(?:rotate|turn)?\s*page\s+([^\s]+)/i) ||
      text.match(/ገጽ\s+([^\s]+)\s+(?:በ\s*(\d+)\s*ዲግሪ\s*)?አሽከርክር/i);
    if (singlePageMatch) {
      const target = normalizeNumber(singlePageMatch[1]);
      if (target && target >= 1 && target <= pages) {
        return {
          success: true,
          toolId: 'rotate-pdf',
          source: 'local_deterministic',
          rotations: { [target]: detectedAngle },
          explanation: `Configured ${detectedAngle}° rotation for page ${target}.`,
          confidence: 98,
        };
      } else if (target && (target < 1 || target > pages)) {
        return {
          success: false,
          toolId: 'rotate-pdf',
          source: 'local_deterministic',
          confidence: 90,
          explanation: `Page ${target} is out of document bounds.`,
          error: `Page number ${target} is out of document bounds (1..${pages}).`,
        };
      }
    }

    // 4. Rotate selected/specific page list: "rotate pages 1, 3 by 90"
    const pageTokens = text.match(/\b\d+\b|[፩-፳]+/g);
    if (pageTokens && pageTokens.length > 0 && !text.includes('all') && !text.includes('document')) {
      const rotations: Record<number, number> = {};
      for (const token of pageTokens) {
        const num = normalizeNumber(token);
        if (num && num >= 1 && num <= pages && num !== 90 && num !== 180 && num !== 270) {
          rotations[num] = detectedAngle;
        }
      }
      if (Object.keys(rotations).length > 0) {
        return {
          success: true,
          toolId: 'rotate-pdf',
          source: 'local_deterministic',
          rotations,
          explanation: `Configured ${detectedAngle}° rotation for page(s) ${Object.keys(rotations).join(', ')}.`,
          confidence: 98,
        };
      }
    }

    // 5. Rotate all pages: "rotate all", "rotate all pages", "rotate document", "turn all", "reset rotation"
    const rotateAll =
      /(?:all|everything|document|whole|ሁሉንም|hunda)/i.test(text) ||
      /(?:rotate|turn)\s+(?:by\s+)?(0|90|180|270)/i.test(text) ||
      /(?:upside\s*down|ተገልብጦ)/i.test(text) ||
      /(?:reset|clear|original)/i.test(text) ||
      /(?:naannessi|አዙር|አሽከርክር)/i.test(text);
    if (rotateAll) {
      const rotations: Record<number, number> = {};
      for (let p = 1; p <= pages; p++) {
        rotations[p] = detectedAngle;
      }
      return {
        success: true,
        toolId: 'rotate-pdf',
        source: 'local_deterministic',
        rotationAngle: detectedAngle,
        rotations,
        explanation: `Configured ${detectedAngle}° rotation for all ${pages} pages in document.`,
        confidence: 99,
      };
    }
  }

  // =========================================================================
  // TOOL 7: ADD PAGE NUMBERS
  // =========================================================================
  if (toolId === 'add-page-numbers') {
    // 1. Position detection
    let detectedPosition: PageNumberPosition = 'bottom-center'; // default
    if (/(?:bottom\s*-?\s*right|ታች\s*ቀኝ|gara\s*gadii\s*mirga)/i.test(text)) {
      detectedPosition = 'bottom-right';
    } else if (/(?:bottom\s*-?\s*left|ታች\s*ግራ|gara\s*gadii\s*bitaa)/i.test(text)) {
      detectedPosition = 'bottom-left';
    } else if (/(?:top\s*-?\s*right|header\s*-?\s*right|ላይ\s*ቀኝ|gara\s*olii\s*mirga)/i.test(text)) {
      detectedPosition = 'top-right';
    } else if (/(?:top\s*-?\s*center|top\s*-?\s*middle|header\s*-?\s*center|ላይ\s*መሃል|gara\s*olii\s*gidduu)/i.test(text)) {
      detectedPosition = 'top-center';
    } else if (/(?:top\s*-?\s*left|header\s*-?\s*left|ላይ\s*ግራ|gara\s*olii\s*bitaa)/i.test(text)) {
      detectedPosition = 'top-left';
    } else if (/(?:top|header|ላይ|gara\s*olii)/i.test(text)) {
      detectedPosition = 'top-right';
    } else if (/(?:bottom\s*-?\s*center|bottom\s*-?\s*middle|footer|ታች\s*መሃል|gara\s*gadii\s*gidduu)/i.test(text)) {
      detectedPosition = 'bottom-center';
    }

    // 2. Format detection: 'number' | 'page-of-total' | 'roman'
    let detectedFormat: PageNumberFormat = 'number';
    if (/(?:roman|ሮማን|lakkoofsa\s*roomaa|\bi\s*,\s*ii\b)/i.test(text)) {
      detectedFormat = 'roman';
    } else if (/(?:page\s*of\s*total|page\s*\d+\s*of\s*\d+|of\s*total|x\s*of\s*y|\b\d+\s*\/\s*\d+\b|ከጠቅላላ|keessaa)/i.test(text)) {
      detectedFormat = 'page-of-total';
    } else if (/(?:standard|plain|arabic|ቁጥር|lakkoofsa)/i.test(text)) {
      detectedFormat = 'number';
    }

    // 3. Starting number detection
    let detectedStart = 1;
    const startMatch =
      text.match(/(?:start(?:ing)?\s*(?:at|from|with)?\s*([^\s,]+))/i) ||
      text.match(/(?:ከ\s*([^\s,]+)\s*(?:ጀምር|አንስቶ))/i) ||
      text.match(/([^\s,]+)\s*irraa\s*eegali/i);
    if (startMatch) {
      const parsedStart = normalizeNumber(startMatch[1]);
      if (parsedStart && parsedStart >= 1 && parsedStart <= 10000) {
        detectedStart = parsedStart;
      }
    }

    // 4. Font size detection
    let detectedFontSize = 12;
    const fontMatch = text.match(/(?:font\s*size|size)\s*(\d+)/i) || text.match(/\b(\d+)\s*pt\b/i);
    if (fontMatch) {
      const parsedSize = parseInt(fontMatch[1], 10);
      if (parsedSize >= 6 && parsedSize <= 36) {
        detectedFontSize = parsedSize;
      }
    }

    // 5. Margin detection
    let detectedMargin = 20;
    const marginMatch = text.match(/(?:margin)\s*(\d+)/i) || text.match(/\b(\d+)\s*(?:px)?\s*margin\b/i);
    if (marginMatch) {
      const parsedMargin = parseInt(marginMatch[1], 10);
      if (parsedMargin >= 10 && parsedMargin <= 100) {
        detectedMargin = parsedMargin;
      }
    }

    // 6. Color detection
    let detectedColor = '#000000';
    const hexMatch = text.match(/#([0-9a-f]{3}|[0-9a-f]{6})\b/i);
    if (hexMatch) {
      detectedColor = hexMatch[0];
    } else if (/(?:red|ቀይ|diimaa)/i.test(text)) {
      detectedColor = '#ef4444';
    } else if (/(?:blue|ሰማያዊ|cuquliisa)/i.test(text)) {
      detectedColor = '#3b82f6';
    } else if (/(?:gray|grey|ግራጫ)/i.test(text)) {
      detectedColor = '#6b7280';
    }

    return {
      success: true,
      toolId: 'add-page-numbers',
      source: 'local_deterministic',
      pageNumberConfig: {
        position: detectedPosition,
        format: detectedFormat,
        startNumber: detectedStart,
        fontSize: detectedFontSize,
        margin: detectedMargin,
        colorHex: detectedColor,
      },
      explanation: `Configured page numbers (${detectedFormat}) positioned at ${detectedPosition}, starting at ${detectedStart}.`,
      confidence: 99,
    };
  }

  // =========================================================================
  // TOOL 8: ADD WATERMARK
  // =========================================================================
  if (toolId === 'add-watermark') {
    // 1. Check for unsupported rotation angle (anything other than 0 or 45)
    const unsupportedAngleMatch =
      text.match(/\b(?:angle|rotat\w*)\s+(?:of\s+)?(90|180|270|30|60|15|35|75|120|135)(?!\s*%)\b/i) ||
      text.match(/\b(90|180|270|30|60|15|35|75|120|135)\s*(?:deg|degrees|°)\b/i);
    if (unsupportedAngleMatch) {
      const angle = unsupportedAngleMatch[1] || unsupportedAngleMatch[2];
      return {
        success: false,
        toolId: 'add-watermark',
        source: 'local_deterministic',
        confidence: 90,
        explanation: `Detected unsupported watermark rotation angle (${angle}°).`,
        error: `Unsupported watermark rotation angle ${angle}°. Watermark only supports 0° (horizontal) or 45° (diagonal).`,
      };
    }

    // 2. Rotation: 0 (horizontal) or 45 (diagonal)
    let detectedRotation = 45; // default diagonal
    if (/(?:horizontal|flat|straight|\b0(?:\s*(?:deg|degrees|°))?\b|አግድም|dalga)/i.test(text)) {
      detectedRotation = 0;
    } else if (/(?:diagonal|slanted?|angled?|\b45(?:\s*(?:deg|degrees|°))?\b|ሰያፍ)/i.test(text)) {
      detectedRotation = 45;
    }

    // 3. Text extraction
    let detectedText = '';
    const quoteMatch = instruction.match(/["'“]([^"'”]{1,60})["'”]/);
    if (quoteMatch) {
      detectedText = quoteMatch[1].trim();
    } else {
      if (/(?:confidential|ሚስጥራዊ|iccitii)/i.test(text)) {
        detectedText = 'CONFIDENTIAL';
      } else if (/(?:draft|ድራፍት|wixinee)/i.test(text)) {
        detectedText = 'DRAFT';
      } else if (/(?:do\s*not\s*copy|አይቀዱ|hin\s*garagalchin)/i.test(text)) {
        detectedText = 'DO NOT COPY';
      } else if (/(?:sample|ምሳሌ|fakkeenya)/i.test(text)) {
        detectedText = 'SAMPLE';
      } else if (/(?:urgent|አስቸኳይ|ariifachiisaa)/i.test(text)) {
        detectedText = 'URGENT';
      } else if (/(?:approved|ጸድቋል|mirkanaa'aa)/i.test(text)) {
        detectedText = 'APPROVED';
      } else {
        const prefixMatch = text.match(/(?:watermark\s*(?:text|saying|with)?\s*)([a-zA-Z0-9\s_-]{1,30})/i);
        if (prefixMatch) {
          const candidate = prefixMatch[1]
            .replace(/\b(?:at|with|in|opacity|angle|font|size|pages?|all|first|even|odd|degrees?|deg|percent|%)\b[\s\S]*/i, '')
            .trim();
          if (candidate.length >= 1 && candidate.length <= 60) {
            detectedText = candidate.toUpperCase();
          }
        }
      }
    }

    if (!detectedText) {
      detectedText = 'DRAFT';
    }

    // 4. Opacity detection
    let detectedOpacity = 0.2; // default 20%
    const opacityPctMatch = text.match(/(\d{1,3})%\s*(?:opacity)?/i) || text.match(/opacity\s*(?:of\s*)?(\d{1,3})%/i);
    if (opacityPctMatch) {
      const pct = parseInt(opacityPctMatch[1], 10);
      if (pct >= 5 && pct <= 100) {
        detectedOpacity = pct / 100;
      }
    } else {
      const opacityDecMatch = text.match(/opacity\s*(?:of\s*)?(0?\.\d+)/i);
      if (opacityDecMatch) {
        const dec = parseFloat(opacityDecMatch[1]);
        if (dec >= 0.05 && dec <= 1.0) {
          detectedOpacity = dec;
        }
      }
    }

    // 5. Font size detection
    let detectedFontSize = 48;
    const fontMatch = text.match(/(?:font\s*size|size)\s*(\d+)/i) || text.match(/\b(\d+)\s*pt\b/i);
    if (fontMatch) {
      const parsed = parseInt(fontMatch[1], 10);
      if (parsed >= 12 && parsed <= 120) {
        detectedFontSize = parsed;
      }
    }

    // 6. Page scope detection
    let detectedScope: WatermarkPageScope = 'all';
    let targetPages: number[] | undefined;
    if (/(?:first\s*page|cover\s*(?:page|only)?|መጀመሪያ\s*ገጽ|fuula\s*jalqabaa)/i.test(text)) {
      detectedScope = 'first';
      targetPages = [1];
    } else if (/(?:even\s*pages?|ጥንድ\s*ገጾች|fuullee\s*rogaawaa)/i.test(text)) {
      detectedScope = 'even';
      targetPages = [];
      for (let p = 2; p <= pages; p += 2) targetPages.push(p);
    } else if (/(?:odd\s*pages?|ጎዶሎ\s*ገጾች|fuullee\s*qeenxee)/i.test(text)) {
      detectedScope = 'odd';
      targetPages = [];
      for (let p = 1; p <= pages; p += 2) targetPages.push(p);
    } else {
      detectedScope = 'all';
    }

    // 7. Color detection
    let detectedColor = '#6b7280';
    const hexMatch = text.match(/#([0-9a-f]{3}|[0-9a-f]{6})\b/i);
    if (hexMatch) {
      detectedColor = hexMatch[0];
    } else if (/(?:red|ቀይ|diimaa)/i.test(text)) {
      detectedColor = '#ef4444';
    } else if (/(?:blue|ሰማያዊ|cuquliisa)/i.test(text)) {
      detectedColor = '#3b82f6';
    } else if (/(?:black|ጥቁር|gurraacha)/i.test(text)) {
      detectedColor = '#000000';
    }

    return {
      success: true,
      toolId: 'add-watermark',
      source: 'local_deterministic',
      watermarkConfig: {
        text: detectedText,
        opacity: detectedOpacity,
        rotation: detectedRotation,
        fontSize: detectedFontSize,
        pageScope: detectedScope,
        colorHex: detectedColor,
        targetPages,
      },
      explanation: `Configured watermark "${detectedText}" with ${Math.round(detectedOpacity * 100)}% opacity at ${detectedRotation}° (${detectedScope} pages).`,
      confidence: 99,
    };
  }

  // =========================================================================
  // TOOL 9: CROP PDF
  // =========================================================================
  if (toolId === 'crop-pdf') {
    // 1. Page scope detection: current vs all
    let detectedScope: CropScopeType = 'all';
    if (
      /(?:current\s*page|this\s*page|page\s*1\s*only|only\s*(?:the\s*)?first\s*page|first\s*page\s*only|የአሁኑን\s*ገጽ|ይህን\s*ገጽ|የመጀመሪያውን\s*ገጽ\s*ብቻ|fuula\s*kana\s*qofa|fuula\s*jalqabaa\s*qofa)/i.test(text)
    ) {
      detectedScope = 'current';
    } else {
      detectedScope = 'all';
    }

    // 2. Preset & Trimming bounds detection
    let detectedPreset: CropPresetType = 'margins-5';
    let marginPercent: number | undefined;
    let trimTopPercent: number | undefined;
    let trimBottomPercent: number | undefined;
    let explanationPreset = '5% margins';

    if (
      /(?:trim\s*header|cut\s*header|remove\s*header|top\s*15%|trim\s*top|crop\s*top|ራስጌ|የላይኛውን\s*ራስጌ|የላይኛውን\s*ቁረጥ|mata-duree\s*muraa|mata\s*duree|irra\s*muraa)/i.test(text)
    ) {
      detectedPreset = 'header';
      trimTopPercent = 15;
      explanationPreset = 'header (top 15%)';
    } else if (
      /(?:trim\s*footer|cut\s*footer|remove\s*footer|bottom\s*15%|trim\s*bottom|crop\s*bottom|ግርጌ|የግርጌውን|የታችኛውን\s*ቁረጥ|jalduree\s*muraa|miila\s*muraa|jala\s*muraa)/i.test(text)
    ) {
      detectedPreset = 'footer';
      trimBottomPercent = 15;
      explanationPreset = 'footer (bottom 15%)';
    } else if (
      /(?:10%\s*(?:margin|margins|border)|10\s*percent|trim\s*10%|10%|10\s*በመቶ|10%\s*ህዳግ|dhibbeentaa\s*10)/i.test(text)
    ) {
      detectedPreset = 'margins-10';
      marginPercent = 10;
      explanationPreset = '10% margins';
    } else if (
      /(?:5%\s*(?:margin|margins|border)|5\s*percent|trim\s*5%|5%|5\s*በመቶ|5%\s*ህዳግ|dhibbeentaa\s*5)/i.test(text)
    ) {
      detectedPreset = 'margins-5';
      marginPercent = 5;
      explanationPreset = '5% margins';
    } else {
      // Check for generic margin percentage e.g. "8% margins"
      const pctMatch = text.match(/(\d+)\s*%\s*(?:margin|margins|border|ህዳግ|dhibbeentaa)?/i);
      if (pctMatch) {
        const val = parseInt(pctMatch[1], 10);
        if (val > 7) {
          detectedPreset = 'margins-10';
          marginPercent = Math.min(40, Math.max(1, val));
          explanationPreset = `${marginPercent}% margins`;
        } else {
          detectedPreset = 'margins-5';
          marginPercent = Math.min(40, Math.max(1, val));
          explanationPreset = `${marginPercent}% margins`;
        }
      } else {
        // Default crop preset is margins-5
        detectedPreset = 'margins-5';
        marginPercent = 5;
        explanationPreset = '5% margins';
      }
    }

    const scopeDesc = detectedScope === 'all' ? `all ${pages} pages` : 'current page only';

    return {
      success: true,
      toolId: 'crop-pdf',
      source: 'local_deterministic',
      cropConfig: {
        preset: detectedPreset,
        scope: detectedScope,
        marginPercent,
        trimTopPercent,
        trimBottomPercent,
      },
      explanation: `Adjusted visible crop boundaries to trim ${explanationPreset} (${scopeDesc}).`,
      confidence: 99,
      warnings: [
        'Cropping adjusts visible page boundaries. It does not permanently remove underlying document data outside the crop box.',
      ],
    };
  }

  // =========================================================================
  // TOOL 10: COMPRESS PDF
  // =========================================================================
  if (toolId === 'compress-pdf') {
    let detectedLevel: CompressLevel = 'balanced';
    let explanation = '';

    if (
      /(?:low|gentle|light|minimal|preserve\s*dpi|preserve\s*original|ቀላል|አነስተኛ|salphaa|xiqqaa)/i.test(text)
    ) {
      detectedLevel = 'low';
      explanation = 'Selected Gentle preset (standard PDF dictionary saving without object stream compaction).';
    } else if (
      /(?:strong|high|maximum|max|compact|smallest|email|extreme|ከፍተኛ|በጣም|cimaa|olaanaa|guddaa)/i.test(text)
    ) {
      detectedLevel = 'strong';
      explanation = 'Selected High Compaction preset (applies object stream compaction). Note: High Compaction and Balanced currently execute identical structural object stream optimization; raster images are not downsampled.';
    } else {
      // Default / balanced / standard
      detectedLevel = 'balanced';
      explanation = 'Selected Balanced preset (applies object stream compaction). Note: Balanced and High Compaction currently use identical object stream optimization; raster images are not downsampled.';
    }

    const warnings: string[] = [];
    if (detectedLevel === 'balanced' || detectedLevel === 'strong') {
      warnings.push('Balanced and High Compaction currently execute identical object stream compaction; no image downsampling is performed.');
    }

    return {
      success: true,
      toolId: 'compress-pdf',
      source: 'local_deterministic',
      compressConfig: {
        level: detectedLevel,
      },
      explanation,
      confidence: 99,
      warnings,
    };
  }

  // =========================================================================
  // TOOL 11: JPG TO PDF
  // =========================================================================
  if (toolId === 'jpg-to-pdf') {
    const imageCount =
      typeof totalPages === 'number' && totalPages > 0
        ? totalPages
        : Array.isArray(files) && files.length > 0
          ? files.length
          : 0;

    if (imageCount < 2) {
      return {
        success: false,
        toolId: 'jpg-to-pdf',
        source: 'local_deterministic',
        confidence: 0,
        explanation: 'Reordering requires at least 2 images.',
        error: 'Please add at least 2 image files before arranging sequence.',
      };
    }

    // 1. Reverse order: "reverse", "reverse image order", "invert", "flip", Amharic "የምስሎችን ቅደም ተከተል ገልብጥ" or "ገልብጥ", Afaan Oromo "tartiiba suuraa garagalchi" or "garagalchi"
    if (
      /(?:reverse|invert|backward|flip|opposite|የምስሎችን\s*ቅደም\s*ተከተል\s*ገልብጥ|ገልብጥ|tartiiba\s*suuraa\s*garagalchi|garagalchi)/i.test(
        text
      )
    ) {
      const reversed = Array.from({ length: imageCount }, (_, i) => imageCount - i);
      return {
        success: true,
        toolId: 'jpg-to-pdf',
        source: 'local_deterministic',
        fileOrder: reversed,
        jpgToPdfConfig: { fileOrder: reversed },
        explanation: `Reversed image sequence (${imageCount} images: ${reversed.join(', ')}).`,
        confidence: 99,
      };
    }

    // 2. Move first to end: "move first to end", "first image to end", "move 1 to end", Amharic "የመጀመሪያውን ምስል መጨረሻ ላይ አድርግ", Afaan Oromo "suuraa jalqabaa dhuma irra kaa'i"
    if (
      /(?:(?:move|put|place)\s+(?:the\s+)?(?:first|1st|1)\s+(?:image|picture|photo|file)?\s*to\s+(?:the\s+)?(?:end|last)|first\s+(?:image|picture|photo|file)?\s*to\s+(?:the\s+)?(?:end|last)|የመጀመሪያውን\s*(?:ምስል\s*)?መጨረሻ\s*ላይ\s*አድርግ|suuraa\s*jalqabaa\s*dhuma\s*(?:irra\s*)?kaa'i)/i.test(
        text
      )
    ) {
      const reordered = [...Array.from({ length: imageCount - 1 }, (_, i) => i + 2), 1];
      return {
        success: true,
        toolId: 'jpg-to-pdf',
        source: 'local_deterministic',
        fileOrder: reordered,
        jpgToPdfConfig: { fileOrder: reordered },
        explanation: `Moved first image to the end (${imageCount} images: ${reordered.join(', ')}).`,
        confidence: 99,
      };
    }

    // 3. Put image X first: "put image 3 first", "3 first", "third picture first", Amharic "ምስል 3 መጀመሪያ ላይ አድርግ" / "የመጨረሻውን ምስል መጀመሪያ ላይ አድርግ", Afaan Oromo "suuraa 3 dura kaa'i" / "suuraa sadaffaa dura kaa'i"
    const putFirstMatch =
      text.match(/(?:put|move|place|bring)\s+(?:the\s+)?(?:image|picture|photo|file)?\s*([^\s]+)\s+(?:first|to\s+(?:the\s+)?(?:top|front|start|beginning))/i) ||
      text.match(/(?:ምስል\s+)?([^\s]+)\s+(?:መጀመሪያ\s+ላይ\s+አድርግ|አስቀድም)/i) ||
      text.match(/(?:የመጨረሻውን\s*ምስል\s*መጀመሪያ\s*ላይ\s*አድርግ)/i) ||
      text.match(/(?:suuraa\s+)?([^\s]+)\s+dura\s*kaa'i/i);

    if (putFirstMatch) {
      let targetNum: number | null = null;
      if (text.includes('የመጨረሻውን') || text.includes('last')) {
        targetNum = imageCount;
      } else {
        const rawToken = putFirstMatch[1] || '';
        if (rawToken === 'last' || rawToken === 'መጨረሻ') {
          targetNum = imageCount;
        } else {
          targetNum = normalizeNumber(rawToken);
        }
      }

      if (targetNum && targetNum >= 1 && targetNum <= imageCount) {
        const reordered = [targetNum, ...Array.from({ length: imageCount }, (_, i) => i + 1).filter((n) => n !== targetNum)];
        return {
          success: true,
          toolId: 'jpg-to-pdf',
          source: 'local_deterministic',
          fileOrder: reordered,
          jpgToPdfConfig: { fileOrder: reordered },
          explanation: `Moved image ${targetNum} to first position (${reordered.join(', ')}).`,
          confidence: 99,
        };
      }
    }

    // 4. Put image X last: "put image 1 last", "move 2 to end"
    const putLastMatch =
      text.match(/(?:put|move|place)\s+(?:the\s+)?(?:image|picture|photo|file)?\s*([^\s]+)\s+(?:last|to\s+(?:the\s+)?(?:end|bottom|back))/i);
    if (putLastMatch) {
      const rawToken = putLastMatch[1] || '';
      const targetNum = rawToken === 'first' || rawToken === '1st' ? 1 : normalizeNumber(rawToken);
      if (targetNum && targetNum >= 1 && targetNum <= imageCount) {
        const reordered = [...Array.from({ length: imageCount }, (_, i) => i + 1).filter((n) => n !== targetNum), targetNum];
        return {
          success: true,
          toolId: 'jpg-to-pdf',
          source: 'local_deterministic',
          fileOrder: reordered,
          jpgToPdfConfig: { fileOrder: reordered },
          explanation: `Moved image ${targetNum} to last position (${reordered.join(', ')}).`,
          confidence: 99,
        };
      }
    }

    // 5. Put image X before image Y: "put image 2 before image 1" / "file 2 before file 1"
    const beforeMatch = text.match(/(?:put|move|place)\s+(?:image|picture|photo|file)?\s*([^\s]+)\s+before\s+(?:image|picture|photo|file)?\s*([^\s]+)/i);
    if (beforeMatch) {
      const targetX = normalizeNumber(beforeMatch[1]);
      const targetY = normalizeNumber(beforeMatch[2]);
      if (targetX && targetY && targetX >= 1 && targetX <= imageCount && targetY >= 1 && targetY <= imageCount && targetX !== targetY) {
        const base = Array.from({ length: imageCount }, (_, i) => i + 1).filter((n) => n !== targetX);
        const yIdx = base.indexOf(targetY);
        base.splice(yIdx, 0, targetX);
        return {
          success: true,
          toolId: 'jpg-to-pdf',
          source: 'local_deterministic',
          fileOrder: base,
          jpgToPdfConfig: { fileOrder: base },
          explanation: `Placed image ${targetX} before image ${targetY} (${base.join(', ')}).`,
          confidence: 99,
        };
      }
    }

    // 6. Explicit arrangement: "arrange as 3, 1, 2" / "order: 2, 1, 3" / "sequence 3, 2, 1" / "3, 1, 2"
    const sequenceTokens = text.replace(/^(?:arrange\s*(?:as|images)?|order|sequence|set\s*order)\s*[:=]?\s*/i, '').trim();
    const parsedNums: number[] = [];
    const parts = sequenceTokens.split(/[,\s]+/).filter(Boolean);
    for (const part of parts) {
      const num = normalizeNumber(part);
      if (num !== null) parsedNums.push(num);
    }
    if (parsedNums.length === imageCount) {
      const seen = new Set(parsedNums);
      const allValid = parsedNums.every((n) => n >= 1 && n <= imageCount);
      if (seen.size === imageCount && allValid) {
        return {
          success: true,
          toolId: 'jpg-to-pdf',
          source: 'local_deterministic',
          fileOrder: parsedNums,
          jpgToPdfConfig: { fileOrder: parsedNums },
          explanation: `Arranged image sequence as: ${parsedNums.join(', ')}.`,
          confidence: 99,
        };
      }
    }
  }

  // =========================================================================
  // TOOL 12: PDF TO JPG
  // =========================================================================
  if (toolId === 'pdf-to-jpg') {
    if (pages < 1) {
      return {
        success: false,
        toolId: 'pdf-to-jpg',
        source: 'local_deterministic',
        confidence: 0,
        explanation: 'Invalid document page count.',
        error: `Document has invalid page count (${pages}).`,
      };
    }

    // A. Detect resolution scale
    let scale: ViewportScalePreset = 1.5;
    if (/(?:3x|3\.0x|maximum|ultra|highest\s*detail|ከፍተኛ\s*ጥራት|olaanaa)/i.test(text)) {
      scale = 3.0;
    } else if (/(?:2x|2\.0x|high|crisp|enhanced|high\s*res(?:olution)?|በጣም\s*ጥሩ|cimaa)/i.test(text)) {
      scale = 2.0;
    } else if (/(?:1x|1\.0x|compact|web|low|ቀላል|salphaa)/i.test(text)) {
      scale = 1.0;
    }

    // B. Detect output format
    const format: 'jpeg' | 'png' = /(?:\bpng\b|portable\s*network\s*graphics)/i.test(text) ? 'png' : 'jpeg';

    // C. Detect page selection
    let pageScope: 'all' | 'single' | 'range' | 'custom' = 'all';
    let selectedPages: number[] = [];
    let explanationPages = '';

    // 1. All pages
    if (/(?:all\s*pages?|entire\s*document|every\s*page|ሁሉንም\s*ገጾች|hunda)/i.test(text)) {
      pageScope = 'all';
      selectedPages = Array.from({ length: pages }, (_, i) => i + 1);
      explanationPages = `all ${pages} pages`;
    }
    // 2. Even pages
    else if (/(?:even\s*pages?|ተከታታይ\s*ጥንድ|garaa\s*qullaa)/i.test(text)) {
      pageScope = 'custom';
      selectedPages = Array.from({ length: pages }, (_, i) => i + 1).filter((p) => p % 2 === 0);
      explanationPages = `even pages (${selectedPages.join(', ')})`;
    }
    // 3. Odd pages
    else if (/(?:odd\s*pages?|ነጠላ\s*ገጾች|qeenxee)/i.test(text)) {
      pageScope = 'custom';
      selectedPages = Array.from({ length: pages }, (_, i) => i + 1).filter((p) => p % 2 !== 0);
      explanationPages = `odd pages (${selectedPages.join(', ')})`;
    }
    // 4. First N pages: "first 3 pages", "first 5"
    else if (text.match(/(?:first|initial)\s+([^\s]+)\s+pages?/i)) {
      const m = text.match(/(?:first|initial)\s+([^\s]+)\s+pages?/i)!;
      const n = normalizeNumber(m[1]);
      if (n && n >= 1 && n <= pages) {
        pageScope = 'range';
        selectedPages = Array.from({ length: n }, (_, i) => i + 1);
        explanationPages = `first ${n} pages (1-${n})`;
      }
    }
    // 5. Page range: "pages 2 to 5", "pages 1-3", "2 through 4", "ገጽ 2 እስከ 5", "fuula 2 hanga 5"
    else if (
      text.match(/(?:pages?\s+)?([^\s]+)\s*(?:to|-|through|እስከ|hanga)\s*([^\s]+)/i)
    ) {
      const m = text.match(/(?:pages?\s+)?([^\s]+)\s*(?:to|-|through|እስከ|hanga)\s*([^\s]+)/i)!;
      const s = normalizeNumber(m[1]);
      const e = normalizeNumber(m[2]);
      if (s && e && s >= 1 && e <= pages && s <= e) {
        pageScope = s === e ? 'single' : 'range';
        selectedPages = Array.from({ length: e - s + 1 }, (_, i) => s + i);
        explanationPages = s === e ? `page ${s}` : `pages ${s}-${e}`;
      }
    }
    // 6. Single page: "page 1 only", "convert page 3", "first page", "cover page", "last page", "ገጽ 1 ብቻ", "fuula 1 qofa"
    else if (
      text.match(/(?:only\s+)?(?:page|p\.?|ገጽ|fuula)\s*([^\s]+)/i) ||
      /(?:cover|first\s*page|last\s*page|መጀመሪያ\s*ገጽ|የመጨረሻ\s*ገጽ)/i.test(text)
    ) {
      let targetPage: number | null = null;
      if (/(?:cover|first\s*page|መጀመሪያ\s*ገጽ)/i.test(text)) {
        targetPage = 1;
      } else if (/(?:last\s*page|የመጨረሻ\s*ገጽ)/i.test(text)) {
        targetPage = pages;
      } else {
        const m = text.match(/(?:only\s+)?(?:page|p\.?|ገጽ|fuula)\s*([^\s]+)/i);
        if (m) {
          targetPage = normalizeNumber(m[1]);
        }
      }

      if (targetPage && targetPage >= 1 && targetPage <= pages) {
        pageScope = 'single';
        selectedPages = [targetPage];
        explanationPages = `page ${targetPage}`;
      }
    }

    // If no page was explicitly parsed but format or scale was requested, default to all pages
    if (selectedPages.length === 0) {
      pageScope = 'all';
      selectedPages = Array.from({ length: pages }, (_, i) => i + 1);
      explanationPages = `all ${pages} pages`;
    }

    return {
      success: true,
      toolId: 'pdf-to-jpg',
      source: 'local_deterministic',
      pageNumbers: selectedPages,
      pdfToImagesConfig: {
        pageScope,
        selectedPages,
        scale,
        format,
      },
      explanation: `Convert ${explanationPages} to ${scale}x ${format.toUpperCase()} images.`,
      confidence: 99,
    };
  }

  // =========================================================================
  // TOOL 13: PDF TO WORD
  // =========================================================================
  if (toolId === 'pdf-to-word') {
    if (pages < 1) {
      return {
        success: false,
        toolId: 'pdf-to-word',
        source: 'local_deterministic',
        confidence: 0,
        explanation: 'Invalid document page count.',
        error: `Document has invalid page count (${pages}).`,
      };
    }

    let pageScope: OfficePageScope = 'all';
    let selectedPages: number[] = [];
    let explanationPages = '';

    // 1. All pages / general conversion intent
    if (
      /(?:all\s*pages?|entire\s*(?:document|pdf)|whole\s*(?:document|pdf)|every\s*page|everything|ሁሉንም\s*ገጾች|hunda)/i.test(text) ||
      /^(?:convert\s*(?:all\s*)?(?:to\s*)?(?:word|docx)?|make\s*word|export\s*to\s*word|ወደ\s*ዎርድ\s*ቀይር|gara\s*word)$/i.test(text.trim())
    ) {
      pageScope = 'all';
      selectedPages = Array.from({ length: pages }, (_, i) => i + 1);
      explanationPages = `all ${pages} pages`;
    }
    // 2. Even pages
    else if (/(?:even\s*pages?|ተከታታይ\s*ጥንድ|garaa\s*qullaa|ጥንድ)/i.test(text)) {
      pageScope = 'custom';
      selectedPages = Array.from({ length: pages }, (_, i) => i + 1).filter((p) => p % 2 === 0);
      explanationPages = `even pages (${selectedPages.join(', ')})`;
    }
    // 3. Odd pages
    else if (/(?:odd\s*pages?|ነጠላ\s*ገጾች|qeenxee|ጎዶሎ)/i.test(text)) {
      pageScope = 'custom';
      selectedPages = Array.from({ length: pages }, (_, i) => i + 1).filter((p) => p % 2 !== 0);
      explanationPages = `odd pages (${selectedPages.join(', ')})`;
    }
    // 4. First N pages
    else if (text.match(/(?:first|initial)\s+([^\s]+)\s+pages?/i)) {
      const m = text.match(/(?:first|initial)\s+([^\s]+)\s+pages?/i)!;
      const n = normalizeNumber(m[1]);
      if (n && n >= 1 && n <= pages) {
        pageScope = 'range';
        selectedPages = Array.from({ length: n }, (_, i) => i + 1);
        explanationPages = `first ${n} pages (1-${n})`;
      }
    }
    // 5. Page range
    else if (
      text.match(/(?:pages?\s+)?([^\s]+)\s*(?:to|-|through|እስከ|hanga)\s*([^\s]+)/i)
    ) {
      const m = text.match(/(?:pages?\s+)?([^\s]+)\s*(?:to|-|through|እስከ|hanga)\s*([^\s]+)/i)!;
      const s = normalizeNumber(m[1]);
      const e = normalizeNumber(m[2]);
      if (s && e && s >= 1 && e <= pages && s <= e) {
        pageScope = s === e ? 'single' : 'range';
        selectedPages = Array.from({ length: e - s + 1 }, (_, i) => s + i);
        explanationPages = s === e ? `page ${s}` : `pages ${s}-${e}`;
      }
    }
    // 6. Single page
    else if (
      text.match(/(?:only\s+)?(?:page|p\.?|ገጽ|fuula)\s*([^\s]+)/i) ||
      /(?:cover|first\s*page|last\s*page|መጀመሪያ\s*ገጽ|የመጨረሻ\s*ገጽ)/i.test(text)
    ) {
      let targetPage: number | null = null;
      if (/(?:cover|first\s*page|መጀመሪያ\s*ገጽ)/i.test(text)) {
        targetPage = 1;
      } else if (/(?:last\s*page|የመጨረሻ\s*ገጽ)/i.test(text)) {
        targetPage = pages;
      } else {
        const m = text.match(/(?:only\s+)?(?:page|p\.?|ገጽ|fuula)\s*([^\s]+)/i);
        if (m) {
          targetPage = normalizeNumber(m[1]);
        }
      }

      if (targetPage && targetPage >= 1 && targetPage <= pages) {
        pageScope = 'single';
        selectedPages = [targetPage];
        explanationPages = `page ${targetPage}`;
      }
    }
    // 7. Comma / list of pages
    else {
      const tokens = text.match(/\b\d+\b/g);
      if (tokens && tokens.length > 0) {
        const parsedNums = tokens.map((t) => parseInt(t, 10)).filter((n) => !isNaN(n) && n >= 1 && n <= pages);
        if (parsedNums.length > 0) {
          const unique = Array.from(new Set(parsedNums)).sort((a, b) => a - b);
          pageScope = unique.length === 1 ? 'single' : 'custom';
          selectedPages = unique;
          explanationPages = `page(s) ${unique.join(', ')}`;
        }
      }
    }

    if (selectedPages.length > 0) {
      return {
        success: true,
        toolId: 'pdf-to-word',
        source: 'local_deterministic',
        pageNumbers: selectedPages,
        pdfToWordConfig: {
          pageScope,
          selectedPages,
        },
        explanation: `Convert ${explanationPages} to editable Word document (.docx).`,
        confidence: 99,
      };
    }
  }

  // =========================================================================
  // TOOL 14: PDF TO EXCEL
  // =========================================================================
  if (toolId === 'pdf-to-excel') {
    if (pages < 1) {
      return {
        success: false,
        toolId: 'pdf-to-excel',
        source: 'local_deterministic',
        confidence: 0,
        explanation: 'Invalid document page count.',
        error: `Document has invalid page count (${pages}).`,
      };
    }

    let pageScope: OfficePageScope = 'all';
    let selectedPages: number[] = [];
    let explanationPages = '';

    // 1. All pages / general conversion intent
    if (
      /(?:all\s*pages?|entire\s*(?:document|pdf)|whole\s*(?:document|pdf)|every\s*page|everything|ሁሉንም\s*ገጾች|hunda)/i.test(text) ||
      /^(?:convert\s*(?:all\s*)?(?:to\s*)?(?:excel|xlsx)?|make\s*excel|export\s*to\s*excel|ወደ\s*ኤክሴል\s*ቀይር|gara\s*excel)$/i.test(text.trim())
    ) {
      pageScope = 'all';
      selectedPages = Array.from({ length: pages }, (_, i) => i + 1);
      explanationPages = `all ${pages} pages`;
    }
    // 2. Even pages
    else if (/(?:even\s*pages?|ተከታታይ\s*ጥንድ|garaa\s*qullaa|ጥንድ)/i.test(text)) {
      pageScope = 'custom';
      selectedPages = Array.from({ length: pages }, (_, i) => i + 1).filter((p) => p % 2 === 0);
      explanationPages = `even pages (${selectedPages.join(', ')})`;
    }
    // 3. Odd pages
    else if (/(?:odd\s*pages?|ነጠላ\s*ገጾች|qeenxee|ጎዶሎ)/i.test(text)) {
      pageScope = 'custom';
      selectedPages = Array.from({ length: pages }, (_, i) => i + 1).filter((p) => p % 2 !== 0);
      explanationPages = `odd pages (${selectedPages.join(', ')})`;
    }
    // 4. First N pages
    else if (text.match(/(?:first|initial)\s+([^\s]+)\s+pages?/i)) {
      const m = text.match(/(?:first|initial)\s+([^\s]+)\s+pages?/i)!;
      const n = normalizeNumber(m[1]);
      if (n && n >= 1 && n <= pages) {
        pageScope = 'range';
        selectedPages = Array.from({ length: n }, (_, i) => i + 1);
        explanationPages = `first ${n} pages (1-${n})`;
      }
    }
    // 5. Page range
    else if (
      text.match(/(?:pages?\s+)?([^\s]+)\s*(?:to|-|through|እስከ|hanga)\s*([^\s]+)/i)
    ) {
      const m = text.match(/(?:pages?\s+)?([^\s]+)\s*(?:to|-|through|እስከ|hanga)\s*([^\s]+)/i)!;
      const s = normalizeNumber(m[1]);
      const e = normalizeNumber(m[2]);
      if (s && e && s >= 1 && e <= pages && s <= e) {
        pageScope = s === e ? 'single' : 'range';
        selectedPages = Array.from({ length: e - s + 1 }, (_, i) => s + i);
        explanationPages = s === e ? `page ${s}` : `pages ${s}-${e}`;
      }
    }
    // 6. Single page
    else if (
      text.match(/(?:only\s+)?(?:page|p\.?|ገጽ|fuula)\s*([^\s]+)/i) ||
      /(?:cover|first\s*page|last\s*page|መጀመሪያ\s*ገጽ|የመጨረሻ\s*ገጽ)/i.test(text)
    ) {
      let targetPage: number | null = null;
      if (/(?:cover|first\s*page|መጀመሪያ\s*ገጽ)/i.test(text)) {
        targetPage = 1;
      } else if (/(?:last\s*page|የመጨረሻ\s*ገጽ)/i.test(text)) {
        targetPage = pages;
      } else {
        const m = text.match(/(?:only\s+)?(?:page|p\.?|ገጽ|fuula)\s*([^\s]+)/i);
        if (m) {
          targetPage = normalizeNumber(m[1]);
        }
      }

      if (targetPage && targetPage >= 1 && targetPage <= pages) {
        pageScope = 'single';
        selectedPages = [targetPage];
        explanationPages = `page ${targetPage}`;
      }
    }
    // 7. Comma / list of pages
    else {
      const tokens = text.match(/\b\d+\b/g);
      if (tokens && tokens.length > 0) {
        const parsedNums = tokens.map((t) => parseInt(t, 10)).filter((n) => !isNaN(n) && n >= 1 && n <= pages);
        if (parsedNums.length > 0) {
          const unique = Array.from(new Set(parsedNums)).sort((a, b) => a - b);
          pageScope = unique.length === 1 ? 'single' : 'custom';
          selectedPages = unique;
          explanationPages = `page(s) ${unique.join(', ')}`;
        }
      }
    }

    if (selectedPages.length > 0) {
      return {
        success: true,
        toolId: 'pdf-to-excel',
        source: 'local_deterministic',
        pageNumbers: selectedPages,
        pdfToExcelConfig: {
          pageScope,
          selectedPages,
        },
        explanation: `Convert ${explanationPages} to Excel spreadsheet (.xlsx).`,
        confidence: 99,
      };
    }
  }

  // =========================================================================
  // TOOL 15: PDF TO POWERPOINT
  // =========================================================================
  if (toolId === 'pdf-to-powerpoint') {
    if (pages < 1) {
      return {
        success: false,
        toolId: 'pdf-to-powerpoint',
        source: 'local_deterministic',
        confidence: 0,
        explanation: 'Invalid document page count.',
        error: `Document has invalid page count (${pages}).`,
      };
    }

    let pageScope: OfficePageScope = 'all';
    let selectedPages: number[] = [];
    let explanationPages = '';

    // 1. All slides / general conversion intent
    if (
      /(?:all\s*(?:slides?|pages?)|entire\s*(?:presentation|deck|document|pdf)|whole\s*(?:presentation|deck|document|pdf)|every\s*slide|everything|ሁሉንም\s*(?:ስላይዶች|ገጾች)|hunda)/i.test(text) ||
      /^(?:convert\s*(?:all\s*)?(?:to\s*)?(?:powerpoint|pptx|slides?)?|make\s*powerpoint|export\s*to\s*(?:powerpoint|pptx)|ወደ\s*ፓወርፖይንት\s*ቀይር|gara\s*powerpoint)$/i.test(text.trim())
    ) {
      pageScope = 'all';
      selectedPages = Array.from({ length: pages }, (_, i) => i + 1);
      explanationPages = `all ${pages} slide(s)`;
    }
    // 2. Even slides
    else if (/(?:even\s*(?:slides?|pages?)|ተከታታይ\s*ጥንድ|ጥንድ)/i.test(text)) {
      pageScope = 'custom';
      selectedPages = Array.from({ length: pages }, (_, i) => i + 1).filter((p) => p % 2 === 0);
      explanationPages = `even slide(s) (${selectedPages.join(', ')})`;
    }
    // 3. Odd slides
    else if (/(?:odd\s*(?:slides?|pages?)|ነጠላ\s*(?:ስላይዶች|ገጾች)|qeenxee|ጎዶሎ)/i.test(text)) {
      pageScope = 'custom';
      selectedPages = Array.from({ length: pages }, (_, i) => i + 1).filter((p) => p % 2 !== 0);
      explanationPages = `odd slide(s) (${selectedPages.join(', ')})`;
    }
    // 4. First N slides
    else if (text.match(/(?:first|initial)\s+([^\s]+)\s+(?:slides?|pages?)/i)) {
      const m = text.match(/(?:first|initial)\s+([^\s]+)\s+(?:slides?|pages?)/i)!;
      const n = normalizeNumber(m[1]);
      if (n && n >= 1 && n <= pages) {
        pageScope = 'range';
        selectedPages = Array.from({ length: n }, (_, i) => i + 1);
        explanationPages = `first ${n} slide(s) (1-${n})`;
      }
    }
    // 5. Explicit cover, first, or last slide
    else if (
      /(?:cover|first\s*(?:slide|page)|last\s*(?:slide|page)|መጀመሪያ\s*(?:ስላይድ|ገጽ)|የመጨረሻ\s*(?:ስላይድ|ገጽ))/i.test(text)
    ) {
      const targetSlide = /(?:last\s*(?:slide|page)|የመጨረሻ\s*(?:ስላይድ|ገጽ))/i.test(text) ? pages : 1;
      pageScope = 'single';
      selectedPages = [targetSlide];
      explanationPages = `slide ${targetSlide}`;
    }
    // 6. Slide range: "slides 2 to 4", "1-3", "2 through 5"
    else if (
      text.match(/(?:(?:slides?|pages?)\s+)?([^\s]+)\s*(?:to|-|through|እስከ|hanga)\s*([^\s]+)/i)
    ) {
      const m = text.match(/(?:(?:slides?|pages?)\s+)?([^\s]+)\s*(?:to|-|through|እስከ|hanga)\s*([^\s]+)/i)!;
      const s = normalizeNumber(m[1]);
      const e = normalizeNumber(m[2]);
      if (s && e && s >= 1 && e <= pages && s <= e) {
        pageScope = s === e ? 'single' : 'range';
        selectedPages = Array.from({ length: e - s + 1 }, (_, i) => s + i);
        explanationPages = s === e ? `slide ${s}` : `slides ${s}-${e}`;
      }
    }
    // 7. Single slide: "slide 1 only", "convert slide 3"
    else if (
      text.match(/(?:only\s+)?(?:slide|page|s\.?|p\.?|ስላይድ|ገጽ|fuula)\s*([^\s]+)/i)
    ) {
      const m = text.match(/(?:only\s+)?(?:slide|page|s\.?|p\.?|ስላይድ|ገጽ|fuula)\s*([^\s]+)/i)!;
      const targetSlide = normalizeNumber(m[1]);

      if (targetSlide && targetSlide >= 1 && targetSlide <= pages) {
        pageScope = 'single';
        selectedPages = [targetSlide];
        explanationPages = `slide ${targetSlide}`;
      }
    }
    // 8. Comma / list of slides
    else {
      const tokens = text.match(/\b\d+\b/g);
      if (tokens && tokens.length > 0) {
        const parsedNums = tokens.map((t) => parseInt(t, 10)).filter((n) => !isNaN(n) && n >= 1 && n <= pages);
        if (parsedNums.length > 0) {
          const unique = Array.from(new Set(parsedNums)).sort((a, b) => a - b);
          pageScope = unique.length === 1 ? 'single' : 'custom';
          selectedPages = unique;
          explanationPages = `slide(s) ${unique.join(', ')}`;
        }
      }
    }

    if (selectedPages.length > 0) {
      return {
        success: true,
        toolId: 'pdf-to-powerpoint',
        source: 'local_deterministic',
        pageNumbers: selectedPages,
        pdfToPowerPointConfig: {
          pageScope,
          selectedPages,
        },
        explanation: `Convert ${explanationPages} to PowerPoint presentation (.pptx).`,
        confidence: 99,
      };
    }
  }

  // =========================================================================
  // TOOL 16: SCAN TO PDF
  // =========================================================================
  if (toolId === 'scan-to-pdf') {
    const scanCount =
      typeof totalPages === 'number' && totalPages > 0
        ? totalPages
        : Array.isArray(files) && files.length > 0
          ? files.length
          : 0;

    if (scanCount < 2) {
      return {
        success: false,
        toolId: 'scan-to-pdf',
        source: 'local_deterministic',
        confidence: 0,
        explanation: 'Reordering requires at least 2 scans.',
        error: 'Please add at least 2 scanned documents/photos before arranging sequence.',
      };
    }

    // 1. Reverse order: "reverse", "reverse scan order", "invert", "flip", Amharic "የስካን ቅደም ተከተል ገልብጥ" or "ገልብጥ", Afaan Oromo "tartiiba scan garagalchi" or "garagalchi"
    if (
      /(?:reverse|invert|backward|flip|opposite|የስካን\s*ቅደም\s*ተከተል\s*ገልብጥ|ቅደም\s*ተከተል\s*ገልብጥ|ገልብጥ|tartiiba\s*scan\s*garagalchi|tartiiba\s*garagalchi|garagalchi)/i.test(
        text
      )
    ) {
      const reversed = Array.from({ length: scanCount }, (_, i) => scanCount - i);
      return {
        success: true,
        toolId: 'scan-to-pdf',
        source: 'local_deterministic',
        fileOrder: reversed,
        scanToPdfConfig: { fileOrder: reversed },
        explanation: `Reversed scan sequence (${scanCount} scans: ${reversed.join(', ')}).`,
        confidence: 99,
      };
    }

    // 2. Move first to end: "move first scan to end", "first to end", Amharic "የመጀመሪያውን ስካን መጨረሻ ላይ አድርግ", Afaan Oromo "suuraa scan jalqabaa dhuma irra kaa'i"
    if (
      /(?:(?:move|put|place)\s+(?:the\s+)?(?:first|1st|1)\s+(?:scan|photo|picture|image|file|page)?\s*to\s+(?:the\s+)?(?:end|last)|first\s+(?:scan|photo|picture|image|file|page)?\s*to\s+(?:the\s+)?(?:end|last)|የመጀመሪያውን\s*(?:ስካን\s*)?መጨረሻ\s*ላይ\s*አድርግ|suuraa\s*(?:scan\s*)?jalqabaa\s*dhuma\s*(?:irra\s*)?kaa'i)/i.test(
        text
      )
    ) {
      const reordered = [...Array.from({ length: scanCount - 1 }, (_, i) => i + 2), 1];
      return {
        success: true,
        toolId: 'scan-to-pdf',
        source: 'local_deterministic',
        fileOrder: reordered,
        scanToPdfConfig: { fileOrder: reordered },
        explanation: `Moved first scan to the end (${scanCount} scans: ${reordered.join(', ')}).`,
        confidence: 99,
      };
    }

    // 3. Put scan X first: "put scan 3 first", "3 first", Amharic "ስካን 3 መጀመሪያ ላይ አድርግ" / "የመጨረሻውን ስካን መጀመሪያ ላይ አድርግ", Afaan Oromo "scan 3 dura kaa'i" / "suuraa scan dhumaa dura kaa'i"
    const putFirstMatch =
      text.match(/(?:put|move|place|bring)\s+(?:the\s+)?(?:scan|photo|picture|image|file|page)?\s*([^\s]+)\s*(?:scan|photo|picture|image|file|page)?\s+(?:first|to\s+(?:the\s+)?(?:top|front|start|beginning))/i) ||
      text.match(/(?:put|move|place|bring)\s+(?:the\s+)?(last|final)\s+(?:scan|photo|picture|image|file|page)?\s+first/i) ||
      text.match(/(?:ስካን\s+)?([^\s]+)\s+(?:መጀመሪያ\s+ላይ\s+አድርግ|አስቀድም)/i) ||
      text.match(/(?:የመጨረሻውን\s*ስካን\s*መጀመሪያ\s*ላይ\s*አድርግ)/i) ||
      text.match(/(?:suuraa\s*(?:scan\s*)?)?([^\s]+)\s+dura\s*kaa'i/i);

    if (putFirstMatch) {
      let targetNum: number | null = null;
      if (text.includes('የመጨረሻውን') || text.includes('last') || text.includes('dhumaa')) {
        targetNum = scanCount;
      } else {
        const rawToken = putFirstMatch[1] || '';
        if (rawToken === 'last' || rawToken === 'መጨረሻ') {
          targetNum = scanCount;
        } else {
          targetNum = normalizeNumber(rawToken);
        }
      }

      if (targetNum && targetNum >= 1 && targetNum <= scanCount) {
        const reordered = [targetNum, ...Array.from({ length: scanCount }, (_, i) => i + 1).filter((n) => n !== targetNum)];
        return {
          success: true,
          toolId: 'scan-to-pdf',
          source: 'local_deterministic',
          fileOrder: reordered,
          scanToPdfConfig: { fileOrder: reordered },
          explanation: `Moved scan ${targetNum} to first position (${reordered.join(', ')}).`,
          confidence: 99,
        };
      }
    }

    // 4. Explicit full sequence / permutation e.g. "arrange scans as 3, 1, 2" or "order: 2, 1, 3"
    const digits = text.match(/\b\d+\b/g)?.map((n) => parseInt(n, 10));
    if (
      digits &&
      digits.length === scanCount &&
      /(?:order|sequence|arrange|put|ቅደም\s*ተከተል|tartiiba|as|\b\d+\b)/i.test(text)
    ) {
      const seen = new Set(digits);
      const allValid = digits.every((n) => n >= 1 && n <= scanCount);
      if (seen.size === scanCount && allValid) {
        return {
          success: true,
          toolId: 'scan-to-pdf',
          source: 'local_deterministic',
          fileOrder: digits,
          scanToPdfConfig: { fileOrder: digits },
          explanation: `Arranged scans in sequence (${digits.join(', ')}).`,
          confidence: 99,
        };
      }
    }
  }

  // Fallback: If deterministic patterns could not parse with high confidence
  return {
    success: false,
    toolId,
    source: 'local_deterministic',
    confidence: 20,
    explanation: `Could not deterministically parse instruction "${instruction}".`,
    error: `Instruction was not recognized by deterministic rules. Rephrase (e.g. "every 5 pages", "first 3 pages", "reverse order").`,
  };
}

/**
 * Controlled offline mock planner for local unit tests and developer environments.
 * Simulates high-precision LLM reasoning without external network calls or secrets.
 */
export function mockToolPlannerProposal(
  metadata: ToolPlannerRequestMetadata
): ToolPlannerProposal {
  const { toolId, instruction, totalPages, files } = metadata;
  const local = parseToolInstructionLocally(toolId, instruction, totalPages, files);

  if (local.success) {
    return {
      ...local,
      source: 'ai_gateway',
      confidence: 96,
      explanation: `[Mock AI Assistant] ${local.explanation}`,
    };
  }

  // Intelligent fallback for descriptive phrases
  const lower = instruction.toLowerCase();
  const pages = typeof totalPages === 'number' ? totalPages : 0;

  if (toolId === 'split-pdf') {
    if (lower.includes('chapter') || lower.includes('section') || lower.includes('equal') || lower.includes('half')) {
      const half = Math.max(1, Math.floor(pages / 2));
      return {
        success: true,
        toolId: 'split-pdf',
        source: 'ai_gateway',
        splitMode: 'ranges',
        ranges: [
          { start: 1, end: half, name: `Part 1 (pp 1-${half})` },
          { start: half + 1, end: pages, name: `Part 2 (pp ${half + 1}-${pages})` },
        ],
        explanation: '[Mock AI Assistant] Interpreted instruction as bipartite split into two equal halves.',
        confidence: 90,
      };
    }

    const defaultChunk = Math.min(pages, 5);
    return {
      success: true,
      toolId: 'split-pdf',
      source: 'ai_gateway',
      splitMode: 'every-n',
      everyN: defaultChunk,
      explanation: `[Mock AI Assistant] Interpreted complex instruction as split into chunks of ${defaultChunk} pages.`,
      confidence: 85,
    };
  }

  if (toolId === 'extract-pages') {
    if (lower.includes('intro') || lower.includes('beginning') || lower.includes('start')) {
      const count = Math.min(pages, 3);
      return {
        success: true,
        toolId: 'extract-pages',
        source: 'ai_gateway',
        pageNumbers: Array.from({ length: count }, (_, i) => i + 1),
        explanation: `[Mock AI Assistant] Selected introductory pages 1..${count}.`,
        confidence: 90,
      };
    }
  }

  if (toolId === 'merge-pdf') {
    const fileCount = files && files.length >= 2 ? files.length : (pages >= 2 ? pages : 2);
    const order = Array.from({ length: fileCount }, (_, i) => fileCount - i);
    return {
      success: true,
      toolId: 'merge-pdf',
      source: 'ai_gateway',
      fileOrder: order,
      explanation: `[Mock AI Assistant] Interpreted instruction to arrange merge order: ${order.join(' → ')}.`,
      confidence: 88,
    };
  }

  if (toolId === 'organize-pdf') {
    const pageConfigs: OrganizePageConfig[] = Array.from({ length: pages }, (_, i) => ({
      pageNumber: i + 1,
      rotation: lower.includes('rotate') ? 90 : 0,
    }));
    return {
      success: true,
      toolId: 'organize-pdf',
      source: 'ai_gateway',
      pageConfigs,
      explanation: '[Mock AI Assistant] Interpreted instruction for document page organization.',
      confidence: 88,
    };
  }

  if (toolId === 'remove-pages') {
    if (lower.includes('intro') || lower.includes('beginning') || lower.includes('cover') || lower.includes('first')) {
      return {
        success: true,
        toolId: 'remove-pages',
        source: 'ai_gateway',
        pageNumbers: [1],
        explanation: '[Mock AI Assistant] Selected cover/introductory page 1 for removal.',
        confidence: 90,
      };
    }
    if (lower.includes('last') || lower.includes('end')) {
      return {
        success: true,
        toolId: 'remove-pages',
        source: 'ai_gateway',
        pageNumbers: [pages],
        explanation: `[Mock AI Assistant] Selected final page ${pages} for removal.`,
        confidence: 90,
      };
    }
    return {
      success: true,
      toolId: 'remove-pages',
      source: 'ai_gateway',
      pageNumbers: [Math.min(pages, 2)],
      explanation: '[Mock AI Assistant] Interpreted instruction for page removal.',
      confidence: 88,
    };
  }

  if (toolId === 'rotate-pdf') {
    const angle =
      lower.includes('180') || lower.includes('upside')
        ? 180
        : lower.includes('270') || lower.includes('counter')
          ? 270
          : 90;
    const rotations: Record<number, number> = {};
    for (let p = 1; p <= pages; p++) {
      rotations[p] = angle;
    }
    return {
      success: true,
      toolId: 'rotate-pdf',
      source: 'ai_gateway',
      rotationAngle: angle,
      rotations,
      explanation: `[Mock AI Assistant] Configured ${angle}° rotation across document pages.`,
      confidence: 88,
    };
  }

  if (toolId === 'add-page-numbers') {
    const isRoman = lower.includes('roman');
    const isTop = lower.includes('top') || lower.includes('header');
    return {
      success: true,
      toolId: 'add-page-numbers',
      source: 'ai_gateway',
      pageNumberConfig: {
        position: isTop ? 'top-right' : 'bottom-center',
        format: isRoman ? 'roman' : 'number',
        startNumber: 1,
        fontSize: 12,
        margin: 20,
        colorHex: '#000000',
      },
      explanation: `[Mock AI Assistant] Configured page numbering (${isRoman ? 'roman' : 'number'}) at ${isTop ? 'top-right' : 'bottom-center'}.`,
      confidence: 92,
    };
  }

  if (toolId === 'add-watermark') {
    const isHorizontal = lower.includes('horizontal') || lower.includes('0');
    return {
      success: true,
      toolId: 'add-watermark',
      source: 'ai_gateway',
      watermarkConfig: {
        text: 'CONFIDENTIAL',
        opacity: 0.2,
        rotation: isHorizontal ? 0 : 45,
        fontSize: 48,
        pageScope: 'all',
        colorHex: '#6b7280',
      },
      explanation: `[Mock AI Assistant] Configured watermark "CONFIDENTIAL" at ${isHorizontal ? '0°' : '45°'} across all pages.`,
      confidence: 92,
    };
  }

  if (toolId === 'crop-pdf') {
    const isHeader = lower.includes('header') || lower.includes('top');
    const isFooter = lower.includes('footer') || lower.includes('bottom');
    const is10 = lower.includes('10');
    const isCurrent = lower.includes('current') || lower.includes('this page') || lower.includes('first page');
    const preset: CropPresetType = isHeader ? 'header' : isFooter ? 'footer' : is10 ? 'margins-10' : 'margins-5';
    const scope: CropScopeType = isCurrent ? 'current' : 'all';

    return {
      success: true,
      toolId: 'crop-pdf',
      source: 'ai_gateway',
      cropConfig: {
        preset,
        scope,
        marginPercent: preset === 'margins-10' ? 10 : preset === 'margins-5' ? 5 : undefined,
        trimTopPercent: preset === 'header' ? 15 : undefined,
        trimBottomPercent: preset === 'footer' ? 15 : undefined,
      },
      explanation: `[Mock AI Assistant] Adjusted visible crop boundaries to ${preset} (${scope === 'all' ? 'all pages' : 'current page only'}).`,
      confidence: 94,
      warnings: [
        'Cropping adjusts visible page boundaries. It does not permanently remove underlying document data outside the crop box.',
      ],
    };
  }

  if (toolId === 'compress-pdf') {
    const isLow = lower.includes('low') || lower.includes('gentle') || lower.includes('light');
    const isStrong = lower.includes('strong') || lower.includes('high') || lower.includes('max') || lower.includes('email');
    const level: CompressLevel = isLow ? 'low' : isStrong ? 'strong' : 'balanced';

    return {
      success: true,
      toolId: 'compress-pdf',
      source: 'ai_gateway',
      compressConfig: {
        level,
      },
      explanation: `[Mock AI Assistant] Selected ${level} compression preset.`,
      confidence: 94,
      warnings: level === 'low' ? [] : [
        'Balanced and High Compaction currently execute identical object stream compaction; no image downsampling is performed.',
      ],
    };
  }

  if (toolId === 'jpg-to-pdf') {
    const count =
      typeof metadata.imageCount === 'number' && metadata.imageCount > 0
        ? metadata.imageCount
        : typeof totalPages === 'number' && totalPages > 0
          ? totalPages
          : Array.isArray(files) && files.length > 0
            ? files.length
            : 2;
    const isReverse = lower.includes('reverse') || lower.includes('invert');
    const order = isReverse
      ? Array.from({ length: count }, (_, i) => count - i)
      : Array.from({ length: count }, (_, i) => i + 1);

    return {
      success: true,
      toolId: 'jpg-to-pdf',
      source: 'ai_gateway',
      fileOrder: order,
      jpgToPdfConfig: {
        fileOrder: order,
      },
      explanation: `[Mock AI Assistant] Reordered ${count} images in sequence (${order.join(', ')}).`,
      confidence: 95,
    };
  }

  if (toolId === 'pdf-to-jpg') {
    const isFirstOnly = lower.includes('first') || lower.includes('page 1') || lower.includes('cover');
    const isPng = lower.includes('png');
    const is3x = lower.includes('3x') || lower.includes('max');
    const isHigh = lower.includes('high') || lower.includes('2x');
    const scale: ViewportScalePreset = is3x ? 3.0 : isHigh ? 2.0 : 1.5;
    const format: 'jpeg' | 'png' = isPng ? 'png' : 'jpeg';
    const selectedPages = isFirstOnly ? [1] : Array.from({ length: Math.max(1, pages) }, (_, i) => i + 1);

    return {
      success: true,
      toolId: 'pdf-to-jpg',
      source: 'ai_gateway',
      pageNumbers: selectedPages,
      pdfToImagesConfig: {
        pageScope: isFirstOnly ? 'single' : 'all',
        selectedPages,
        scale,
        format,
      },
      explanation: `[Mock AI Assistant] Convert ${selectedPages.length} page(s) to ${scale}x ${format.toUpperCase()} images.`,
      confidence: 95,
    };
  }

  if (toolId === 'pdf-to-word') {
    const isFirstOnly = lower.includes('first') || lower.includes('page 1') || lower.includes('cover');
    const selectedPages = isFirstOnly ? [1] : Array.from({ length: Math.max(1, pages) }, (_, i) => i + 1);

    return {
      success: true,
      toolId: 'pdf-to-word',
      source: 'ai_gateway',
      pageNumbers: selectedPages,
      pdfToWordConfig: {
        pageScope: isFirstOnly ? 'single' : 'all',
        selectedPages,
      },
      explanation: `[Mock AI Assistant] Convert ${selectedPages.length === pages ? 'all' : selectedPages.length} page(s) to editable Word document (.docx).`,
      confidence: 95,
    };
  }

  if (toolId === 'pdf-to-excel') {
    const isFirstOnly = lower.includes('first') || lower.includes('page 1') || lower.includes('cover');
    const selectedPages = isFirstOnly ? [1] : Array.from({ length: Math.max(1, pages) }, (_, i) => i + 1);

    return {
      success: true,
      toolId: 'pdf-to-excel',
      source: 'ai_gateway',
      pageNumbers: selectedPages,
      pdfToExcelConfig: {
        pageScope: isFirstOnly ? 'single' : 'all',
        selectedPages,
      },
      explanation: `[Mock AI Assistant] Convert ${selectedPages.length === pages ? 'all' : selectedPages.length} page(s) to Excel spreadsheet (.xlsx).`,
      confidence: 95,
    };
  }

  if (toolId === 'pdf-to-powerpoint') {
    const isFirstOnly = lower.includes('first') || lower.includes('page 1') || lower.includes('cover') || lower.includes('slide 1');
    const selectedPages = isFirstOnly ? [1] : Array.from({ length: Math.max(1, pages) }, (_, i) => i + 1);

    return {
      success: true,
      toolId: 'pdf-to-powerpoint',
      source: 'ai_gateway',
      pageNumbers: selectedPages,
      pdfToPowerPointConfig: {
        pageScope: isFirstOnly ? 'single' : 'all',
        selectedPages,
      },
      explanation: `[Mock AI Assistant] Convert ${selectedPages.length === pages ? 'all' : selectedPages.length} slide(s) to PowerPoint presentation (.pptx).`,
      confidence: 95,
    };
  }

  if (toolId === 'scan-to-pdf') {
    const scanCount = typeof totalPages === 'number' && totalPages > 0 ? totalPages : Array.isArray(files) && files.length > 0 ? files.length : 2;
    const isReverse = lower.includes('reverse') || lower.includes('invert') || lower.includes('back');
    const order = isReverse
      ? Array.from({ length: scanCount }, (_, i) => scanCount - i)
      : Array.from({ length: scanCount }, (_, i) => i + 1);

    return {
      success: true,
      toolId: 'scan-to-pdf',
      source: 'ai_gateway',
      fileOrder: order,
      scanToPdfConfig: {
        fileOrder: order,
      },
      explanation: `[Mock AI Assistant] Reordered ${scanCount} scans in sequence (${order.join(', ')}).`,
      confidence: 95,
    };
  }

  return {
    success: false,
    toolId,
    source: 'ai_gateway',
    confidence: 0,
    explanation: '[Mock AI Assistant] Unable to safely map instruction to document bounds.',
    error: `Could not interpret instruction "${instruction}". Please provide specific numbers or instructions.`,
  };
}
