import { getPdfJs, getPdfJsDocumentParams } from '../pdfReader';
import JSZip from 'jszip';
import { sanitizeDownloadFilename } from '../downloadContract';
import { resolvePdfPageSelection } from './pdfPageSelection';

export interface PowerPointConversionResult {
  filename: string;
  bytes: Uint8Array;
  slideCount: number;
}

export interface PdfToPowerPointOptions {
  pages?: number[];
  signal?: AbortSignal;
}

/**
 * Converts PDF pages into a Microsoft PowerPoint (.pptx) presentation.
 * Prioritizes visual fidelity by rendering page layouts directly onto slides.
 */
export async function convertPdfToPowerPoint(
  pdfBuffer: ArrayBuffer,
  baseName: string,
  onProgress?: (percent: number, status: string) => void,
  options?: PdfToPowerPointOptions
): Promise<PowerPointConversionResult> {
  onProgress?.(10, 'Initializing PDF slide renderer...');

  // Load the PPTX writer before opening the source PDF; failures here must
  // not leave a PDF.js document or worker allocated.
  const pptxModule = await import('pptxgenjs');
  const PptxGen = (pptxModule as any).default || pptxModule;
  const pptx = new PptxGen();
  pptx.layout = 'LAYOUT_16x9';
  pptx.title = baseName;
  pptx.author = 'DocuNexa Free PDF Suite';

  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument(getPdfJsDocumentParams(pdfBuffer));
  let doc: any;
  try {
    doc = await loadingTask.promise;
  } catch (cause) {
    try { await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
    throw cause;
  }
  const totalPages = Number(doc.numPages) || 0;

  let effectivePages: number[];
  try {
    effectivePages = resolvePdfPageSelection(options?.pages, totalPages, 'PDF to PowerPoint');
    if (effectivePages.length > 75) {
      throw new Error('PDF to PowerPoint supports up to 75 slides per run. Select fewer pages to keep the image-based presentation within browser memory limits.');
    }
    if (typeof document === 'undefined') {
      throw new Error('PDF to PowerPoint requires a browser with canvas support. It cannot produce a valid visual slide deck in a server or command-line runtime.');
    }
  } catch (cause) {
    try { await doc.destroy(); } catch { /* best-effort cleanup */ }
    try { await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
    throw cause;
  }

  try {
    for (let i = 0; i < effectivePages.length; i++) {
      if (options?.signal?.aborted) {
        throw new DOMException('Conversion cancelled', 'AbortError');
      }
      const pageNum = effectivePages[i];
      const pct = Math.round(15 + ((i + 1) / effectivePages.length) * 65);
      onProgress?.(pct, `Rendering slide ${i + 1} of ${effectivePages.length} (Page ${pageNum})...`);

      const page = await doc.getPage(pageNum);
      try {
        const viewport = page.getViewport({ scale: 1.5 });
        const MAX_CANVAS_PIXELS = 40_000_000;
        const MAX_CANVAS_SIDE = 10_000;
        if (
          viewport.width > MAX_CANVAS_SIDE ||
          viewport.height > MAX_CANVAS_SIDE ||
          viewport.width * viewport.height > MAX_CANVAS_PIXELS
        ) {
          throw new Error('PDF page ' + pageNum + ' exceeds the safe PowerPoint render dimensions at 1.5x. Lower the source page size or split the document.');
        }

        let canvas: HTMLCanvasElement | null = null;
        let dataUrl = '';
        try {
          canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width);
          canvas.height = Math.ceil(viewport.height);
          const ctx = canvas.getContext('2d');
          if (!ctx) throw new Error('Your browser could not create a canvas for PDF page ' + pageNum + '.');
          await page.render({ canvasContext: ctx, viewport, intent: 'print' }).promise;
          dataUrl = canvas.toDataURL('image/jpeg', 0.88);
          if (!dataUrl.startsWith('data:image/jpeg;base64,')) {
            throw new Error('Could not encode PDF page ' + pageNum + ' as a JPEG slide image.');
          }
        } finally {
          if (canvas) { canvas.width = 0; canvas.height = 0; }
        }

        const slide = pptx.addSlide();
        // Each slide includes an image of the original PDF page; it is not an
        // editable reconstruction of the original PDF objects.
        slide.addImage({
          data: dataUrl,
          x: '5%',
          y: '5%',
          w: '90%',
          h: '90%',
          sizing: { type: 'contain', w: 9.0, h: 5.0 },
        });

        // Add selectable text as speaker notes without silently truncating it.
        const textContent = await page.getTextContent();
        const pageText = (textContent.items as any[]).map((item) => item.str || '').join(' ').trim();
        if (pageText) {
          if (pageText.length > 50_000) {
            throw new Error('PDF page ' + pageNum + ' has more than 50,000 characters of selectable text. The slide image is not exported as a partial deck; split the source and retry.');
          }
          slide.addNotes(pageText);
        }
      } finally {
        page.cleanup();
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  } finally {
    try { await doc.destroy(); } catch { /* best-effort cleanup */ }
    try { await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
  }

  onProgress?.(85, 'Packaging .pptx presentation...');
  const pptxOutput = await pptx.write({ outputType: 'uint8array' });
  const outputBytes = new Uint8Array(pptxOutput as Uint8Array);
  if (outputBytes.byteLength > 100 * 1024 * 1024) {
    throw new Error('PDF to PowerPoint output exceeds the 100 MB safety limit. Select fewer slides or reduce source page complexity.');
  }

  // STRICT VERIFICATION: Verify valid PK ZIP and ppt/presentation.xml
  onProgress?.(95, 'Verifying PowerPoint package...');
  if (outputBytes.length < 4 || outputBytes[0] !== 0x50 || outputBytes[1] !== 0x4b) {
    throw new Error('PowerPoint presentation generation failed: Invalid PK ZIP structure.');
  }

  try {
    const zip = await JSZip.loadAsync(outputBytes);
    if (!zip.file('ppt/presentation.xml')) {
      throw new Error('PowerPoint verification failed: ppt/presentation.xml missing.');
    }
    const generatedSlideCount = Object.keys(zip.files).filter((path) => /^ppt\/slides\/slide\d+\.xml$/i.test(path)).length;
    if (generatedSlideCount !== effectivePages.length) {
      throw new Error('PowerPoint verification failed: expected ' + effectivePages.length + ' slides, found ' + generatedSlideCount + '.');
    }
  } catch (err: any) {
    throw new Error(`PowerPoint verification failed: ${err.message || err}`);
  }

  onProgress?.(100, 'PowerPoint conversion complete!');

  return {
    filename: sanitizeDownloadFilename(baseName, 'pptx'),
    bytes: outputBytes,
    slideCount: effectivePages.length,
  };
}
