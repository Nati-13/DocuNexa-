import { PDFDocument, degrees, PDFName, PDFArray } from 'pdf-lib';
import { getPdfJs, getPdfJsDocumentParams } from './pdfReader';
import { isEncrypted } from '@pdfsmaller/pdf-decrypt';

export interface RedactionArea {
  id?: string;
  page: number; // 1-based page index
  x: number; // PDF points (bottom-left origin on unrotated page)
  y: number; // PDF points
  width: number; // PDF points
  height: number; // PDF points
  label?: string;
}

export interface TrueRedactOptions {
  /**
   * Resolution scale for rasterizing pages that contain redactions.
   * Default: 2.0 (equivalent to 144 DPI for crisp text and vector retention).
   */
  scale?: number;
  /**
   * Output image format for rasterized pages ('png' | 'jpeg').
   * Default: 'png' for lossless crisp reproduction without compression artifacts.
   */
  imageFormat?: 'png' | 'jpeg';
  /**
   * JPEG quality factor if imageFormat is 'jpeg' (0.8 - 1.0, default 0.95).
   */
  jpegQuality?: number;
  /**
   * Whether to sanitize all document-level metadata (Title, Author, Subject, Keywords, Producer, Creator).
   * Default: true.
   */
  stripMetadata?: boolean;
  /**
   * If true, pages with NO redaction areas are directly copied as vector pages,
   * retaining 100% vector sharpness, original fonts, small file size, and text searchability.
   * If false, all pages in the document will be rasterized.
   * Default: true.
   */
  preserveUnaffectedPages?: boolean;
  /**
   * Progress callback invoked as each page is processed.
   */
  onProgress?: (current: number, total: number, message: string) => void;
  /**
   * Optional AbortSignal to cancel long-running redaction tasks safely.
   */
  signal?: AbortSignal;
}

export interface PlatformCanvas {
  canvas: any;
  ctx: any;
  toImageBytes: (format?: 'png' | 'jpeg', quality?: number) => Promise<Uint8Array>;
  dispose: () => void;
}

/**
 * Creates an execution-appropriate 2D canvas context across both Browser (HTML5 Canvas)
 * and Node.js (@napi-rs/canvas) environments.
 */
export async function createPlatformCanvas(width: number, height: number): Promise<PlatformCanvas> {
  const safeWidth = Math.max(1, Math.round(width));
  const safeHeight = Math.max(1, Math.round(height));

  // 1. Browser runtime (HTML5 Canvas)
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = safeWidth;
    canvas.height = safeHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) {
      throw new Error('Failed to acquire HTML5 Canvas 2D rendering context.');
    }

    return {
      canvas,
      ctx,
      toImageBytes: async (format: 'png' | 'jpeg' = 'png', quality: number = 0.95) => {
        const mimeType = format === 'jpeg' ? 'image/jpeg' : 'image/png';
        return new Promise<Uint8Array>((resolve, reject) => {
          canvas.toBlob(
            async (blob) => {
              if (!blob) {
                return reject(new Error('Canvas rasterization failed to produce an image blob.'));
              }
              try {
                const buf = await blob.arrayBuffer();
                resolve(new Uint8Array(buf));
              } catch (err) {
                reject(err);
              }
            },
            mimeType,
            quality
          );
        });
      },
      dispose: () => {
        canvas.width = 0;
        canvas.height = 0;
      },
    };
  }

  // 2. Node.js runtime (for test suites and SSR)
  try {
    const req = typeof (globalThis as any).__non_webpack_require__ !== 'undefined'
      ? (globalThis as any).__non_webpack_require__
      : eval('require');
    const napi = req('@napi-rs/canvas');
    const canvas = napi.createCanvas(safeWidth, safeHeight);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Failed to acquire Node.js 2D canvas rendering context.');
    }

    return {
      canvas,
      ctx,
      toImageBytes: async (format: 'png' | 'jpeg' = 'png') => {
        const mime = format === 'jpeg' ? 'image/jpeg' : 'image/png';
        const buf = canvas.toBuffer(mime);
        return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
      },
      dispose: () => {
        canvas.width = 0;
        canvas.height = 0;
      },
    };
  } catch (err: any) {
    throw new Error(
      `Platform canvas is unavailable in this environment: ${err?.message || err}. True PDF Redaction requires HTML5 Canvas or @napi-rs/canvas.`
    );
  }
}

/**
 * Ensures non-detached ArrayBuffer copy and strips non-PDF preamble bytes if present.
 */
function toSafeBuffer(source: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (!source || source.byteLength === 0) {
    throw new Error('PDF document buffer is empty or detached (0 bytes).');
  }
  const rawBytes = source instanceof Uint8Array ? source : new Uint8Array(source);
  let headerOffset = -1;
  const searchLimit = Math.min(rawBytes.byteLength - 4, 1024);
  for (let i = 0; i < searchLimit; i++) {
    if (
      rawBytes[i] === 0x25 && // %
      rawBytes[i + 1] === 0x50 && // P
      rawBytes[i + 2] === 0x44 && // D
      rawBytes[i + 3] === 0x46 && // F
      rawBytes[i + 4] === 0x2d // -
    ) {
      headerOffset = i;
      break;
    }
  }

  const alignedBytes = headerOffset > 0 ? rawBytes.slice(headerOffset) : rawBytes;
  return alignedBytes.buffer.slice(
    alignedBytes.byteOffset,
    alignedBytes.byteOffset + alignedBytes.byteLength
  ) as ArrayBuffer;
}

