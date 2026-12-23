import { getPdfJs, getPdfJsDocumentParams } from '../pdfReader';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import { imagesToPdf } from '../pdfEngine';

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
export async function performPdfOcr(
  inputBuffer: ArrayBuffer,
  baseName: string,
  lang: 'eng' | 'amh' = 'eng',
  onProgress?: (percent: number, status: string) => void
): Promise<OcrResult> {
  onProgress?.(5, 'Analyzing input document stream...');

  const preparedInput = await prepareOcrPdfInput(inputBuffer, baseName);
  const pdfBuffer = preparedInput.pdfBuffer;
  if (preparedInput.inputWasImage) {
    onProgress?.(8, 'Image verified and prepared as a one-page PDF for OCR...');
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
  const MAX_OCR_PAGES = 80;
  if (totalPages > MAX_OCR_PAGES) {
    try { await doc.destroy(); } catch { /* best-effort cleanup */ }
    try { await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
    throw new Error('This browser OCR beta supports up to 80 PDF pages per run. Split the document into smaller parts so pages are not silently omitted.');
  }

  // Preflight canvas dimensions before loading the OCR WebAssembly worker.
  // OCR canvases use 2x scale and can otherwise allocate hundreds of MB.
  const MAX_OCR_CANVAS_SIDE = 8_000;
  const MAX_OCR_PAGE_PIXELS = 20_000_000;
  const MAX_OCR_TOTAL_PIXELS = 100_000_000;
  let estimatedTotalPixels = 0;
  try {
    for (let pageNumber = 1; pageNumber <= totalPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      try {
        const viewport = page.getViewport({ scale: 2.0 });
        const width = Math.ceil(viewport.width);
        const height = Math.ceil(viewport.height);
        const pixels = width * height;
        if (
          !Number.isSafeInteger(pixels) ||
          width > MAX_OCR_CANVAS_SIDE ||
          height > MAX_OCR_CANVAS_SIDE ||
          pixels > MAX_OCR_PAGE_PIXELS
        ) {
          throw new Error(
            'OCR page ' + pageNumber + ' at 2x exceeds the safe canvas size (' +
            width + '×' + height + ' pixels). Reduce the page dimensions or render it at a lower resolution before OCR.'
          );
        }
        estimatedTotalPixels += pixels;
        if (estimatedTotalPixels > MAX_OCR_TOTAL_PIXELS) {
          throw new Error(
            'OCR document exceeds the 100-million-pixel total processing budget at 2x. Split the document into smaller parts before OCR.'
          );
        }
      } finally {
        if (typeof page.cleanup === 'function') page.cleanup();
      }
    }
  } catch (cause: any) {
    try { await doc.destroy(); } catch { /* best-effort cleanup */ }
    try { await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
    throw cause;
  }

  // Lazy-load Tesseract.js in a Web Worker. Release the PDF.js document if
  // the worker or its first-use language data cannot be initialized.
  onProgress?.(15, `Initializing OCR WebAssembly engine (${lang === 'amh' ? 'Amharic' : 'English'})...`);
  let worker: Awaited<ReturnType<(typeof import('tesseract.js'))['createWorker']>>;
  try {
    const { createWorker } = await import('tesseract.js');
    const appOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    if (!appOrigin) throw new Error('OCR must be started from a browser page.');
    const languageDataPath =
      'https://cdn.jsdelivr.net/npm/@tesseract.js-data/' +
      lang +
      '@1.0.0/4.0.0_best_int';

    worker = await createWorker(lang, 1, {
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
        onProgress?.(16, `OCR engine: ${status}${percent}`);
      },
      errorHandler: (error: unknown) => {
        console.error('Tesseract OCR worker error:', error);
      },
    });
  } catch (cause: any) {
    try { await doc.destroy(); } catch { /* best-effort cleanup */ }
    try { await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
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
  let totalCharsRecognized = 0;
  let fullTranscript = '';
  let hasEthiopicCharacters = false;

  try {
    for (let p = 1; p <= totalPages; p++) {
      const pagePct = Math.round(20 + (p / totalPages) * 60);
      onProgress?.(pagePct, `Running OCR on page ${p} of ${totalPages}...`);

      const pdfPage = await doc.getPage(p);
      let canvas: HTMLCanvasElement | null = null;
      try {
      const viewport = pdfPage.getViewport({ scale: 2.0 }); // 2x scale for crisp OCR recognition
      let ctx: CanvasRenderingContext2D | null = null;

      if (typeof document !== 'undefined') {
        canvas = document.createElement('canvas');
        canvas.width = viewport.width;
        canvas.height = viewport.height;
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

      // Perform character recognition with word bounding boxes
      const ocrResult = await worker.recognize(canvas);
      const pageText = ocrResult.data.text || '';
      fullTranscript += `\n--- Page ${p} ---\n` + pageText;
      totalCharsRecognized += pageText.trim().length;

      const hasPageEthiopic = /[\u1200-\u137F]/.test(pageText);
      if (hasPageEthiopic) {
        hasEthiopicCharacters = true;
        if (!ethiopicFont) {
          const fontkit = (await import('@pdf-lib/fontkit')).default;
          searchablePdfDoc.registerFontkit(fontkit as any);
          const fontOrigin = typeof window !== 'undefined' ? window.location.origin : '';
          const fontRes = await fetch(fontOrigin + '/fonts/NotoSansEthiopic-Regular.ttf');
          if (!fontRes.ok) {
            throw new Error('Failed to load Ethiopic search-layer font.');
          }
          ethiopicFont = await searchablePdfDoc.embedFont(await fontRes.arrayBuffer());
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

      // Store the recognized Latin/WinAnsi text in a reliable invisible search
      // layer. Word-level OCR boxes are not stable across Tesseract.js versions;
      // using the page transcript avoids dropping every word when that optional
      // metadata is absent. The visible raster remains unchanged.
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
      verifiedEthiopicCharacterCount: 0,
      success: false,
      hasReadableText: false,
      disclaimer: 'Zero readable characters could be recognized from this document.',
      recommendation:
        'The OCR engine could not identify any readable characters. Please ensure the scan has sufficient resolution (150–300 DPI), clear contrast, upright orientation, and is not a blank sheet.',
    };
  }

  onProgress?.(85, 'Finalizing searchable PDF document and transcript...');
  const outputBytes = await searchablePdfDoc.save();

  // Independent verification of the injected searchable text layer
  onProgress?.(95, 'Verifying generated OCR output text layer...');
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

  onProgress?.(100, 'Searchable PDF and UTF-8 transcript generated!');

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
  };
}
