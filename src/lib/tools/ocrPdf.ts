import { getPdfJs, getPdfJsDocumentParams } from '../pdfReader';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { imagesToPdf } from '../pdfEngine';
import { PageTextData } from '@/types';
import { extractTocEntries, findTocPageNumbers, isGenuineHeading } from '../detector';

/** Apply an explicit Tesseract parameter set to a worker. Kept injectable so
 * the Unit Cutter's page-layout configuration can be regression-tested without
 * downloading traineddata or starting a browser worker.
 */
export async function applyUnitCutterOcrParameters<TParameters extends Record<string, unknown>>(
  worker: { setParameters: (parameters: TParameters) => Promise<unknown> },
  parameters: TParameters
): Promise<void> {
  await worker.setParameters(parameters);
}

/** Maximum time allowed for an on-demand Tesseract language model to initialize. */
export const OCR_WORKER_STARTUP_TIMEOUT_MS = 120_000;
export const UNIT_CUTTER_OCR_PAGE_TIMEOUT_MS = 90_000;

/**
 * Tesseract emits phase-local progress events that can restart from zero.
 * Keep the page-level progress monotonic while still allowing fractional
 * within-page recognition progress.
 */
export function createMonotonicOcrProgressReporter(
  onProgress: ((current: number, total: number, status: string) => void) | undefined,
  total: number
): (current: number, status: string) => void {
  const safeTotal = Number.isFinite(total) ? Math.max(0, Math.floor(total)) : 0;
  let highestProgress = 0;

  return (current, status) => {
    const candidate = Number.isFinite(current)
      ? Math.max(0, Math.min(safeTotal, current))
      : highestProgress;
    highestProgress = Math.max(highestProgress, candidate);
    onProgress?.(highestProgress, safeTotal, status);
  };
}

type TerminableOcrWorker = { terminate: () => Promise<unknown> };

/**
 * Bound the worker/model startup wait and make cancellation effective while
 * Tesseract downloads traineddata. Tesseract's createWorker startup is not
 * directly abortable, so a worker that resolves after timeout/cancellation is
 * immediately terminated instead of being left running in the background.
 */
export async function awaitOcrWorkerStartup<TWorker extends TerminableOcrWorker>(
  workerPromise: Promise<TWorker>,
  signal?: AbortSignal,
  timeoutMs = OCR_WORKER_STARTUP_TIMEOUT_MS
): Promise<TWorker> {
  const makeAbortError = () => {
    const error = new Error('OCR was cancelled while loading the language model.');
    error.name = 'AbortError';
    return error;
  };

  if (signal?.aborted) throw makeAbortError();
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error('OCR worker startup timeout must be a positive finite number.');
  }

  let timedOut = false;
  let cancelled = false;
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let abortListener: (() => void) | undefined;

  const monitoredWorkerPromise = workerPromise.then(async (worker) => {
    if (timedOut || cancelled || signal?.aborted) {
      try {
        await worker.terminate();
      } catch {
        // Cleanup is best-effort; preserve the timeout/cancellation result.
      }
      if (timedOut) {
        throw new Error(
          `OCR language model download did not finish within ${timeoutMs} ms. Check your internet connection and retry.`
        );
      }
      throw makeAbortError();
    }
    return worker;
  });

  const startupGates: Array<Promise<TWorker>> = [
    monitoredWorkerPromise,
    new Promise<never>((_, reject) => {
      timeoutId = setTimeout(() => {
        timedOut = true;
        reject(
          new Error(
            `OCR language model download did not finish within ${timeoutMs} ms. Check your internet connection and retry.`
          )
        );
      }, timeoutMs);
    }),
  ];

  if (signal) {
    startupGates.push(
      new Promise<never>((_, reject) => {
        abortListener = () => {
          cancelled = true;
          reject(makeAbortError());
        };
        signal.addEventListener('abort', abortListener, { once: true });
        if (signal.aborted) abortListener();
      })
    );
  }

  try {
    return await Promise.race(startupGates);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
    if (signal && abortListener) signal.removeEventListener('abort', abortListener);
  }
}

export interface OcrOptions {
  signal?: AbortSignal;
  bilingual?: boolean;
}

export interface OcrResult {
  filename: string;
  bytes: Uint8Array | null;
  transcriptText: string;
  transcriptFilename: string;
  totalPages: number;
  recognizedCharCount: number;
  verifiedSearchable: boolean;
  hasEthiopicCharacters: boolean;
  recognizedEthiopicCharacterCount: number;
  verifiedEthiopicCharacterCount: number;
  success: boolean;
  hasReadableText: boolean;
  disclaimer: string;
  recommendation?: string;
  pages: PageTextData[];
}

/** A searchable OCR PDF passes only when every recognized Ethiopic character
 * can be extracted again from the saved PDF. A partial match must use the
 * complete UTF-8 transcript fallback rather than being labeled searchable.
 */
export function isOcrSearchLayerVerified(
  verifiedTextCount: number,
  hasEthiopicCharacters: boolean,
  recognizedEthiopicText: string,
  verifiedEthiopicText: string,
): boolean {
  if (!Number.isFinite(verifiedTextCount) || verifiedTextCount <= 0) return false;
  if (!hasEthiopicCharacters) return true;
  return recognizedEthiopicText.length > 0 &&
    verifiedEthiopicText === recognizedEthiopicText;
}

export interface PreparedOcrInput {
  pdfBuffer: ArrayBuffer;
  inputWasImage: boolean;
}

/**
 * PDF.js consumes a PDF document, not raw image bytes. Normalize supported
 * image signatures through the same imagesToPdf path used by the UI before
 * OCR starts. PDF inputs pass through byte-for-byte.
 */
export async function prepareOcrPdfInput(
  inputBuffer: ArrayBuffer,
  baseName: string
): Promise<PreparedOcrInput> {
  if (!(inputBuffer instanceof ArrayBuffer) || inputBuffer.byteLength === 0) {
    throw new Error('OCR input is empty or is not an ArrayBuffer.');
  }

  const rawBytes = new Uint8Array(inputBuffer);
  const isPng =
    rawBytes.length > 8 &&
    rawBytes[0] === 0x89 &&
    rawBytes[1] === 0x50 &&
    rawBytes[2] === 0x4e &&
    rawBytes[3] === 0x47;
  const isJpg =
    rawBytes.length > 3 &&
    rawBytes[0] === 0xff &&
    rawBytes[1] === 0xd8 &&
    rawBytes[2] === 0xff;
  const isWebp =
    rawBytes.length > 12 &&
    rawBytes[0] === 0x52 &&
    rawBytes[1] === 0x49 &&
    rawBytes[2] === 0x46 &&
    rawBytes[3] === 0x46 &&
    rawBytes[8] === 0x57 &&
    rawBytes[9] === 0x45 &&
    rawBytes[10] === 0x42 &&
    rawBytes[11] === 0x50;

  if (!isPng && !isJpg && !isWebp) {
    return { pdfBuffer: inputBuffer, inputWasImage: false };
  }

  const extension = isPng ? 'png' : isWebp ? 'webp' : 'jpg';
  const compiledBytes = await imagesToPdf([
    { buffer: inputBuffer, name: baseName + '.' + extension },
  ]);
  const pdfBuffer = compiledBytes.buffer.slice(
    compiledBytes.byteOffset,
    compiledBytes.byteOffset + compiledBytes.byteLength
  ) as ArrayBuffer;

  // Verify the normalized output before handing it to the OCR renderer.
  const normalizedPdf = await PDFDocument.load(pdfBuffer);
  if (normalizedPdf.getPageCount() !== 1) {
    throw new Error('Image-to-PDF preparation failed: expected one PDF page for the uploaded image.');
  }

  return { pdfBuffer, inputWasImage: true };
}