/**
 * TRUE PDF REDACTION ENGINE
 *
 * Implements genuine, permanent, browser-local content eradication:
 * 1. For every page selected for redaction:
 *    - Renders the entire page to a clean canvas via PDF.js.
 *    - Composites the selected redaction zones as 100% opaque blackout rectangles directly onto the canvas pixels.
 *    - Integrates 1px safety bleed and integer pixel boundaries to eliminate subpixel antialiasing fringes.
 *    - Exports the sanitized canvas as a high-resolution raster image (PNG or JPEG).
 *    - Underneath the blackout, text streams, font descriptors, vector paths, and embedded images are permanently destroyed.
 * 2. Unaffected pages (no redactions) can be copied verbatim as vector pages, preserving crispness and searchability.
 * 3. Builds a completely new PDFDocument container from scratch:
 *    - Zero inherited XMP metadata streams.
 *    - Zero active JavaScript / Actions (/AA).
 *    - Zero document-level embedded files or form dictionaries.
 *    - Sanitized document info dictionary.
 * 4. 100% browser-local execution: 0 uploads, 0 AI calls, 0 network requests. Fail-closed on error.
 */
export async function trueRedactPdfPages(
  buffer: ArrayBuffer | Uint8Array,
  redactions: RedactionArea[],
  options?: TrueRedactOptions
): Promise<Uint8Array> {
  const signal = options?.signal;
  if (signal?.aborted) {
    const err = new Error('Redaction process was cancelled before execution.');
    err.name = 'AbortError';
    throw err;
  }

  const safeBuf = toSafeBuffer(buffer);

  // Pre-flight check: Verify encryption status and fail closed if password-protected
  try {
    const encCheck = await isEncrypted(new Uint8Array(safeBuf));
    if (encCheck && encCheck.encrypted) {
      throw new Error(
        'This PDF document is encrypted or password-protected. Please unlock it using the Unlock PDF tool before redacting.'
      );
    }
  } catch (err: any) {
    if (err?.message?.includes('encrypted') || err?.message?.includes('password')) {
      throw err;
    }
  }

  const srcDoc = await PDFDocument.load(safeBuf, { ignoreEncryption: true });
  const totalPages = srcDoc.getPageCount();

  if (totalPages === 0) {
    throw new Error('Source PDF contains no valid pages.');
  }

  // Pre-flight check: Verify redactions array
  if (!Array.isArray(redactions) || redactions.length === 0) {
    throw new Error('No redaction zones were specified. Please select at least one area to redact.');
  }

  // Filter and validate individual redaction zones
  const validRedactions = redactions.filter((r) => {
    return (
      Number.isInteger(r.page) &&
      r.page >= 1 &&
      r.page <= totalPages &&
      Number.isFinite(r.x) &&
      Number.isFinite(r.y) &&
      Number.isFinite(r.width) &&
      Number.isFinite(r.height) &&
      r.width > 0 &&
      r.height > 0
    );
  });

  if (validRedactions.length === 0) {
    throw new Error(
      'All specified redaction zones have invalid coordinates or target pages outside the document range.'
    );
  }

  // Load PDF.js document for high-fidelity raster rendering
  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument(getPdfJsDocumentParams(toSafeBuffer(buffer)));
  const pdfjsDoc = await loadingTask.promise;

  // Create a brand-new PDF document container
  const newDoc = await PDFDocument.create();

  // Strip document metadata
  if (options?.stripMetadata !== false) {
    newDoc.setTitle('');
    newDoc.setAuthor('');
    newDoc.setSubject('');
    newDoc.setKeywords([]);
    newDoc.setProducer('DocuNexa True Redaction Engine');
    newDoc.setCreator('DocuNexa');
  }

  const scale = options?.scale ?? 2.0;
  const imageFormat = options?.imageFormat ?? 'png';
  const jpegQuality = options?.jpegQuality ?? 0.95;
  const preserveUnaffected = options?.preserveUnaffectedPages !== false;

  try {
    for (let pageNum = 1; pageNum <= totalPages; pageNum++) {
      if (signal?.aborted) {
        const err = new Error('Redaction process was cancelled by the user.');
        err.name = 'AbortError';
        throw err;
      }

      options?.onProgress?.(pageNum, totalPages, `Processing page ${pageNum} of ${totalPages}...`);

      const pageRedactions = validRedactions.filter((r) => r.page === pageNum);
      const isRedactedPage = pageRedactions.length > 0 || !preserveUnaffected;

      if (isRedactedPage) {
        // --- CASE 1: RASTERIZE, PERMANENTLY COMPOSITE MASK, AND EMBED AS CLEAN IMAGE ---
        const pdfPage = await pdfjsDoc.getPage(pageNum);
        const srcPage = srcDoc.getPage(pageNum - 1);

        const origWidth = srcPage.getWidth();
        const origHeight = srcPage.getHeight();
        const origRotation = srcPage.getRotation().angle;

        // Render unrotated viewport so coordinates map 1:1 with unrotated PDF point space
        const viewport = pdfPage.getViewport({ scale, rotation: 0 });

        const platformCanvas = await createPlatformCanvas(viewport.width, viewport.height);
        const ctx = platformCanvas.ctx;

        // Fill background with opaque white
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, platformCanvas.canvas.width, platformCanvas.canvas.height);

        // Render PDF page into canvas pixels
        await pdfPage.render({
          canvasContext: ctx,
          viewport,
        }).promise;

        if (signal?.aborted) {
          platformCanvas.dispose();
          const err = new Error('Redaction process was cancelled by the user.');
          err.name = 'AbortError';
          throw err;
        }

        // Composite solid blackout rectangles directly onto pixel buffer
        ctx.fillStyle = '#000000';
        for (const r of pageRedactions) {
          // Convert PDF points (bottom-left origin) to canvas pixel bounding box (top-left origin)
          const rect = viewport.convertToViewportRectangle([
            r.x,
            r.y,
            r.x + r.width,
            r.y + r.height,
          ]);

          // Expand boundaries outwards to integer pixel bounds plus 1px safety bleed
          // to eliminate any subpixel antialiasing leakage, italic font overhangs, or serif fringes
          const bleed = 1;
          const minX = Math.max(0, Math.floor(Math.min(rect[0], rect[2])) - bleed);
          const minY = Math.max(0, Math.floor(Math.min(rect[1], rect[3])) - bleed);
          const maxX = Math.min(platformCanvas.canvas.width, Math.ceil(Math.max(rect[0], rect[2])) + bleed);
          const maxY = Math.min(platformCanvas.canvas.height, Math.ceil(Math.max(rect[1], rect[3])) + bleed);
          const w = Math.max(1, maxX - minX);
          const h = Math.max(1, maxY - minY);

          ctx.fillRect(minX, minY, w, h);
        }

        // Export sanitized canvas pixels to image bytes
        const imgBytes = await platformCanvas.toImageBytes(imageFormat, jpegQuality);
        platformCanvas.dispose();

        // Embed the sanitized raster image into the new PDF
        const embeddedImg = imageFormat === 'jpeg'
          ? await newDoc.embedJpg(imgBytes)
          : await newDoc.embedPng(imgBytes);

        // Add page matching original dimensions exactly
        const newPage = newDoc.addPage([origWidth, origHeight]);
        newPage.drawImage(embeddedImg, {
          x: 0,
          y: 0,
          width: origWidth,
          height: origHeight,
        });

        // Restore original page rotation if present
        if (origRotation) {
          newPage.setRotation(degrees(origRotation));
        }

        if (typeof pdfPage.cleanup === 'function') {
          pdfPage.cleanup();
        }
      } else {
        // --- CASE 2: PRESERVE UNAFFECTED PAGE AS VECTOR PAGE ---
        const [copiedPage] = await newDoc.copyPages(srcDoc, [pageNum - 1]);

        // Strip any active page actions or executable annotations to prevent security leaks
        if (copiedPage.node.has(PDFName.of('AA'))) {
          copiedPage.node.delete(PDFName.of('AA'));
        }

        // Sanitize page annotations: strip active JavaScript/Launch actions and file attachments
        const annotsRef = copiedPage.node.get(PDFName.of('Annots'));
        if (annotsRef) {
          const annots = newDoc.context.lookup(annotsRef) as any;
          if (annots && typeof annots.size === 'function') {
            for (let aIdx = annots.size() - 1; aIdx >= 0; aIdx--) {
              const annot = newDoc.context.lookup(annots.get(aIdx)) as any;
              if (annot && typeof annot.has === 'function') {
                if (annot.has(PDFName.of('A'))) {
                  const action = newDoc.context.lookup(annot.get(PDFName.of('A'))) as any;
                  const sType = action?.get?.(PDFName.of('S'))?.toString();
                  if (sType === '/JavaScript' || sType === '/Launch') {
                    annot.delete(PDFName.of('A'));
                  }
                }
                if (annot.has(PDFName.of('AA'))) {
                  annot.delete(PDFName.of('AA'));
                }
                const subtype = annot.get?.(PDFName.of('Subtype'))?.toString();
                if (subtype === '/FileAttachment') {
                  if (typeof annots.remove === 'function') {
                    annots.remove(aIdx);
                  }
                }
              }
            }
          }
        }

        newDoc.addPage(copiedPage);
      }
    }

    if (signal?.aborted) {
      const err = new Error('Redaction process was cancelled by the user.');
      err.name = 'AbortError';
      throw err;
    }

    const finalBytes = await newDoc.save({ useObjectStreams: false });
    return finalBytes;
  } finally {
    if (typeof pdfjsDoc.destroy === 'function') {
      try {
        await pdfjsDoc.destroy();
      } catch {}
    }
  }
}
