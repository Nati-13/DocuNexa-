import { getPdfJs, getPdfJsDocumentParams } from '../pdfReader';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { imagesToPdf } from '../pdfEngine';
import { PageTextData } from '@/types';
import { isGenuineHeading } from '../detector';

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
  verifiedEthiopicCharacterCount: number;
  success: boolean;
  hasReadableText: boolean;
  disclaimer: string;
  recommendation?: string;
  pages: PageTextData[];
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
  let totalCharsRecognized = 0;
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

      if (/[\u1200-\u137F]/.test(pageText)) {
        hasEthiopicCharacters = true;
      }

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

      // Store the recognized Latin/WinAnsi text in a reliable invisible search
      // layer. Word-level OCR boxes are not stable across Tesseract.js versions;
      // using the page transcript avoids dropping every word when that optional
      // metadata is absent. The visible raster remains unchanged.
      const searchablePageText = pageText
        .split(/\r?\n/)
        .map((line) => line.replace(/[^\x20-\x7E]/g, ' ').replace(/\s+/g, ' ').trim())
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
          if (currentLine && searchableFont.widthOfTextAtSize(candidate, invisibleFontSize) > maxTextWidth) {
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
          font: searchableFont,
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
      } finally { if (typeof page.cleanup === 'function') page.cleanup(); }
    }
    await verifyDoc.destroy();
    // A partial Latin-only layer is not advertised as fully searchable when
    // Tesseract recognized Ethiopic/Amharic characters that the embedded font
    // cannot encode. The UTF-8 transcript remains the complete text deliverable.
    verifiedSearchable = verifiedTextCount > 0 && (!hasEthiopicCharacters || verifiedEthiopicCharacterCount > 0);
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
    verifiedEthiopicCharacterCount,
    success: true,
    hasReadableText: true,
    disclaimer: hasEthiopicCharacters && verifiedEthiopicCharacterCount === 0
      ? 'The complete OCR transcript is preserved as UTF-8, including Ethiopic/Amharic characters. The generated PDF does not contain a searchable Ethiopic text layer with the currently bundled fonts; use the transcript download for complete Amharic text search and copying. Source pages are rasterized as images; original vector content, hyperlinks, forms, and text layout are not preserved.'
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
  signal?: AbortSignal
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
  let worker: Awaited<ReturnType<(typeof import('tesseract.js'))['createWorker']>> | null = null;
  try {
    doc = await loadingTask.promise;
    throwIfAborted(signal);
    const { createWorker, PSM } = await import('tesseract.js');
    const appOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    if (!appOrigin) throw new Error('OCR must be started from a browser page.');
    // Leave langPath unset so Tesseract.js resolves each requested language
    // to its versioned @tesseract.js-data package on jsDelivr. This is the
    // maintained per-language model source and is explicitly allowed by the
    // application's connect-src policy. The legacy ProjectNaptha host is
    // deprecated and blocked by this site's CSP, which stalls traineddata at 0%.
    let completedPages = 0;
    const reportProgress = createMonotonicOcrProgressReporter(onProgress, doc.numPages);
    const workerStartup = createWorker(languages, 1, {
      workerPath: appOrigin + '/ocr/worker.min.js',
      corePath: appOrigin + '/ocr/core',
      workerBlobURL: false,
      logger: (message: { status?: string; progress?: number }) => {
        const status = (message?.status || 'Preparing OCR engine').trim();
        const fraction = Number.isFinite(message?.progress)
          ? Math.max(0, Math.min(1, Number(message.progress)))
          : null;
        const suffix = fraction === null ? '' : ` (${Math.round(fraction * 100)}%)`;
        // Only "recognizing text" is page-local progress. Model/core loading
        // percentages belong to separate phases and must not reset page progress.
        const pageFraction = /recognizing text/i.test(status) && fraction !== null
          ? fraction
          : 0;
        const current = completedPages + pageFraction;
        const pageLabel = completedPages < doc.numPages
          ? ` — page ${completedPages + 1} of ${doc.numPages}`
          : '';
        reportProgress(current, `OCR engine: ${status}${suffix}${pageLabel}`);
      },
      errorHandler: (error: unknown) => console.error('Tesseract OCR worker error:', error),
    });
    worker = await awaitOcrWorkerStartup(workerStartup, signal);

    // Textbooks have mixed content regions, columns, and dotted TOC leaders.
    // Sparse-text mode (PSM 11) is more reliable than Tesseract.js's default
    // SINGLE_BLOCK mode for these pages and retains separate TOC rows.
    await applyUnitCutterOcrParameters(worker, {
      tessedit_pageseg_mode: PSM.SPARSE_TEXT,
      preserve_interword_spaces: '1',
    });

    const pages: PageTextData[] = [];
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber++) {
      throwIfAborted(signal);
      reportProgress(completedPages, `Recognizing page ${pageNumber} of ${doc.numPages}...`);
      const page = await doc.getPage(pageNumber);
      let canvas: HTMLCanvasElement | null = null;
      try {
        const baseViewport = page.getViewport({ scale: 1 });
        // Keep the full-resolution render for the first 40 pages, where
        // multi-page contents tables are most likely. Body pages use a
        // smaller render and an upper-page first pass to reduce CPU work;
        // likely chapter starts are then re-read across the full page.
        const isContentsRegion = pageNumber <= UNIT_CUTTER_OCR_FULL_PAGE_COUNT;
        const targetScale = isContentsRegion ? 2.0 : UNIT_CUTTER_OCR_BODY_SCALE;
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
        const rectangle = getUnitCutterOcrRectangle(pageNumber, canvas.width, canvas.height);
        let result = await worker.recognize(
          canvas,
          rectangle ? { rectangle } : undefined
        );
        throwIfAborted(signal);
        let rawText = result.data.text || '';

        // Spend a second full-page recognition only on pages whose upper
        // region contains a plausible chapter/unit opening. This retains
        // lower-page corroboration without doing full OCR on every body page.
        if (rectangle && isUnitCutterOcrHeadingCandidate(rawText)) {
          reportProgress(
            completedPages,
            'Confirming possible chapter opening on page ' + pageNumber + ' of ' + doc.numPages + '...'
          );
          result = await worker.recognize(canvas);
          throwIfAborted(signal);
          rawText = result.data.text || rawText;
        }

        const lines = rawText.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
        pages.push({
          pageNumber,
          rawText,
          lines,
          hasSubstantialText: rawText.trim().length > 20,
        });
        completedPages = pages.length;
        reportProgress(completedPages, `Completed page ${completedPages} of ${doc.numPages}.`);
      } finally {
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
        if (typeof page.cleanup === 'function') page.cleanup();
      }

      // Large scans such as the 237-page textbook should not retain PDF.js
      // page caches indefinitely or starve the browser's paint/input queue.
      if (pageNumber % 20 === 0 && typeof doc.cleanup === 'function') {
        try { doc.cleanup(); } catch { /* best-effort PDF.js cache release */ }
      }
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
    return pages;
  } catch (error: any) {
    if (error?.name === 'AbortError') throw error;
    throw new Error(`PDF OCR failed: ${error?.message || String(error)}`);
  } finally {
    if (worker) {
      try { await worker.terminate(); } catch { /* best-effort worker cleanup */ }
    }
    if (doc) {
      try { await doc.destroy(); } catch { /* best-effort document cleanup */ }
    }
    try { await loadingTask.destroy(); } catch { /* best-effort loading-task cleanup */ }
  }
}