/**
 * Lazy-loads Tesseract.js in a Web Worker, performs optical character recognition
 * on scanned/image PDF pages, injects a searchable text layer, and preserves the
 * complete OCR engine transcript as UTF-8 without silently removing Ethiopic/Amharic characters.
 *
 * If zero characters are recognized, honestly reports failure and scan recommendations
 * without throwing unhandled exceptions or generating fake OCR results.
 */
function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    const err = new Error('OCR cancelled by user.');
    err.name = 'AbortError';
    throw err;
  }
}

export async function awaitUnitCutterOcrPage<T>(
  jobPromise: Promise<T>,
  pageNumber: number,
  signal?: AbortSignal,
  timeoutMs = UNIT_CUTTER_OCR_PAGE_TIMEOUT_MS
): Promise<T> {
  throwIfAborted(signal);
  let timeoutId: ReturnType<typeof setTimeout> | undefined;
  let abortListener: (() => void) | undefined;
  const gates: Promise<T>[] = [jobPromise];
  gates.push(new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error(
      'OCR recognition timed out on physical page ' + pageNumber +
      ' after ' + timeoutMs + ' ms. Cancel OCR and retry, or use Manual Split for this document.'
    )), timeoutMs);
  }));
  if (signal) {
    gates.push(new Promise<never>((_, reject) => {
      abortListener = () => {
        const err = new Error('OCR cancelled by user.');
        err.name = 'AbortError';
        reject(err);
      };
      signal.addEventListener('abort', abortListener, { once: true });
      if (signal.aborted) abortListener();
    }));
  }
  try {
    return await Promise.race(gates);
  } finally {
    if (timeoutId !== undefined) clearTimeout(timeoutId);
    if (signal && abortListener) signal.removeEventListener('abort', abortListener);
  }
}

function hasUsableExtractedPageText(page: PageTextData | undefined): boolean {
  if (!page || !page.hasSubstantialText) return false;
  const text = (page.rawText || page.lines.join('\n')).replace(/\s/g, '');
  return text.length >= 20;
}

export const UNIT_CUTTER_OCR_FULL_PAGE_COUNT = 40;
export const UNIT_CUTTER_OCR_UPPER_REGION_RATIO = 0.65;
export const UNIT_CUTTER_OCR_BODY_SCALE = 1.6;

export interface UnitCutterOcrRectangle {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Preserve full-page OCR for front matter and multi-page contents. Later
 * pages are searched in the upper 65% first; likely chapter-opening pages
 * receive a full-page confirmation pass before heading detection.
 */
export function getUnitCutterOcrRectangle(
  pageNumber: number,
  canvasWidth: number,
  canvasHeight: number
): UnitCutterOcrRectangle | undefined {
  if (pageNumber <= UNIT_CUTTER_OCR_FULL_PAGE_COUNT) return undefined;
  return {
    left: 0,
    top: 0,
    width: Math.max(1, Math.floor(canvasWidth)),
    height: Math.max(1, Math.min(
      Math.floor(canvasHeight),
      Math.ceil(canvasHeight * UNIT_CUTTER_OCR_UPPER_REGION_RATIO)
    )),
  };
}

/** Detect a likely physical chapter/unit opening in the upper-page OCR pass. */
export function isUnitCutterOcrHeadingCandidate(rawText: string): boolean {
  const lines = rawText.split(/\r?\n/).map((line) => line.normalize('NFKC').trim()).filter(Boolean);
  if (lines.some((line, index) => isGenuineHeading(line, index, lines.length))) return true;
  if (lines.some((line) => /^UNIT\s+OBJECTIVES?\b/i.test(line))) return true;

  // Unit-opening pages in the supplied Grade 9 scan often place a standard
  // Learning Outcomes lead directly below an OCR-damaged/partly missing title.
  // Use that stable physical-page marker to request full-page corroboration.
  if (lines.some((line) =>
    /^(?:AT\s+THE\s+END\s+OF\s+(?:THIS\s+)?UNIT|LEARNING\s+OUTCOMES?)\b/i.test(line)
  )) return true;

  return lines.some((line) =>
    /^(?:UNIT|CHAPTER|CHAP\.?|MODULE|PART|BOOK|LESSON|SURA|SEHEMU|KITENGO|SOMO)\b(?:\s|[:.\-–—]|$)/i.test(line) ||
    /^[\s\p{P}\p{S}]{0,5}\d{1,3}[SBI]?\s*[.)]\s*[\p{L}]/iu.test(line) ||
    /^第\s*[0-9一二三四五六七八九十百]+\s*(?:单元|章|课|部分|节|單元|課|部)/u.test(line) ||
    /^제\s*[0-9一二三四五六七八九十百]+\s*(?:단원|장|과|부)/u.test(line)
  );
}

export const UNIT_CUTTER_TOC_DISCOVERY_PAGE_COUNT = 20;
export const UNIT_CUTTER_TOC_DISCOVERY_SCALE = 1.6;
export const UNIT_CUTTER_TOC_CONFIRMATION_SCALE = 1.6;

export interface UnitCutterTocOcrCandidate {
  numberValue: number;
  numberRaw: string;
  title: string;
  printedPage: number;
  pageNumberInferred: boolean;
  physicalPage: number;
}

/** Stable unit-opening text used when the chapter title itself is OCR-damaged. */
export function hasUnitCutterLearningOutcomesMarker(rawText: string): boolean {
  return rawText.split(/\r?\n/).some((line) =>
    /^(?:AT\s+THE\s+END\s+OF\s+(?:THIS\s+)?UNIT|UNIT\s+OUTCOMES?|UNIT\s+OBJECTIVES?|LEARNING\s+OUTCOMES?|LEARNING\s+OBJECTIVES)\b/i.test(
      line.normalize('NFKC').trim()
    )
  );
}

function hasTocTitleEvidence(rawText: string, tocTitle: string, numberRaw: string): boolean {
  const numberIndex = tocTitle.toLocaleLowerCase().indexOf(numberRaw.toLocaleLowerCase());
  const title = numberIndex >= 0
    ? tocTitle.slice(numberIndex + numberRaw.length).replace(/^[^\p{L}\p{N}]+/u, '')
    : tocTitle;
  const tokens = title.normalize('NFKC').toLocaleLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((token) => token.length >= 3);
  if (tokens.length === 0) return false;
  const normalizedText = rawText.normalize('NFKC').toLocaleLowerCase();
  const matched = tokens.filter((token) => normalizedText.includes(token)).length;
  return matched >= Math.min(2, tokens.length);
}

/**
 * Some textbooks list unit titles without a "Unit 1" prefix and follow each
 * title with lettered rows such as "1A Listening Skills". Use only on known
 * TOC pages and only when at least two child rows corroborate one unit number.
 */
function extractUnnumberedUnitTocEntries(
  pages: PageTextData[],
  tocPages: Set<number>
): ReturnType<typeof extractTocEntries> {
  const entries: ReturnType<typeof extractTocEntries> = [];
  for (const page of pages) {
    if (!tocPages.has(page.pageNumber)) continue;
    for (let lineIndex = 0; lineIndex < page.lines.length; lineIndex += 1) {
      const line = page.lines[lineIndex].normalize('NFKC').trim();
      const sameLineMatch = line.match(/^(.+?)\s+([0-9]{1,4})\s*$/);
      const splitLinePage = !sameLineMatch
        ? page.lines[lineIndex + 1]?.normalize('NFKC').trim().match(/^([0-9]{1,4})$/)
        : null;
      if (!sameLineMatch && !splitLinePage) continue;

      // PDF.js may reconstruct a TOC title and its right-aligned printed page
      // number as separate text lines. Support both forms without guessing:
      // the following numbered A-F rows must still corroborate a unit number.
      const rawTitle = sameLineMatch ? sameLineMatch[1] : line;
      const title = rawTitle
        .replace(/[.\s_…]+$/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      const printedPage = Number(sameLineMatch ? sameLineMatch[2] : splitLinePage?.[1]);
      const childStartLine = sameLineMatch ? lineIndex + 1 : lineIndex + 2;
      if (
        title.length < 4 || title.length > 100 ||
        !Number.isInteger(printedPage) || printedPage < 1 ||
        /^\s*[0-9]/.test(title) ||
        /^(?:UNIT|CHAPTER|MODULE|LESSON|PART|APPENDIX)\b/i.test(title)
      ) continue;
      const childSuffixes = new Set<string>();
      let unitNumber: number | null = null;
      for (let look = childStartLine; look < Math.min(page.lines.length, childStartLine + 15); look += 1) {
        const childLine = page.lines[look].normalize('NFKC').trim();
        const lettered = childLine.match(/^([0-9]{1,2})([A-F])\b/i);
        const decimal = childLine.match(/^([0-9]{1,2})\.([0-9]{1,2})\b/);
        const child = lettered || decimal;
        if (!child) continue;
        const childNumber = Number(child[1]);
        if (!Number.isInteger(childNumber) || childNumber < 1 || childNumber > 100) continue;
        if (unitNumber === null) unitNumber = childNumber;
        if (unitNumber !== childNumber) break;
        childSuffixes.add(lettered ? lettered[2].toUpperCase() : child[2]);
      }
      if (unitNumber === null || childSuffixes.size < 2) continue;
      const numberRaw = String(unitNumber);
      entries.push({
        prefix: 'Unit',
        numberValue: unitNumber,
        numberRaw,
        title: 'Unit ' + numberRaw + ' – ' + title,
        printedPage,
        pageNumberInferred: false,
        matchedLine: line,
        sourcePageNumber: page.pageNumber,
        level: 1,
      });
    }
  }
  return entries;
}

/**
 * Build a contents-guided page plan. The first physical chapter is used only
 * to propose an offset; the offset is accepted by the caller only after every
 * contents-listed opening has physical heading / Learning Outcomes evidence.
 */
export function createUnitCutterTocOcrPlan(
  discoveryPages: PageTextData[],
  totalPages: number
): {
  offset: number;
  firstOpeningPage: number;
  tocPages: number[];
  candidates: UnitCutterTocOcrCandidate[];
  candidatePages: number[];
} | null {
  if (discoveryPages.length === 0 || totalPages < 2) return null;

  const tocPages = findTocPageNumbers(discoveryPages);
  if (tocPages.size === 0) return null;

  const numberedEntries = extractTocEntries(discoveryPages, tocPages);
  const numberedUnitIds = new Set(numberedEntries.filter((entry) => entry.level === 1).map((entry) => entry.numberValue));
  const unnumberedEntries = extractUnnumberedUnitTocEntries(discoveryPages, tocPages)
    .filter((entry) => !numberedUnitIds.has(entry.numberValue));
  const entries = [...numberedEntries, ...unnumberedEntries]
    .filter((entry) =>
      entry.level === 1 &&
      entry.numberValue > 0 &&
      (
        (Number.isFinite(entry.printedPage) && Number(entry.printedPage) > 0) ||
        (entry.numberValue === 1 && entry.pageNumberInferred === true)
      )
    )
    .sort((a, b) => a.numberValue - b.numberValue || Number(a.printedPage) - Number(b.printedPage));

  const uniqueEntries = new Map<number, (typeof entries)[number]>();
  for (const entry of entries) {
    const existing = uniqueEntries.get(entry.numberValue);
    if (
      !existing ||
      (existing.pageNumberInferred === true && entry.pageNumberInferred !== true) ||
      (entry.title.length > existing.title.length &&
        entry.pageNumberInferred === existing.pageNumberInferred)
    ) {
      uniqueEntries.set(entry.numberValue, entry);
    }
  }

  const orderedEntries = Array.from(uniqueEntries.values())
    .sort((a, b) => a.numberValue - b.numberValue);
  if (orderedEntries.length < 3) return null;

  const firstEntry = orderedEntries[0];
  const tocEndPage = Math.max(...Array.from(tocPages));
  const firstOpening = discoveryPages
    .filter((page) => page.pageNumber > tocEndPage)
    .sort((a, b) => a.pageNumber - b.pageNumber)
    .find((page) => {
      const hasMatchingHeading = page.lines.some((line, index) => {
        const match = isGenuineHeading(line, index, page.lines.length);
        return match?.level === 1 && match.numberValue === firstEntry.numberValue;
      });
      const hasPhysicalLearningOutcomes = hasUnitCutterLearningOutcomesMarker(page.rawText);
      return hasMatchingHeading || (
        hasPhysicalLearningOutcomes &&
        (
          hasTocTitleEvidence(page.rawText, firstEntry.title, firstEntry.numberRaw) ||
          (firstEntry.numberValue === 1 && firstEntry.pageNumberInferred === true)
        )
      );
    });

  if (!firstOpening) return null;
  const firstPrintedPage = Number.isFinite(firstEntry.printedPage)
    ? Number(firstEntry.printedPage)
    : firstEntry.numberValue === 1 && firstEntry.pageNumberInferred === true
      ? 1
      : null;
  if (firstPrintedPage === null) return null;
  const offset = firstOpening.pageNumber - firstPrintedPage;
  if (!Number.isInteger(offset) || offset < 0 || offset > 80) return null;

  const candidates: UnitCutterTocOcrCandidate[] = orderedEntries
    .flatMap((entry) => {
      const printedPage = Number.isFinite(entry.printedPage)
        ? Number(entry.printedPage)
        : entry.numberValue === 1 && entry.pageNumberInferred === true
          ? 1
          : null;
      if (printedPage === null) return [];
      return [{
        numberValue: entry.numberValue,
        numberRaw: entry.numberRaw,
        title: entry.title,
        printedPage,
        pageNumberInferred: entry.pageNumberInferred === true || entry.printedPage === undefined,
        physicalPage: printedPage + offset,
      }];
    })
    .filter((candidate) =>
      candidate.physicalPage >= 1 && candidate.physicalPage <= totalPages
    );

  const candidatePages = Array.from(new Set(candidates.map((candidate) => candidate.physicalPage)))
    .sort((a, b) => a - b);
  const explicitCandidates = candidates.filter((candidate) => !candidate.pageNumberInferred);
  if (candidatePages.length < 3 || explicitCandidates.length < 2) return null;

  return {
    offset,
    firstOpeningPage: firstOpening.pageNumber,
    tocPages: Array.from(tocPages).sort((a, b) => a - b),
    candidates,
    candidatePages,
  };
}

/** Confirm a contents-predicted physical page, recovering a damaged title only
 * when the independent physical Learning Outcomes marker is present. */
export function confirmUnitCutterTocPhysicalHeading(
  page: PageTextData,
  candidate: UnitCutterTocOcrCandidate
): boolean {
  const headingMatches = page.lines.map((line, index) => ({
    index,
    line,
    match: isGenuineHeading(line, index, page.lines.length),
  }));
  const matchingHeading = headingMatches.find(({ match }) =>
    match?.level === 1 && match.numberValue === candidate.numberValue
  );
  const recognizedHeading = Boolean(matchingHeading);
  const conflictingHeadingIndexes = new Set(
    headingMatches
      .filter(({ match }) =>
        match?.level === 1 && match.numberValue !== candidate.numberValue
      )
      .map(({ index }) => index)
  );

  // Large decorative numerals are occasionally misread (e.g. UNIT 2 as
  // UNIT 4). Never leave that contradictory Level-1 heading beside the
  // TOC-derived recovery label. Remove it only when the scanned title itself
  // independently matches the corresponding contents entry.
  if (conflictingHeadingIndexes.size > 0) {
    const titleMatches = hasTocTitleEvidence(page.rawText, candidate.title, candidate.numberRaw);
    if (!titleMatches) return false;
    page.lines = page.lines.filter((_, index) => !conflictingHeadingIndexes.has(index));
    page.rawText = page.lines.join('\n');
  }

  if (recognizedHeading) {
    const matched = matchingHeading!.match!;
    const headingLabel = matched.prefix + ' ' + matched.numberRaw;
    const titleRemainder = matched.title.startsWith(headingLabel)
      ? matched.title.slice(headingLabel.length).replace(/^[\s:.\-–—]+/u, '').trim()
      : matched.title;
    const meaningfulTitleCharacters = Array.from(
      titleRemainder.matchAll(/[\p{L}\p{N}]/gu)
    ).length;

    // A correctly recognized unit numeral does not guarantee that OCR read
    // its title. For example, the real Grade 11 scan produced "UNIT 2 – )"
    // and "UNIT 5" on pages whose contents entries and Unit Objectives
    // markers independently identify the correct titles. Recover only on
    // these contents-predicted pages with the physical learning marker.
    if (
      meaningfulTitleCharacters < 3 &&
      hasUnitCutterLearningOutcomesMarker(page.rawText) &&
      candidate.title.trim().length >= 8
    ) {
      const currentHeadingIndex = page.lines.indexOf(matchingHeading!.line);
      if (currentHeadingIndex >= 0) {
        page.lines[currentHeadingIndex] = candidate.title.trim();
        page.rawText = page.lines.join('\n');
        page.hasSubstantialText = true;
      }
    }
    return true;
  }
  if (!hasUnitCutterLearningOutcomesMarker(page.rawText)) return false;
  if (candidate.title.trim().length < 8) return false;
  if (!page.lines.includes(candidate.title)) page.lines.push(candidate.title);
  page.rawText = page.lines.join('\n');
  page.hasSubstantialText = true;
  return true;
}

/** Use one worker for large/complex scans to protect browser memory. */
export function getUnitCutterOcrWorkerCount(
  hardwareConcurrency: number,
  totalPages = 0,
  inputBytes = 0
): number {
  if (totalPages >= 200 || inputBytes >= 80 * 1024 * 1024) return 1;
  if (totalPages >= 120 || inputBytes >= 40 * 1024 * 1024) {
    if (!Number.isFinite(hardwareConcurrency) || hardwareConcurrency <= 2) return 1;
    return Math.max(1, Math.min(2, Math.floor(hardwareConcurrency) - 1));
  }
  if (!Number.isFinite(hardwareConcurrency) || hardwareConcurrency <= 2) return 1;
  return Math.max(1, Math.min(3, Math.floor(hardwareConcurrency) - 1));
}

function computeSafeOcrScale(baseWidth: number, baseHeight: number, targetScale = 2.0): number {
  const TARGET_SCALE = targetScale;
  const MAX_SIDE = 4096;
  const MAX_PIXELS = 12_000_000;
  if (baseWidth <= 0 || baseHeight <= 0) return TARGET_SCALE;
  const maxSideScale = Math.min(MAX_SIDE / baseWidth, MAX_SIDE / baseHeight);
  const maxPixelScale = Math.sqrt(MAX_PIXELS / (baseWidth * baseHeight));
  return Math.max(0.25, Math.min(TARGET_SCALE, maxSideScale, maxPixelScale));
}

/**
 * Searchable-PDF OCR must reject pages whose standard 2x raster would exceed
 * the tested canvas budget. The Unit Cutter page-text-only engine may instead
 * adaptively downscale each page through computeSafeOcrScale.
 */
function assertSafeOcrCanvasSize(baseWidth: number, baseHeight: number): void {
  const TARGET_SCALE = 2.0;
  const MAX_SIDE = 4096;
  const MAX_PIXELS = 12_000_000;
  const width = Math.ceil(baseWidth * TARGET_SCALE);
  const height = Math.ceil(baseHeight * TARGET_SCALE);
  if (
    baseWidth <= 0 ||
    baseHeight <= 0 ||
    width > MAX_SIDE ||
    height > MAX_SIDE ||
    width * height > MAX_PIXELS
  ) {
    throw new Error(
      `OCR page render ${width}x${height} exceeds the safe canvas size. Reduce the scan resolution or split the document into smaller pages.`
    );
  }
}

export async function performPdfOcr(
  inputBuffer: ArrayBuffer,
  baseName: string,
  lang: 'eng' | 'amh' | 'amh+eng' = 'eng',
  onProgress?: (percent: number, status: string) => void,
  options?: OcrOptions
): Promise<OcrResult> {
  const signal = options?.signal;
  const reportProgress = createMonotonicOcrProgressReporter(
    (current, _total, status) => onProgress?.(Math.round(current), status),
    100
  );
  throwIfAborted(signal);
  reportProgress(5, 'Analyzing input document stream...');

  const preparedInput = await prepareOcrPdfInput(inputBuffer, baseName);
  throwIfAborted(signal);
  const pdfBuffer = preparedInput.pdfBuffer;
  if (preparedInput.inputWasImage) {
    reportProgress(8, 'Image verified and prepared as a one-page PDF for OCR...');
  }

  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument(getPdfJsDocumentParams(pdfBuffer));

  let doc: any;
  try {
    doc = await loadingTask.promise;
  } catch (err: any) {
    loadingTask.destroy();
    throw new Error(`Failed to parse PDF document for OCR: ${err.message || err}`);
  }

  const totalPages = doc.numPages;

  // Enforce searchable-PDF OCR resource limits before loading WebAssembly or
  // downloading language data. Always release PDF.js resources on preflight failure.
  const releasePdfResources = async () => {
    try { await doc.destroy(); } catch { /* best-effort cleanup */ }
    try { await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
  };
  if (totalPages > 80) {
    await releasePdfResources();
    throw new Error('OCR supports up to 80 PDF pages per run. Split the document into smaller parts and retry.');
  }

  try {
    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber++) {
      throwIfAborted(signal);
      const page = await doc.getPage(pageNumber);
      try {
        const viewport = page.getViewport({ scale: 1.0 });
        assertSafeOcrCanvasSize(viewport.width, viewport.height);
      } finally {
        if (typeof page.cleanup === 'function') page.cleanup();
      }
    }
  } catch (error) {
    await releasePdfResources();
    throw error;
  }

  // Resolve effective Tesseract language (optional bilingual amh+eng)
  const effectiveLang: 'eng' | 'amh' | 'amh+eng' =
    lang === 'amh' && options?.bilingual ? 'amh+eng' : lang;
  const langLabel =
    effectiveLang === 'amh+eng'
      ? 'Amharic + English'
      : effectiveLang === 'amh'
        ? 'Amharic'
        : 'English';

  // Lazy-load Tesseract.js in a Web Worker. Release the PDF.js document if
  // the worker or its first-use language data cannot be initialized.
  reportProgress(12, `Initializing OCR WebAssembly engine (${langLabel})...`);
  let worker: Awaited<ReturnType<(typeof import('tesseract.js'))['createWorker']>>;
  try {
    throwIfAborted(signal);
    const { createWorker, PSM } = await import('tesseract.js');
    const appOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    if (!appOrigin) throw new Error('OCR must be started from a browser page.');
    const languageDataPath =
      effectiveLang === 'amh+eng'
        ? 'https://tessdata.projectnaptha.com/4.0.0'
        : 'https://cdn.jsdelivr.net/npm/@tesseract.js-data/' +
          effectiveLang +
          '@1.0.0/4.0.0_best_int';

    worker = await createWorker(effectiveLang, 1, {
      // Use same-origin worker/core assets copied during prebuild; do not rely
      // on resolving the worker from a hashed Next.js client chunk URL.
      workerPath: appOrigin + '/ocr/worker.min.js',
      corePath: appOrigin + '/ocr/core',
      workerBlobURL: false,
      langPath: languageDataPath,
      logger: (message: { status?: string; progress?: number }) => {
        const status = (message?.status || 'Preparing OCR engine').trim();
        const fraction = Number.isFinite(message?.progress)
          ? Math.max(0, Math.min(1, Number(message.progress)))
          : null;
        const percent = fraction === null ? '' : ` (${Math.round(fraction * 100)}%)`;
        reportProgress(14, `OCR engine: ${status}${percent}`);
      },
      errorHandler: (error: unknown) => {
        console.error('Tesseract OCR worker error:', error);
      },
    });
  } catch (cause: any) {
    try { await doc.destroy(); } catch { /* best-effort cleanup */ }
    try { await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
    if (cause?.name === 'AbortError') throw cause;
    throw new Error(
      'The OCR worker or its public language data could not be initialized. Check your connection and retry. ' +
      (cause?.message || String(cause))
    );
  }

  try {
    // Set explicit resolution parameter to match 2.0x canvas rendering scale (~150 DPI)
    await (worker as any).setParameters({
      user_defined_dpi: '150',
    });
  } catch {}

  const searchablePdfDoc = await PDFDocument.create();
  // pdf-lib does not provide a default page font. Embed Helvetica explicitly so
  // text-layer drawing cannot silently fail inside the per-word error handler.
  const searchableFont = await searchablePdfDoc.embedFont(StandardFonts.Helvetica);
  let ethiopicFont: Awaited<ReturnType<typeof searchablePdfDoc.embedFont>> | null = null;
  let ethiopicFontLoadAttempted = false;
  let totalCharsRecognized = 0;
  let recognizedEthiopicCharacterCount = 0;
  let recognizedEthiopicText = '';
  let fullTranscript = '';
  let hasEthiopicCharacters = false;
  const pages: PageTextData[] = [];

  try {
    for (let p = 1; p <= totalPages; p++) {
      throwIfAborted(signal);
      const pagePct = Math.round(15 + (p / totalPages) * 75);
      reportProgress(pagePct, `Running OCR on page ${p} of ${totalPages}...`);

      const pdfPage = await doc.getPage(p);
      let canvas: HTMLCanvasElement | null = null;
      try {
      const baseViewport = pdfPage.getViewport({ scale: 1.0 });
      const safeScale = computeSafeOcrScale(baseViewport.width, baseViewport.height);
      const viewport = pdfPage.getViewport({ scale: safeScale });
      let ctx: CanvasRenderingContext2D | null = null;

      if (typeof document !== 'undefined') {
        canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        ctx = canvas.getContext('2d');
        if (ctx) {
          // Pre-fill solid white background to eliminate transparent-to-black canvas JPEG conversion
          ctx.fillStyle = '#FFFFFF';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
        }
      }

      if (!canvas || !ctx) {
        throw new Error('Canvas rendering context is not available.');
      }

      await pdfPage.render({
        canvasContext: ctx,
        viewport,
        background: 'rgb(255, 255, 255)',
        intent: 'print',
      }).promise;
      throwIfAborted(signal);

      // Perform character recognition with word bounding boxes
      const ocrResult = await worker.recognize(canvas);
      throwIfAborted(signal);
      const pageText = ocrResult.data.text || '';
      fullTranscript += `\n--- Page ${p} ---\n` + pageText;
      totalCharsRecognized += pageText.trim().length;
      const lines = pageText
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      pages.push({
        pageNumber: p,
        rawText: pageText,
        lines,
        hasSubstantialText: pageText.trim().length > 20,
      });

      const pageEthiopicText = (pageText.match(/[\u1200-\u137F]/g) || []).join('');
      const pageEthiopicCharacterCount = pageEthiopicText.length;
      recognizedEthiopicCharacterCount += pageEthiopicCharacterCount;
      recognizedEthiopicText += pageEthiopicText;
      const hasPageEthiopic = pageEthiopicCharacterCount > 0;
      if (hasPageEthiopic) {
        hasEthiopicCharacters = true;
        if (!ethiopicFont && !ethiopicFontLoadAttempted) {
          ethiopicFontLoadAttempted = true;
          try {
            const fontkit = (await import('@pdf-lib/fontkit')).default;
            searchablePdfDoc.registerFontkit(fontkit as any);
            const fontOrigin = typeof window !== 'undefined' ? window.location.origin : '';
            const fontRes = await fetch(fontOrigin + '/fonts/NotoSansEthiopic-Regular.ttf.b64');
            if (!fontRes.ok) {
              throw new Error('Failed to load Ethiopic search-layer font.');
            }
            const encodedFont = (await fontRes.text()).trim();
            const binaryFont = atob(encodedFont);
            const fontBytes = Uint8Array.from(binaryFont, (character) => character.charCodeAt(0));
            ethiopicFont = await searchablePdfDoc.embedFont(fontBytes);
          } catch (fontError) {
            // Keep the OCR PDF and complete UTF-8 transcript available even if
            // the optional Ethiopic font cannot be loaded or embedded.
            console.warn(
              'Ethiopic OCR search font unavailable; retaining the transcript and supported Latin search text.',
              fontError,
            );
            ethiopicFont = null;
          }
        }
      }
      const pageFont = hasPageEthiopic && ethiopicFont ? ethiopicFont : searchableFont;

      // Add page to searchable PDF with standard 1.0 visual size.
      const standardViewport = pdfPage.getViewport({ scale: 1.0 });
      const newPage = searchablePdfDoc.addPage([standardViewport.width, standardViewport.height]);

      // Embed the rendered scan as the visible page background.
      const imageBytes = await new Promise<Uint8Array>((resolve, reject) => {
        canvas!.toBlob(
          (blob) => {
            if (!blob) return reject(new Error('Failed to render page image canvas'));
            blob
              .arrayBuffer()
              .then((buf) => resolve(new Uint8Array(buf)))
              .catch(reject);
          },
          'image/jpeg',
          0.85
        );
      });

      const embeddedImg = await searchablePdfDoc.embedJpg(imageBytes);
      newPage.drawImage(embeddedImg, {
        x: 0,
        y: 0,
        width: standardViewport.width,
        height: standardViewport.height,
      });

      // Store recognized text in a reliable invisible search layer. When the
      // bundled Ethiopic font loads successfully, the layer includes Ethiopic
      // characters; otherwise it safely falls back to Latin/WinAnsi text while
      // preserving the complete UTF-8 transcript. The visible raster is unchanged.
      const searchablePageText = pageText
        .split(/\r?\n/)
        .map((line) =>
          (hasPageEthiopic && ethiopicFont
            ? line.replace(/[^\x20-\x7E\u1200-\u137F]/g, ' ')
            : line.replace(/[^\x20-\x7E]/g, ' ')
          )
            .replace(/\s+/g, ' ')
            .trim()
        )
        .filter(Boolean);
      const maxTextWidth = Math.max(1, standardViewport.width - 8);
      const invisibleFontSize = 1;
      const lineHeight = 1.4;
      const maxTextY = Math.max(4, standardViewport.height - 4);
      const textLines: string[] = [];

      for (const sourceLine of searchablePageText) {
        let currentLine = '';
        for (const word of sourceLine.split(' ').filter(Boolean)) {
          const candidate = currentLine ? currentLine + ' ' + word : word;
          if (currentLine && pageFont.widthOfTextAtSize(candidate, invisibleFontSize) > maxTextWidth) {
            textLines.push(currentLine);
            currentLine = word;
          } else {
            currentLine = candidate;
          }
        }
        if (currentLine) textLines.push(currentLine);
      }

      textLines.forEach((line, index) => {
        const y = 4 + index * lineHeight;
        if (y > maxTextY) return;
        newPage.drawText(line, {
          x: 4,
          y,
          size: invisibleFontSize,
          font: pageFont,
          opacity: 0.001,
          color: rgb(0, 0, 0),
        });
      });

      } finally {
        // Release both PDF.js page resources and canvas backing memory even when
        // rendering, recognition, or PDF serialization throws on this page.
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
        if (typeof pdfPage.cleanup === 'function') pdfPage.cleanup();
      }
    }
  } finally {
    try { await worker.terminate(); } catch { /* best-effort worker cleanup */ }
    try { await doc.destroy(); } catch { /* best-effort document cleanup */ }
    try { await loadingTask.destroy(); } catch { /* best-effort loading-task cleanup */ }
  }

  // Check if zero characters were genuinely recognized
  if (totalCharsRecognized === 0) {
    return {
      filename: `${baseName} - (Unrecognized Scan).pdf`,
      bytes: null,
      transcriptText: '',
      transcriptFilename: `${baseName} - OCR Transcript.txt`,
      totalPages,
      recognizedCharCount: 0,
      verifiedSearchable: false,
      hasEthiopicCharacters: false,
      recognizedEthiopicCharacterCount: 0,
      verifiedEthiopicCharacterCount: 0,
      success: false,
      hasReadableText: false,
      disclaimer: 'Zero readable characters could be recognized from this document.',
      recommendation:
        'The OCR engine could not identify any readable characters. Please ensure the scan has sufficient resolution (150–300 DPI), clear contrast, upright orientation, and is not a blank sheet.',
      pages,
    };
  }

  reportProgress(85, 'Finalizing searchable PDF document and transcript...');
  const outputBytes = await searchablePdfDoc.save();

  // Independent verification of the injected searchable text layer
  reportProgress(95, 'Verifying generated OCR output text layer...');
  let verifiedSearchable = false;
  let verifiedTextCount = 0;
  let verifiedEthiopicCharacterCount = 0;
  let verifiedEthiopicText = '';

  const verifyTask = pdfjs.getDocument(getPdfJsDocumentParams(outputBytes));
  try {
    const verifyDoc = await verifyTask.promise;
    for (let p = 1; p <= verifyDoc.numPages; p++) {
      const page = await verifyDoc.getPage(p);
      try {
        const text = await page.getTextContent();
        const verifiedPageText = text.items.map((i: any) => i.str || '').join('');
        verifiedTextCount += verifiedPageText.length;
        verifiedEthiopicCharacterCount += (verifiedPageText.match(/[\u1200-\u137F]/g) || []).length;
        verifiedEthiopicText += (verifiedPageText.match(/[\u1200-\u137F]/g) || []).join('');
      } finally { if (typeof page.cleanup === 'function') page.cleanup(); }
    }
    await verifyDoc.destroy();
    // A PDF is not advertised as Ethiopic-searchable unless the reopened
    // output contains recognized Ethiopic characters. The UTF-8 transcript
    // remains the complete text deliverable whenever that check does not pass.
    verifiedSearchable = isOcrSearchLayerVerified(
      verifiedTextCount,
      hasEthiopicCharacters,
      recognizedEthiopicText,
      verifiedEthiopicText,
    );
  } catch (err: any) {
    console.warn('OCR output verification warning:', err);
  } finally {
    try { await verifyTask.destroy(); } catch { /* best-effort verification cleanup */ }
  }

  reportProgress(100, 'Searchable PDF and UTF-8 transcript generated!');

  return {
    filename: `${baseName} - (Searchable OCR).pdf`,
    bytes: outputBytes,
    transcriptText: fullTranscript.trim(),
    transcriptFilename: `${baseName} - OCR Transcript.txt`,
    totalPages,
    recognizedCharCount: totalCharsRecognized,
    verifiedSearchable,
    hasEthiopicCharacters,
    recognizedEthiopicCharacterCount,
    verifiedEthiopicCharacterCount,
    success: true,
    hasReadableText: true,
    disclaimer: hasEthiopicCharacters && !verifiedSearchable
      ? `The complete OCR transcript is preserved as UTF-8, including Ethiopic/Amharic characters. The generated PDF text layer did not reproduce the complete recognized Ethiopic character sequence (${verifiedEthiopicCharacterCount} of ${recognizedEthiopicCharacterCount} characters could be extracted). Use the transcript download for complete Amharic text search and copying. Source pages are rasterized as images; original vector content, hyperlinks, forms, and text layout are not preserved.`
      : verifiedSearchable
        ? 'The generated PDF text layer was independently reopened and verified. Review OCR accuracy against the original scan; recognition is not guaranteed. Source pages are rasterized as images; original vector content, hyperlinks, forms, and text layout are not preserved.'
        : 'OCR text was recognized and the UTF-8 transcript is available, but the generated PDF text layer could not be independently verified. Use the transcript as the reliable text output. Source pages are rasterized as images; original vector content, hyperlinks, forms, and text layout are not preserved.',
    pages,
  };
}


/**
 * Page-text-only OCR for PDF Unit Cutter. Unlike performPdfOcr, this path does
 * not rasterize/rebuild a second PDF or retain a full-document image layer.
 * It processes one page at a time and releases each canvas/page immediately.
 */
export async function recognizePdfPages(
  inputBuffer: ArrayBuffer,
  languages: string[],
  onProgress?: (current: number, total: number, status: string) => void,
  signal?: AbortSignal,
  preExtractedPages: PageTextData[] = []
): Promise<PageTextData[]> {
  if (!inputBuffer || inputBuffer.byteLength === 0) {
    throw new Error('OCR input is empty.');
  }
  if (!languages.length || languages.some((code) => !/^[a-z_]+$/.test(code))) {
    throw new Error('A valid Tesseract language configuration is required.');
  }
  throwIfAborted(signal);

  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument(getPdfJsDocumentParams(inputBuffer));
  let doc: any;
  let scheduler: any = null;
  let schedulerOwnsWorkers = false;
  const workers: Array<Awaited<ReturnType<(typeof import('tesseract.js'))['createWorker']>>> = [];

  try {
    doc = await loadingTask.promise;
    throwIfAborted(signal);
    const { createWorker, createScheduler, PSM } = await import('tesseract.js');
    const appOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    if (!appOrigin) throw new Error('OCR must be started from a browser page.');

    const totalPages = doc.numPages;
    const workerCount = getUnitCutterOcrWorkerCount(
      typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2,
      totalPages,
      inputBuffer.byteLength
    );
    scheduler = createScheduler();
    onProgress?.(0, UNIT_CUTTER_TOC_DISCOVERY_PAGE_COUNT, 'OCR engine: starting ' + workerCount + ' workers and loading the language model...');

    // Parallel workers share the browser cache for traineddata. Each uses one
    // WASM thread; reserving a core keeps the interface responsive on desktop.
    const startupResults = await Promise.allSettled(
      Array.from({ length: workerCount }, async () => {
        const worker = await awaitOcrWorkerStartup(
          createWorker(languages, 1, {
            workerPath: appOrigin + '/ocr/worker.min.js',
            corePath: appOrigin + '/ocr/core',
            workerBlobURL: false,
            errorHandler: (error: unknown) => console.error('Tesseract OCR worker error:', error),
          }),
          signal
        );
        workers.push(worker);
        return worker;
      })
    );
    const startupFailure = startupResults.find((result) => result.status === 'rejected') as PromiseRejectedResult | undefined;
    if (startupFailure) throw startupFailure.reason;
    for (const worker of workers) scheduler.addWorker(worker);
    schedulerOwnsWorkers = true;

    await Promise.all(workers.map((worker) =>
      applyUnitCutterOcrParameters(worker, {
        tessedit_pageseg_mode: PSM.SPARSE_TEXT,
        preserve_interword_spaces: '1',
      })
    ));
    throwIfAborted(signal);

    const extractedByPage = new Map(preExtractedPages.map((page) => [page.pageNumber, page]));
    const pages: PageTextData[] = Array.from({ length: totalPages }, (_, index) => {
      const pageNumber = index + 1;
      const extracted = extractedByPage.get(pageNumber);
      if (!extracted) return { pageNumber, rawText: '', lines: [], hasSubstantialText: false };
      const lines = Array.isArray(extracted.lines) ? [...extracted.lines] : [];
      const rawText = extracted.rawText || lines.join('\n');
      const page = { ...extracted, pageNumber, lines, rawText };
      return { ...page, hasSubstantialText: hasUsableExtractedPageText(page) };
    });
    const scannedPages = new Set<number>();
    let progressTotal = Math.min(UNIT_CUTTER_TOC_DISCOVERY_PAGE_COUNT, totalPages);

    async function renderPage(
      pageNumber: number,
      targetScale: number,
      rectangleRatio?: number
    ): Promise<{ pageNumber: number; page: any; canvas: HTMLCanvasElement; rectangle?: UnitCutterOcrRectangle }> {
      const page = await doc.getPage(pageNumber);
      let canvas: HTMLCanvasElement | null = null;
      try {
        const baseViewport = page.getViewport({ scale: 1 });
        const scale = computeSafeOcrScale(baseViewport.width, baseViewport.height, targetScale);
        const viewport = page.getViewport({ scale });
        canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Canvas rendering context is not available.');
        context.fillStyle = '#FFFFFF';
        context.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({
          canvasContext: context,
          viewport,
          background: 'rgb(255, 255, 255)',
        }).promise;
        throwIfAborted(signal);

        const rectangle = rectangleRatio === undefined
          ? undefined
          : {
              left: 0,
              top: 0,
              width: Math.max(1, canvas.width),
              height: Math.max(1, Math.min(canvas.height, Math.ceil(canvas.height * rectangleRatio))),
            };
        return { pageNumber, page, canvas, rectangle };
      } catch (error) {
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
        if (typeof page.cleanup === 'function') page.cleanup();
        throw error;
      }
    }

    async function processPageNumbers(
      pageNumbers: number[],
      options: {
        scaleForPage: (pageNumber: number) => number;
        rectangleRatioForPage?: (pageNumber: number) => number | undefined;
        statusForPage: (pageNumber: number) => string;
        confirmHeadingCandidates?: boolean;
        force?: boolean;
      }
    ): Promise<void> {
      const uniquePages = Array.from(new Set(pageNumbers))
        .filter((pageNumber) =>
          pageNumber >= 1 &&
          pageNumber <= totalPages &&
          !hasUsableExtractedPageText(pages[pageNumber - 1]) &&
          (options.force === true || !scannedPages.has(pageNumber))
        )
        .sort((a, b) => a - b);

      for (let offset = 0; offset < uniquePages.length; offset += workerCount) {
        throwIfAborted(signal);
        const batch = uniquePages.slice(offset, offset + workerCount);
        const renderResults = await Promise.allSettled(
          batch.map((pageNumber) => renderPage(
            pageNumber,
            options.scaleForPage(pageNumber),
            options.rectangleRatioForPage?.(pageNumber)
          ))
        );
        const rendered = renderResults
          .filter((result): result is PromiseFulfilledResult<Awaited<ReturnType<typeof renderPage>>> => result.status === 'fulfilled')
          .map((result) => result.value);
        const renderFailure = renderResults.find((result) => result.status === 'rejected') as PromiseRejectedResult | undefined;
        if (renderFailure) {
          for (const item of rendered) {
            item.canvas.width = 0;
            item.canvas.height = 0;
            if (typeof item.page.cleanup === 'function') item.page.cleanup();
          }
          throw renderFailure.reason;
        }

        try {
          const recognitionResults = await Promise.allSettled(
            rendered.map(async (item) => {
              const result = await awaitUnitCutterOcrPage(
                scheduler.addJob(
                  'recognize',
                  item.canvas,
                  item.rectangle ? { rectangle: item.rectangle } : undefined
                ) as Promise<{ data: { text?: string } }>,
                item.pageNumber,
                signal
              );
              let rawText = result.data.text || '';

              // Conservative fallback: re-read the whole page only when the
              // upper-page pass contains a likely physical chapter heading.
              if (
                options.confirmHeadingCandidates &&
                item.rectangle &&
                isUnitCutterOcrHeadingCandidate(rawText)
              ) {
                const confirmation = await awaitUnitCutterOcrPage(
                  scheduler.addJob('recognize', item.canvas) as Promise<{ data: { text?: string } }>,
                  item.pageNumber,
                  signal
                );
                rawText = confirmation.data.text || rawText;
              }

              return { pageNumber: item.pageNumber, rawText };
            })
          );
          const recognitionFailure = recognitionResults.find((result) => result.status === 'rejected') as PromiseRejectedResult | undefined;
          if (recognitionFailure) throw recognitionFailure.reason;

          for (const result of recognitionResults as PromiseFulfilledResult<{ pageNumber: number; rawText: string }>[]) {
            const pageNumber = result.value.pageNumber;
            const rawText = result.value.rawText;
            const lines = rawText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
            pages[pageNumber - 1] = {
              pageNumber,
              rawText,
              lines,
              hasSubstantialText: rawText.trim().length > 20,
            };
            scannedPages.add(pageNumber);
            onProgress?.(
              scannedPages.size,
              progressTotal,
              'OCR engine: ' + options.statusForPage(pageNumber) +
                ' — physical page ' + pageNumber + ' of ' + totalPages
            );
          }
        } finally {
          for (const item of rendered) {
            item.canvas.width = 0;
            item.canvas.height = 0;
            if (typeof item.page.cleanup === 'function') item.page.cleanup();
          }
        }

        if (scannedPages.size % 20 === 0 && typeof doc.cleanup === 'function') {
          try { doc.cleanup(); } catch { /* best-effort PDF.js cache release */ }
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 0));
      }
    }

    // Read the opening pages first: this captures multi-page contents tables
    // and the first physical chapter, without OCRing the full textbook body.
    const discoveryWindowEnd = Math.min(totalPages, 80);
    const initialTocPages = findTocPageNumbers(pages.slice(0, discoveryWindowEnd));
    const initialTocEndPage = initialTocPages.size ? Math.max(...Array.from(initialTocPages)) : 0;
    const discoveryStartPage = initialTocEndPage > 0 ? initialTocEndPage + 1 : 1;
    const discoveryEndPage = Math.min(
      totalPages,
      Math.max(UNIT_CUTTER_TOC_DISCOVERY_PAGE_COUNT, initialTocEndPage + 10)
    );
    progressTotal = Math.max(1, discoveryEndPage - discoveryStartPage + 1);
    const makePlan = () =>
      createUnitCutterTocOcrPlan(pages.slice(0, discoveryEndPage), totalPages);
    let plan = makePlan();

    // Reuse text already extracted from searchable TOC pages. Scan one
    // physical page at a time until the first real unit opening is corroborated.
    if (!plan) {
      for (let pageNumber = discoveryStartPage; pageNumber <= discoveryEndPage; pageNumber += 1) {
        throwIfAborted(signal);
        if (!hasUsableExtractedPageText(pages[pageNumber - 1]) && !scannedPages.has(pageNumber)) {
          await processPageNumbers([pageNumber], {
            scaleForPage: () => UNIT_CUTTER_TOC_DISCOVERY_SCALE,
            statusForPage: () => 'discovering the first physical unit opening',
          });
        }
        plan = makePlan();
        if (plan) break;
      }
    }

    if (plan) {
      const pendingCandidatePages = plan.candidatePages.filter((pageNumber) =>
        !scannedPages.has(pageNumber) && !hasUsableExtractedPageText(pages[pageNumber - 1])
      );
      progressTotal = scannedPages.size + pendingCandidatePages.length;
      onProgress?.(
        scannedPages.size,
        progressTotal,
        'OCR engine: contents found; confirming ' + plan.candidates.length +
          ' physical unit-opening pages instead of OCRing every page...'
      );
      await processPageNumbers(pendingCandidatePages, {
        scaleForPage: () => UNIT_CUTTER_TOC_CONFIRMATION_SCALE,
        statusForPage: () => 'confirming contents-listed unit openings',
      });

      let confirmedCandidates = 0;
      let explicitOffsetMatches = 0;
      for (const candidate of plan.candidates) {
        const page = pages[candidate.physicalPage - 1];
        if (confirmUnitCutterTocPhysicalHeading(page, candidate)) {
          confirmedCandidates++;
          if (!candidate.pageNumberInferred) explicitOffsetMatches++;
        }
      }

      // Do not trust an offset from the TOC alone. Every proposed parent-unit
      // boundary must have physical-page evidence, and two explicit (non-
      // inferred) entries must independently corroborate the same offset.
      if (
        confirmedCandidates === plan.candidates.length &&
        explicitOffsetMatches >= 2
      ) {
        onProgress?.(
          progressTotal,
          progressTotal,
          'Contents-guided OCR complete: ' + scannedPages.size + ' of ' + totalPages +
            ' physical pages OCR-scanned; all ' + confirmedCandidates +
            ' unit-opening pages physically confirmed.'
        );
        return pages;
      }

      onProgress?.(
        scannedPages.size,
        totalPages,
        'OCR engine: contents offset was not fully corroborated; safely falling back to full-document scanning...'
      );
    } else {
      onProgress?.(
        scannedPages.size,
        totalPages,
        'OCR engine: no reliable contents plan; scanning every physical page for headings...'
      );
    }

    // Safe fallback for PDFs without a reliable contents page. Re-run the
    // opening 40 pages at the original resolution; scan the remaining pages
    // with the existing upper-region-first + full-page-heading confirmation.
    progressTotal = totalPages;
    await processPageNumbers(
      Array.from({ length: Math.min(UNIT_CUTTER_OCR_FULL_PAGE_COUNT, totalPages) }, (_, index) => index + 1),
      {
        scaleForPage: () => 2.0,
        statusForPage: () => 'rechecking front matter and contents at full resolution',
        force: true,
      }
    );

    const remainingPages = Array.from({ length: totalPages }, (_, index) => index + 1)
      .filter((pageNumber) => !scannedPages.has(pageNumber));
    await processPageNumbers(remainingPages, {
      scaleForPage: (pageNumber) =>
        pageNumber <= UNIT_CUTTER_OCR_FULL_PAGE_COUNT ? 2.0 : UNIT_CUTTER_OCR_BODY_SCALE,
      rectangleRatioForPage: (pageNumber) =>
        pageNumber <= UNIT_CUTTER_OCR_FULL_PAGE_COUNT ? undefined : UNIT_CUTTER_OCR_UPPER_REGION_RATIO,
      statusForPage: () => 'scanning remaining textbook headings',
      confirmHeadingCandidates: true,
    });

    onProgress?.(
      totalPages,
      totalPages,
      'OCR engine: full-document recognition complete.'
    );
    return pages;
  } catch (error: any) {
    if (error?.name === 'AbortError') throw error;
    throw new Error('PDF OCR failed: ' + (error?.message || String(error)));
  } finally {
    if (schedulerOwnsWorkers && scheduler) {
      try { await scheduler.terminate(); } catch { /* best-effort OCR worker pool cleanup */ }
    } else {
      await Promise.all(workers.map(async (worker) => {
        try { await worker.terminate(); } catch { /* best-effort OCR worker cleanup */ }
      }));
    }
    if (doc) {
      try { await doc.destroy(); } catch { /* best-effort PDF.js cleanup */ }
    }
    try { await loadingTask.destroy(); } catch { /* best-effort loading-task cleanup */ }
  }
}

