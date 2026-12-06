import { PDFDocument, rgb, degrees, StandardFonts, PDFName, PDFArray } from 'pdf-lib';
import pako from 'pako';
import JSZip from 'jszip';
import { getPdfJs, getPdfJsDocumentParams } from './pdfReader';
import { encryptPDF, EncryptPDFOptions } from '@pdfsmaller/pdf-encrypt';
import { decryptPDF, isEncrypted } from '@pdfsmaller/pdf-decrypt';
import { sanitizeBaseName, sanitizeDownloadFilename } from './downloadContract';
import { resolvePdfPageSelection } from './tools/pdfPageSelection';
import {
  trueRedactPdfPages,
  TrueRedactOptions,
  createPlatformCanvas,
  MAX_CANVAS_DIMENSION,
  MAX_CANVAS_PIXELS,
} from './redactionEngine';

export { trueRedactPdfPages, createPlatformCanvas, MAX_CANVAS_DIMENSION, MAX_CANVAS_PIXELS };
export type { TrueRedactOptions };

/**
 * Ensures safe non-detached ArrayBuffer slice, strips leading preamble / BOM bytes if present,
 * and validates non-zero size before parsing.
 */
function toSafeBuffer(source: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (!source || source.byteLength === 0) {
    throw new Error('PDF document buffer is empty or detached (0 bytes).');
  }
  const rawBytes = source instanceof Uint8Array ? source : new Uint8Array(source);
  // Scan for %PDF- header within the first 1024 bytes
  let headerOffset = -1;
  const searchLimit = Math.min(rawBytes.byteLength - 4, 1024);
  for (let i = 0; i < searchLimit; i++) {
    if (
      rawBytes[i] === 0x25 &&
      rawBytes[i + 1] === 0x50 &&
      rawBytes[i + 2] === 0x44 &&
      rawBytes[i + 3] === 0x46 &&
      rawBytes[i + 4] === 0x2d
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

// ----------------------------------------------------------------------
// 1. MERGE PDF
// ----------------------------------------------------------------------
export async function mergePdfs(buffers: ArrayBuffer[]): Promise<Uint8Array> {
  if (buffers.length === 0) throw new Error('No PDF files provided to merge.');
  const mergedPdf = await PDFDocument.create();

  for (const buf of buffers) {
    const srcDoc = await PDFDocument.load(toSafeBuffer(buf));
    const indices = srcDoc.getPageIndices();
    const copiedPages = await mergedPdf.copyPages(srcDoc, indices);
    copiedPages.forEach((page) => mergedPdf.addPage(page));
  }

  return await mergedPdf.save();
}

// ----------------------------------------------------------------------
// 2. SPLIT PDF (Ranges or Every N pages)
// ----------------------------------------------------------------------
export async function splitPdfByRanges(
  buffer: ArrayBuffer,
  ranges: { start: number; end: number; name: string }[]
): Promise<{ name: string; bytes: Uint8Array }[]> {
  if (!Array.isArray(ranges) || ranges.length === 0) {
    throw new Error('Enter at least one valid page range before splitting.');
  }

  const srcDoc = await PDFDocument.load(toSafeBuffer(buffer));
  const totalPages = srcDoc.getPageCount();
  if (totalPages < 1) {
    throw new Error('The PDF does not contain any pages to split.');
  }
  const results: { name: string; bytes: Uint8Array }[] = [];

  for (let index = 0; index < ranges.length; index += 1) {
    const r = ranges[index];
    if (!Number.isInteger(r?.start) || !Number.isInteger(r?.end)) {
      throw new Error('Page range ' + (index + 1) + ' must use whole-number page indexes.');
    }
    if (r.start < 1 || r.end < r.start || r.end > totalPages) {
      throw new Error(
        'Page range ' + (index + 1) + ' (' + r.start + '-' + r.end +
        ') is invalid. Use a start page of at least 1, an end page no earlier than the start, and a maximum of ' + totalPages + '.'
      );
    }
    const safeStart = r.start;
    const safeEnd = r.end;
    const indices: number[] = [];
    for (let p = safeStart; p <= safeEnd; p++) {
      indices.push(p - 1);
    }

    const subDoc = await PDFDocument.create();
    const copied = await subDoc.copyPages(srcDoc, indices);
    copied.forEach((p) => subDoc.addPage(p));
    const bytes = await subDoc.save();
    results.push({ name: r.name, bytes });
  }

  return results;
}

export async function splitPdfEveryNPages(
  buffer: ArrayBuffer,
  n: number,
  baseFilename: string
): Promise<{ name: string; bytes: Uint8Array }[]> {
  if (!Number.isInteger(n) || n < 1) {
    throw new Error('Split every N pages requires a positive whole number (1 or greater).');
  }
  const srcDoc = await PDFDocument.load(toSafeBuffer(buffer));
  const totalPages = srcDoc.getPageCount();
  if (totalPages < 1) throw new Error('The PDF does not contain any pages to split.');
  const results: { name: string; bytes: Uint8Array }[] = [];
  const safeN = n;
  const cleanBase = sanitizeBaseName(baseFilename, 'document');

  let chunkIndex = 1;
  for (let start = 1; start <= totalPages; start += safeN) {
    const end = Math.min(start + safeN - 1, totalPages);
    const indices: number[] = [];
    for (let p = start; p <= end; p++) {
      indices.push(p - 1);
    }

    const subDoc = await PDFDocument.create();
    const copied = await subDoc.copyPages(srcDoc, indices);
    copied.forEach((p) => subDoc.addPage(p));
    const bytes = await subDoc.save();

    const name = sanitizeDownloadFilename(`${cleanBase} - Part ${chunkIndex} (pages ${start}-${end})`, 'pdf');
    results.push({ name, bytes });
    chunkIndex++;
  }

  return results;
}

// ----------------------------------------------------------------------
// 3. REMOVE PAGES
// ----------------------------------------------------------------------
export async function removePdfPages(
  buffer: ArrayBuffer,
  pagesToRemove: number[]
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(toSafeBuffer(buffer));
  const totalPages = srcDoc.getPageCount();
  const validatedPages = resolvePdfPageSelection(pagesToRemove, totalPages, 'Remove Pages');
  const removeSet = new Set(validatedPages);

  const indicesToKeep: number[] = [];
  for (let p = 1; p <= totalPages; p++) {
    if (!removeSet.has(p)) {
      indicesToKeep.push(p - 1);
    }
  }

  if (indicesToKeep.length === 0) {
    throw new Error('Cannot remove all pages: at least one page must remain.');
  }

  const newDoc = await PDFDocument.create();
  const copied = await newDoc.copyPages(srcDoc, indicesToKeep);
  copied.forEach((p) => newDoc.addPage(p));
  return await newDoc.save();
}

// ----------------------------------------------------------------------
// 4. EXTRACT PAGES
// ----------------------------------------------------------------------
export async function extractPdfPages(
  buffer: ArrayBuffer,
  pagesToKeep: number[]
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(toSafeBuffer(buffer));
  const totalPages = srcDoc.getPageCount();
  const validatedPages = resolvePdfPageSelection(pagesToKeep, totalPages, 'Extract Pages');
  const indices = validatedPages.map((page) => page - 1);

  const newDoc = await PDFDocument.create();
  const copied = await newDoc.copyPages(srcDoc, indices);
  copied.forEach((p) => newDoc.addPage(p));
  return await newDoc.save();
}

// ----------------------------------------------------------------------
// 5. ORGANIZE (Reorder, Rotate individual sheets, Delete)
// ----------------------------------------------------------------------
export async function organizePdfPages(
  buffer: ArrayBuffer,
  pageConfigs: { pageIndex: number; rotation: number }[]
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(toSafeBuffer(buffer));
  const sourcePageCount = srcDoc.getPageCount();
  if (!Array.isArray(pageConfigs) || pageConfigs.length === 0) {
    throw new Error('Organize PDF requires at least one selected source page.');
  }

  const seenPages = new Set<number>();
  for (let index = 0; index < pageConfigs.length; index += 1) {
    const cfg = pageConfigs[index];
    if (!Number.isInteger(cfg?.pageIndex) || cfg.pageIndex < 0 || cfg.pageIndex >= sourcePageCount) {
      throw new Error('Organize PDF page item ' + (index + 1) + ' has an invalid source page index.');
    }
    if (seenPages.has(cfg.pageIndex)) {
      throw new Error('Organize PDF selected source page ' + (cfg.pageIndex + 1) + ' more than once.');
    }
    seenPages.add(cfg.pageIndex);
    if (!Number.isInteger(cfg.rotation) || cfg.rotation % 90 !== 0) {
      throw new Error('Organize PDF rotations must be whole multiples of 90 degrees.');
    }
  }

  const newDoc = await PDFDocument.create();
  for (const cfg of pageConfigs) {
    const [copied] = await newDoc.copyPages(srcDoc, [cfg.pageIndex]);
    const currentRot = copied.getRotation().angle;
    const finalRot = ((currentRot + cfg.rotation) % 360 + 360) % 360;
    copied.setRotation(degrees(finalRot));
    newDoc.addPage(copied);
  }

  return await newDoc.save();
}

// ----------------------------------------------------------------------
// 6. ROTATE PDF (All, selected pages, or per-page rotation map)
// ----------------------------------------------------------------------
export async function rotatePdf(
  buffer: ArrayBuffer,
  degreesDelta: number | Record<number, number>,
  targetPages?: number[]
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(toSafeBuffer(buffer));
  const pages = srcDoc.getPages();
  if (pages.length === 0) throw new Error('Rotate PDF cannot process a document with no pages.');
  const validatedTargetPages = targetPages === undefined
    ? undefined
    : resolvePdfPageSelection(targetPages, pages.length, 'Rotate PDF');
  const targetSet = validatedTargetPages ? new Set(validatedTargetPages) : null;

  const isOrthogonalRotation = (value: number) =>
    Number.isFinite(value) && Number.isInteger(value) && value % 90 === 0;

  if (typeof degreesDelta === 'number') {
    if (!isOrthogonalRotation(degreesDelta)) {
      throw new Error('Rotate PDF accepts only whole multiples of 90 degrees.');
    }
  } else if (degreesDelta && typeof degreesDelta === 'object' && !Array.isArray(degreesDelta)) {
    const entries = Object.entries(degreesDelta);
    if (entries.length === 0) throw new Error('Provide at least one page rotation or an all-pages rotation.');
    for (const [pageKey, delta] of entries) {
      const pageNumber = Number(pageKey);
      if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pages.length) {
        throw new Error('Rotate PDF received an invalid page number: ' + pageKey + '.');
      }
      if (typeof delta !== 'number' || !isOrthogonalRotation(delta)) {
        throw new Error('Rotate PDF page ' + pageKey + ' must use a whole multiple of 90 degrees.');
      }
    }
  } else {
    throw new Error('Rotate PDF requires a valid page rotation.');
  }

  pages.forEach((page, idx) => {
    const pageNum = idx + 1;
    let delta = 0;
    if (typeof degreesDelta === 'number') {
      if (!targetSet || targetSet.has(pageNum)) delta = degreesDelta;
    } else if (Object.prototype.hasOwnProperty.call(degreesDelta, pageNum)) {
      delta = degreesDelta[pageNum];
    }
    if (delta !== 0) {
      const current = page.getRotation().angle;
      page.setRotation(degrees(((current + delta) % 360 + 360) % 360));
    }
  });

  return await srcDoc.save();
}

// ----------------------------------------------------------------------
// 7. ADD PAGE NUMBERS
// ----------------------------------------------------------------------
export interface PageNumberOptions {
  position: 'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-right' | 'top-center' | 'top-left';
  startNumber: number;
  format: 'number' | 'page-of-total' | 'roman';
  fontSize: number;
  colorHex?: string;
  margin?: number;
}

export async function addPageNumbersToPdf(
  buffer: ArrayBuffer,
  options: PageNumberOptions
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(toSafeBuffer(buffer));
  const pages = srcDoc.getPages();
  const total = pages.length;
  if (total < 1) throw new Error('Add Page Numbers cannot process a document with no pages.');
  const validPositions = new Set(['bottom-center', 'bottom-right', 'bottom-left', 'top-right', 'top-center', 'top-left']);
  const validFormats = new Set(['number', 'page-of-total', 'roman']);
  if (!options || !validPositions.has(options.position) || !validFormats.has(options.format)) {
    throw new Error('Choose a supported page-number position and format.');
  }
  if (!Number.isInteger(options.startNumber) || options.startNumber < 1 || options.startNumber > 1_000_000) {
    throw new Error('Page numbering must start with a whole number from 1 to 1,000,000.');
  }
  if (!Number.isFinite(options.fontSize) || options.fontSize < 6 || options.fontSize > 48) {
    throw new Error('Page-number font size must be between 6 and 48 points.');
  }
  const fontSize = options.fontSize;
  const margin = options.margin ?? 30;
  if (!Number.isFinite(margin) || margin < 0 || margin > 500) {
    throw new Error('Page-number margin must be between 0 and 500 points.');
  }
  if (options.format === 'roman' && options.startNumber + total - 1 > 3999) {
    throw new Error('Roman page numbering supports values up to 3,999. Choose a smaller start number or numeric format.');
  }
  if (options.colorHex && !/^#([0-9a-f]{6})$/i.test(options.colorHex)) {
    throw new Error('Page-number color must be a six-digit hexadecimal color such as #336699.');
  }
  const font = await srcDoc.embedFont(StandardFonts.Helvetica);

  // Parse color if provided
  let color = rgb(0.3, 0.3, 0.3);
  if (options.colorHex && /^#([0-9a-f]{6})$/i.test(options.colorHex)) {
    const r = parseInt(options.colorHex.slice(1, 3), 16) / 255;
    const g = parseInt(options.colorHex.slice(3, 5), 16) / 255;
    const b = parseInt(options.colorHex.slice(5, 7), 16) / 255;
    color = rgb(r, g, b);
  }

  pages.forEach((page, idx) => {
    const currentNum = options.startNumber + idx;
    const { width, height } = page.getSize();
    let text = `${currentNum}`;
    if (options.format === 'page-of-total') {
      text = `Page ${currentNum} of ${total}`;
    } else if (options.format === 'roman') {
      const romanNumerals = [
        { v: 1000, s: 'M' }, { v: 900, s: 'CM' }, { v: 500, s: 'D' }, { v: 400, s: 'CD' },
        { v: 100, s: 'C' }, { v: 90, s: 'XC' }, { v: 50, s: 'L' }, { v: 40, s: 'XL' },
        { v: 10, s: 'X' }, { v: 9, s: 'IX' }, { v: 5, s: 'V' }, { v: 4, s: 'IV' }, { v: 1, s: 'I' }
      ];
      let num = currentNum;
      let roman = '';
      for (const { v, s } of romanNumerals) {
        while (num >= v) {
          roman += s;
          num -= v;
        }
      }
      text = roman;
    }

    const textWidth = font.widthOfTextAtSize(text, fontSize);
    let x = width / 2 - textWidth / 2;
    let y = margin;

    switch (options.position) {
      case 'bottom-center':
        x = width / 2 - textWidth / 2;
        y = margin;
        break;
      case 'bottom-right':
        x = width - textWidth - margin;
        y = margin;
        break;
      case 'bottom-left':
        x = margin;
        y = margin;
        break;
      case 'top-left':
        x = margin;
        y = height - margin - fontSize;
        break;
      case 'top-right':
        x = width - textWidth - margin;
        y = height - margin - fontSize;
        break;
      case 'top-center':
        x = width / 2 - textWidth / 2;
        y = height - margin - fontSize;
        break;
    }
    if (x < 0 || y < 0 || x + textWidth > width || y + fontSize > height) {
      throw new Error('Page number does not fit inside page ' + (idx + 1) + '. Reduce the font size or margin.');
    }

    page.drawText(text, {
      x,
      y,
      size: fontSize,
      font,
      color,
    });
  });

  return await srcDoc.save();
}

// ----------------------------------------------------------------------
// 8. ADD WATERMARK
// ----------------------------------------------------------------------
export interface WatermarkOptions {
  text: string;
  opacity: number;
  rotation: number;
  fontSize: number;
  colorHex?: string;
  color?: { r: number; g: number; b: number };
  x?: number; // In PDF points from bottom-left
  y?: number; // In PDF points from bottom-left
  targetPages?: number[]; // Specific 1-indexed pages, or all if undefined
}

export async function addWatermarkToPdf(
  buffer: ArrayBuffer,
  options: WatermarkOptions
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(toSafeBuffer(buffer));
  const font = await srcDoc.embedFont(StandardFonts.HelveticaBold);
  const pages = srcDoc.getPages();

  if (pages.length === 0) {
    throw new Error('PDF document contains 0 pages for watermarking.');
  }

  // Standard PDF fonts cannot faithfully encode arbitrary scripts. Reject rather
  // than silently replacing a user's annotation text with spaces.
  if (options.text && /[^\x20-\x7E]/.test(options.text)) {
    throw new Error('PDF text stamping currently supports basic ASCII characters only. Unsupported script characters were not removed or silently replaced; use a font-enabled editor for this text.');
  }
  const safeText = options.text.trim() || 'CONFIDENTIAL';

  // Parse color if rgb object or hex is provided
  let color = rgb(0.6, 0.6, 0.6);
  if (options.color) {
    color = rgb(options.color.r, options.color.g, options.color.b);
  } else if (options.colorHex && /^#([0-9a-f]{6})$/i.test(options.colorHex)) {
    const r = parseInt(options.colorHex.slice(1, 3), 16) / 255;
    const g = parseInt(options.colorHex.slice(3, 5), 16) / 255;
    const b = parseInt(options.colorHex.slice(5, 7), 16) / 255;
    color = rgb(r, g, b);
  }

  if (!Number.isFinite(options.opacity) || options.opacity < 0 || options.opacity > 1) {
    throw new Error('Watermark opacity must be between 0 and 100%.');
  }
  if (!Number.isFinite(options.fontSize) || options.fontSize < 8 || options.fontSize > 120) {
    throw new Error('Watermark font size must be between 8 and 120 points.');
  }
  if (!Number.isFinite(options.rotation)) {
    throw new Error('Watermark rotation must be a finite number of degrees.');
  }
  const safeOpacity = options.opacity;
  const safeFontSize = options.fontSize;
  const validatedTargetPages = options.targetPages === undefined
    ? undefined
    : resolvePdfPageSelection(options.targetPages, pages.length, 'Add Watermark');
  const targetSet = validatedTargetPages ? new Set(validatedTargetPages) : null;

  if (options.color) {
    const channels = [options.color.r, options.color.g, options.color.b];
    if (channels.some((channel) => !Number.isFinite(channel) || channel < 0 || channel > 1)) {
      throw new Error('Watermark RGB color channels must each be between 0 and 1.');
    }
  } else if (options.colorHex && !/^#([0-9a-f]{6})$/i.test(options.colorHex)) {
    throw new Error('Watermark color must be a six-digit hexadecimal color such as #336699.');
  }

  if ((options.x === undefined) !== (options.y === undefined) ||
      (options.x !== undefined && !Number.isFinite(options.x)) ||
      (options.y !== undefined && !Number.isFinite(options.y))) {
    throw new Error('Custom watermark coordinates must include finite X and Y values.');
  }

  pages.forEach((page, idx) => {
    const pageNum = idx + 1;
    if (targetSet && !targetSet.has(pageNum)) {
      return;
    }

    const { width, height } = page.getSize();
    const textWidth = font.widthOfTextAtSize(safeText, safeFontSize);

    let drawX: number;
    let drawY: number;

    if (options.x !== undefined && options.y !== undefined) {
      drawX = options.x;
      drawY = options.y;
    } else {
      drawX = Math.max(10, width / 2 - textWidth / 2);
      drawY = height / 2;
    }
    if (drawX < 0 || drawY < 0 || drawX + textWidth > width || drawY + safeFontSize > height) {
      throw new Error('Watermark does not fit within page ' + pageNum + '. Adjust its position or reduce font size.');
    }

    page.drawText(safeText, {
      x: drawX,
      y: drawY,
      size: safeFontSize,
      font,
      color,
      opacity: safeOpacity,
      rotate: degrees(options.rotation ?? 45),
    });
  });

  const outputBytes = await srcDoc.save();

  // Acceptance Verification: Ensure watermarked PDF opens cleanly and has identical page count
  const verifyDoc = await PDFDocument.load(outputBytes);
  if (verifyDoc.getPageCount() !== pages.length) {
    throw new Error('Watermark verification failed: output page count mismatch.');
  }

  return outputBytes;
}

export type ImageInputItem = File | Blob | { buffer: ArrayBuffer | Uint8Array; name?: string; type?: string };

const MAX_IMAGES_PER_PDF = 100;
const MAX_IMAGE_FILE_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_IMAGE_BYTES = 100 * 1024 * 1024;
const MAX_IMAGE_PIXELS = 16_000_000;

function assertSafeImageDimensions(width: number, height: number, label: string): void {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error(label + ': image dimensions are invalid.');
  }
  if (width > 8192 || height > 8192 || width * height > MAX_IMAGE_PIXELS) {
    throw new Error(label + ': decoded image exceeds the safe 16-million-pixel limit. Resize it before compiling the PDF.');
  }
}

export async function imagesToPdf(
  imageFiles: ImageInputItem[],
  onProgress?: (current: number, total: number) => void
): Promise<Uint8Array> {
  if (!Array.isArray(imageFiles) || imageFiles.length === 0) {
    throw new Error('Choose at least one image before creating a PDF.');
  }
  if (imageFiles.length > MAX_IMAGES_PER_PDF) {
    throw new Error('Image to PDF supports up to ' + MAX_IMAGES_PER_PDF + ' images per document.');
  }

  const pdfDoc = await PDFDocument.create();
  let combinedInputBytes = 0;

  for (let idx = 0; idx < imageFiles.length; idx += 1) {
    const item = imageFiles[idx];
    const label = (item && typeof item === 'object' && 'name' in item && item.name)
      ? String(item.name)
      : 'Image ' + (idx + 1);
    onProgress?.(idx + 1, imageFiles.length);

    let rawBuffer: ArrayBuffer;
    let mimeType = '';
    let itemName = label;
    if (item && typeof (item as any).arrayBuffer === 'function') {
      rawBuffer = await (item as any).arrayBuffer();
      mimeType = String((item as any).type || '').toLowerCase();
    } else if (item && typeof item === 'object' && 'buffer' in item) {
      const source = item.buffer;
      rawBuffer = source instanceof Uint8Array
        ? source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength) as ArrayBuffer
        : source;
      mimeType = String((item as any).type || '').toLowerCase();
    } else {
      throw new Error(label + ': the selected item is not a readable image file.');
    }

    const bytes = new Uint8Array(rawBuffer);
    if (bytes.byteLength === 0) {
      throw new Error(label + ': image file is empty. No selected item was silently skipped.');
    }
    if (bytes.byteLength > MAX_IMAGE_FILE_BYTES) {
      throw new Error(label + ': image exceeds the 20 MB per-file limit.');
    }
    combinedInputBytes += bytes.byteLength;
    if (combinedInputBytes > MAX_TOTAL_IMAGE_BYTES) {
      throw new Error('Selected images exceed the 100 MB combined input limit. Split the images into smaller PDF batches.');
    }

    const isPng =
      bytes.length > 24 &&
      bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a;
    const isJpeg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    const isWebp =
      bytes.length > 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
      bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
    const isBmp = bytes.length > 2 && bytes[0] === 0x42 && bytes[1] === 0x4d;
    const isGif = bytes.length > 6 && String.fromCharCode(...bytes.slice(0, 6)).startsWith('GIF8');
    const isTiff =
      bytes.length > 4 &&
      ((bytes[0] === 0x49 && bytes[1] === 0x49 && bytes[2] === 0x2a && bytes[3] === 0x00) ||
       (bytes[0] === 0x4d && bytes[1] === 0x4d && bytes[2] === 0x00 && bytes[3] === 0x2a));

    if (!isPng && !isJpeg && !isWebp && !isBmp && !isGif && !isTiff) {
      throw new Error(label + ': unsupported or invalid image format. Use PNG, JPEG, WEBP, BMP, GIF, or TIFF.');
    }

    let embeddedImage: any = null;
    if (isPng) {
      const view = new DataView(rawBuffer);
      assertSafeImageDimensions(view.getUint32(16), view.getUint32(20), label);
      try {
        embeddedImage = await pdfDoc.embedPng(bytes);
      } catch (cause: any) {
        throw new Error(label + ': PNG decoding failed. ' + (cause?.message || String(cause)));
      }
    } else if (isJpeg && (typeof window === 'undefined' || typeof document === 'undefined')) {
      try {
        embeddedImage = await pdfDoc.embedJpg(bytes);
      } catch (cause: any) {
        throw new Error(label + ': JPEG decoding failed. ' + (cause?.message || String(cause)));
      }
    } else {
      if (typeof window === 'undefined' || typeof document === 'undefined' || typeof createImageBitmap === 'undefined') {
        throw new Error(label + ': this image format requires browser image decoding. Open DocuNexa in a modern browser and retry.');
      }

      let bitmap: ImageBitmap | null = null;
      let canvas: HTMLCanvasElement | null = null;
      try {
        const blob = new Blob([bytes], { type: mimeType || (isJpeg ? 'image/jpeg' : isWebp ? 'image/webp' : isBmp ? 'image/bmp' : isGif ? 'image/gif' : 'image/tiff') });
        try {
          bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
        } catch {
          bitmap = await createImageBitmap(blob);
        }
        assertSafeImageDimensions(bitmap.width, bitmap.height, label);

        canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Your browser could not create an image processing canvas.');
        context.fillStyle = '#FFFFFF';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(bitmap, 0, 0);

        const jpegBytes = await new Promise<Uint8Array>((resolve, reject) => {
          canvas!.toBlob((result) => {
            if (!result) {
              reject(new Error('The browser failed to encode the decoded image.'));
              return;
            }
            result.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer))).catch(reject);
          }, 'image/jpeg', 0.95);
        });
        embeddedImage = await pdfDoc.embedJpg(jpegBytes);
      } catch (cause: any) {
        throw new Error(label + ': image decoding or normalization failed. ' + (cause?.message || String(cause)));
      } finally {
        if (bitmap) bitmap.close();
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
      }
    }

    const { width, height } = embeddedImage.scale(1);
    const page = pdfDoc.addPage([width, height]);
    page.drawImage(embeddedImage, { x: 0, y: 0, width, height });
  }

  if (pdfDoc.getPageCount() !== imageFiles.length) {
    throw new Error('Image to PDF verification failed: expected ' + imageFiles.length + ' output pages but created ' + pdfDoc.getPageCount() + '.');
  }
  const outputBytes = await pdfDoc.save();
  if (outputBytes.byteLength > 150 * 1024 * 1024) {
    throw new Error('Image to PDF output exceeds the 150 MB safety limit. Reduce image dimensions or split the batch.');
  }
  return outputBytes;
}

// ----------------------------------------------------------------------
// 10. PDF TO IMAGES
// ----------------------------------------------------------------------
export interface PdfToImagesOptions {
  pages?: number[]; // Specific 1-based page numbers to render (defaults to all)
  scale?: number; // Viewport scale multiplier (default: 1.5)
  format?: 'image/jpeg' | 'image/png'; // Output image format (default: 'image/jpeg')
  quality?: number; // Compression quality for JPEG (default: 0.92)
  signal?: AbortSignal;
  skipDataUrl?: boolean;
}

export async function pdfToImages(
  buffer: ArrayBuffer,
  scaleOrOptions: number | PdfToImagesOptions = 1.5,
  onProgress?: (current: number, total: number) => void
): Promise<{ pageNumber: number; blob: Blob; dataUrl: string }[]> {
  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument(getPdfJsDocumentParams(toSafeBuffer(buffer)));
  let pdfDoc: any = null;

  try {
    pdfDoc = await loadingTask.promise;
    const totalPages = Number(pdfDoc.numPages) || 0;
    let scale = 1.5;
    let selectedPages: number[] | undefined;
    let mimeType = 'image/jpeg';
    let quality = 0.92;

    if (typeof scaleOrOptions === 'number') {
      scale = scaleOrOptions;
    } else if (scaleOrOptions && typeof scaleOrOptions === 'object') {
      if (scaleOrOptions.scale !== undefined) scale = scaleOrOptions.scale;
      if (scaleOrOptions.pages !== undefined) selectedPages = scaleOrOptions.pages;
      if (scaleOrOptions.format === 'image/png') mimeType = 'image/png';
      if (scaleOrOptions.format !== undefined && scaleOrOptions.format !== 'image/png' && scaleOrOptions.format !== 'image/jpeg') {
        throw new Error('PDF to JPG supports JPEG or PNG output only.');
      }
      if (scaleOrOptions.quality !== undefined) quality = scaleOrOptions.quality;
    }

    if (!Number.isFinite(scale) || scale < 0.5 || scale > 3) {
      throw new Error('PDF to JPG resolution scale must be between 0.5x and 3.0x.');
    }
    if (!Number.isFinite(quality) || quality < 0 || quality > 1) {
      throw new Error('PDF to JPG image quality must be between 0 and 1.');
    }

    const pagesToProcess = resolvePdfPageSelection(selectedPages, totalPages, 'PDF to JPG');
    const MAX_PAGES_PER_EXPORT = 100;
    const MAX_CANVAS_PIXELS = 45_000_000;
    const MAX_TOTAL_CANVAS_PIXELS = 150_000_000;
    const MAX_OUTPUT_BYTES = 150 * 1024 * 1024;
    const MAX_CANVAS_SIDE = 10_000;
    let totalRenderedPixels = 0;
    let totalEncodedBytes = 0;
    if (pagesToProcess.length > MAX_PAGES_PER_EXPORT) {
      throw new Error('PDF to JPG supports up to ' + MAX_PAGES_PER_EXPORT + ' output pages per run. Choose a smaller page range to protect browser memory.');
    }

    const images: { pageNumber: number; blob: Blob; dataUrl: string }[] = [];
    const skipDataUrl = typeof scaleOrOptions === 'object' ? Boolean(scaleOrOptions?.skipDataUrl) : false;

    for (let index = 0; index < pagesToProcess.length; index += 1) {
      if (typeof scaleOrOptions === 'object' && scaleOrOptions?.signal?.aborted) {
        throw new DOMException('Conversion cancelled', 'AbortError');
      }
      const pageNum = pagesToProcess[index];
      onProgress?.(index + 1, pagesToProcess.length);
      const page = await pdfDoc.getPage(pageNum);
      let canvas: HTMLCanvasElement | null = null;
      try {
        const viewport = page.getViewport({ scale });
        const pagePixels = Math.ceil(viewport.width) * Math.ceil(viewport.height);
        if (viewport.width > MAX_CANVAS_SIDE || viewport.height > MAX_CANVAS_SIDE || pagePixels > MAX_CANVAS_PIXELS) {
          throw new Error('Page ' + pageNum + ' at ' + scale + 'x exceeds the safe canvas dimensions. Lower the resolution preset or select fewer pages.');
        }
        totalRenderedPixels += pagePixels;
        if (totalRenderedPixels > MAX_TOTAL_CANVAS_PIXELS) {
          throw new Error('PDF to JPG exceeded the 150-million-pixel whole-job budget. Reduce pages or resolution to protect browser memory.');
        }
        canvas = document.createElement('canvas');
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Your browser could not create a rendering canvas for page ' + pageNum + '.');
        await page.render({ canvasContext: context, viewport }).promise;

        const blob = await new Promise<Blob>((resolve, reject) => {
          canvas!.toBlob((result) => {
            if (result) resolve(result);
            else reject(new Error('The browser failed to encode page ' + pageNum + ' as ' + mimeType + '.'));
          }, mimeType, quality);
        });
        const dataUrl = skipDataUrl ? '' : canvas.toDataURL(mimeType, quality);
        if (blob.size === 0) throw new Error('Image export for page ' + pageNum + ' produced an empty file.');
        totalEncodedBytes += blob.size;
        if (totalEncodedBytes > MAX_OUTPUT_BYTES) {
          throw new Error('PDF to JPG exceeded the 150 MB combined output budget. Reduce pages, resolution, or select JPEG instead of PNG.');
        }
        images.push({ pageNumber: pageNum, blob, dataUrl });
      } finally {
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
        }
        if (typeof page.cleanup === 'function') page.cleanup();
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    if (images.length !== pagesToProcess.length) {
      throw new Error('PDF to JPG verification failed: generated ' + images.length + ' of ' + pagesToProcess.length + ' requested page images.');
    }
    return images;
  } finally {
    try { if (pdfDoc && typeof pdfDoc.destroy === 'function') await pdfDoc.destroy(); } catch { /* best effort */ }
    try { if (loadingTask && typeof loadingTask.destroy === 'function') await loadingTask.destroy(); } catch { /* best effort */ }
  }
}

// ----------------------------------------------------------------------
// 11. COMPRESS PDF
// ----------------------------------------------------------------------
export async function compressPdf(
  buffer: ArrayBuffer,
  level: 'low' | 'balanced' | 'strong' = 'balanced'
): Promise<{ bytes: Uint8Array; originalSize: number; newSize: number; reductionPercent: number }> {
  const originalSize = buffer.byteLength;
  const srcDoc = await PDFDocument.load(toSafeBuffer(buffer));

  // Preserve document metadata. Compression must never silently erase title,
  // author, subject, or keywords as a side effect of serialization.
  const compressedBytes = await srcDoc.save({
    useObjectStreams: level !== 'low',
    addDefaultPage: false,
  });

  const newSize = compressedBytes.byteLength;
  // Positive means bytes were saved; negative means serialization grew the file.
  const reductionPercent = originalSize > 0
    ? Math.round(((originalSize - newSize) / originalSize) * 100)
    : 0;

  return {
    bytes: compressedBytes,
    originalSize,
    newSize,
    reductionPercent,
  };
}

// ----------------------------------------------------------------------
// 12. SIGN PDF
// ----------------------------------------------------------------------
export async function applySignatureToPdf(
  buffer: ArrayBuffer,
  signatureDataUrl: string,
  pageNumber: number,
  x: number,
  y: number,
  width: number,
  height: number
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(toSafeBuffer(buffer));
  const pages = srcDoc.getPages();
  if (!Number.isInteger(pageNumber) || pageNumber < 1 || pageNumber > pages.length) {
    throw new Error('Signature page must be a whole page number between 1 and ' + pages.length + '.');
  }
  const targetPage = pages[pageNumber - 1];
  const pageSize = targetPage.getSize();
  if (
    !Number.isFinite(x) || !Number.isFinite(y) ||
    !Number.isFinite(width) || !Number.isFinite(height) ||
    x < 0 || y < 0 || width <= 0 || height <= 0 ||
    x + width > pageSize.width || y + height > pageSize.height
  ) {
    throw new Error('Signature position and size must remain entirely inside the selected PDF page.');
  }

  // Preserve the declared PNG/JPEG type. The old implementation accepted JPEG
  // uploads in the UI but always called embedPng(), causing valid JPEG uploads
  // to fail during serialization.
  const match = /^data:(image\\/(?:png|jpeg));base64,([a-z0-9+/=]+)$/i.exec(signatureDataUrl || '');
  if (!match) {
    throw new Error('Signature image must be a valid base64 PNG or JPEG data URL.');
  }
  let binaryString: string;
  try {
    binaryString = atob(match[2]);
  } catch {
    throw new Error('Signature image data is not valid base64.');
  }
  if (binaryString.length === 0 || binaryString.length > 10 * 1024 * 1024) {
    throw new Error('Signature image is empty or exceeds the 10 MB limit.');
  }
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }

  const signatureImage = match[1].toLowerCase() === 'image/jpeg'
    ? await srcDoc.embedJpg(bytes)
    : await srcDoc.embedPng(bytes);
  targetPage.drawImage(signatureImage, {
    x,
    y,
    width,
    height,
  });

  const output = await srcDoc.save();
  const verified = await PDFDocument.load(output.slice());
  if (verified.getPageCount() !== pages.length) {
    throw new Error('Signature export verification failed: output page count changed.');
  }
  return output;
}

// ----------------------------------------------------------------------
// 13. REDACT PDF
// ----------------------------------------------------------------------
export interface RedactionArea {
  page: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface RedactPdfOptions {
  mode?: 'true-redaction' | 'sanitize' | 'overlay';
  scale?: number;
  imageFormat?: 'png' | 'jpeg';
  preserveUnaffectedPages?: boolean;
  onProgress?: (current: number, total: number, message: string) => void;
  signal?: AbortSignal;
  sanitizeMetadata?: boolean;
}

function sanitizePageStreamContent(
  streamText: string,
  pageRedactions: RedactionArea[]
): string {
  if (!pageRedactions || pageRedactions.length === 0) return streamText;

  return streamText.replace(/BT([\s\S]*?)ET/g, (_fullBt, btBody) => {
    let currX = 0;
    let currY = 0;

    return (
      'BT' +
      btBody.replace(
        /((?:[-\d.]+\s+){6}Tm)|((?:[-\d.]+\s+){2}Td)|((?:[-\d.]+\s+){2}TD)|(<[0-9A-Fa-f]*>\s*Tj)|(\([^\)]*\)\s*Tj)|(\[[^\]]*\]\s*TJ)|(\([^\)]*\)\s*\')|(\([^\)]*\)\s*\")/g,
        (match: string, tmOp: string, tdOp: string, tdCapsOp: string, hexTj: string, strTj: string, arrTj: string, quoteOp: string, dquoteOp: string) => {
          if (tmOp) {
            const parts = tmOp.trim().split(/\s+/);
            currX = parseFloat(parts[4]);
            currY = parseFloat(parts[5]);
            return match;
          }
          if (tdOp || tdCapsOp) {
            const parts = (tdOp || tdCapsOp).trim().split(/\s+/);
            currX += parseFloat(parts[0]);
            currY += parseFloat(parts[1]);
            return match;
          }

          let inRedaction = false;
          const margin = 15;
          for (const r of pageRedactions) {
            if (
              currX >= r.x - margin &&
              currX <= r.x + r.width + margin &&
              currY >= r.y - margin &&
              currY <= r.y + r.height + margin
            ) {
              inRedaction = true;
              break;
            }
          }

          if (inRedaction) {
            if (hexTj) return '<> Tj';
            if (strTj) return '() Tj';
            if (arrTj) return '[] TJ';
            if (quoteOp) return "() '";
            if (dquoteOp) return '() "';
          }
          return match;
        }
      ) +
      'ET'
    );
  });
}

export async function redactPdfAreas(
  buffer: ArrayBuffer,
  redactions: RedactionArea[],
  options?: RedactPdfOptions
): Promise<Uint8Array> {
  const mode = options?.mode ?? 'true-redaction';
  if (mode === 'true-redaction') {
    return await trueRedactPdfPages(buffer, redactions, options);
  }
  const sanitizeMeta = options?.sanitizeMetadata ?? (mode === 'sanitize');
  const srcDoc = await PDFDocument.load(toSafeBuffer(buffer));
  const pages = srcDoc.getPages();

  // 1. If genuine sanitization mode (mode === 'sanitize'), sanitize text operators, Form XObjects, and annotations
  if (mode === 'sanitize') {
    for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
      const pageNum = pageIdx + 1;
      const pageRedactions = redactions.filter((r) => r.page === pageNum);
      if (pageRedactions.length === 0) continue;

      const page = pages[pageIdx];

      // A. Sanitize Page Content Streams
      const contentsRef = page.node.Contents();
      if (contentsRef) {
        const contents = srcDoc.context.lookup(contentsRef) as any;
        if (contents) {
          if (contents instanceof PDFArray || (typeof contents.size === 'function' && typeof contents.get === 'function')) {
            const newStreamRefs: any[] = [];
            for (let i = 0; i < contents.size(); i++) {
              const streamRef = contents.get(i);
              const s = srcDoc.context.lookup(streamRef) as any;
              if (!s || typeof s.getContents !== 'function') {
                newStreamRefs.push(streamRef);
                continue;
              }
              const raw = s.getContents();
              let text = '';
              try {
                text = pako.inflate(raw, { to: 'string' });
              } catch {
                text = Buffer.from(raw).toString('latin1');
              }
              const sanitized = sanitizePageStreamContent(text, pageRedactions);
              const newStream = srcDoc.context.flateStream(sanitized);
              newStreamRefs.push(srcDoc.context.register(newStream));
            }
            page.node.set(PDFName.of('Contents'), srcDoc.context.obj(newStreamRefs));
          } else if (typeof contents.getContents === 'function') {
            const raw = contents.getContents();
            let text = '';
            try {
              text = pako.inflate(raw, { to: 'string' });
            } catch {
              text = Buffer.from(raw).toString('latin1');
            }
            const sanitized = sanitizePageStreamContent(text, pageRedactions);
            const newStream = srcDoc.context.flateStream(sanitized);
            page.node.set(PDFName.of('Contents'), srcDoc.context.register(newStream));
          }
        }
      }

      // B. Sanitize Form XObjects in /Resources -> /XObject
      const resRef = page.node.get(PDFName.of('Resources'));
      if (resRef) {
        const resDict = srcDoc.context.lookup(resRef) as any;
        if (resDict && typeof resDict.get === 'function') {
          const xobjRef = resDict.get(PDFName.of('XObject'));
          if (xobjRef) {
            const xobjDict = srcDoc.context.lookup(xobjRef) as any;
            if (xobjDict && typeof xobjDict.entries === 'function') {
              const entries = xobjDict.entries();
              for (const [key, valRef] of entries) {
                const xobj = srcDoc.context.lookup(valRef) as any;
                if (xobj && typeof xobj.get === 'function') {
                  const subtype = xobj.get(PDFName.of('Subtype'));
                  if (subtype && subtype.toString() === '/Form' && typeof xobj.getContents === 'function') {
                    const raw = xobj.getContents();
                    let text = '';
                    try {
                      text = pako.inflate(raw, { to: 'string' });
                    } catch {
                      text = Buffer.from(raw).toString('latin1');
                    }
                    const sanitized = sanitizePageStreamContent(text, pageRedactions);
                    const newStream = srcDoc.context.flateStream(sanitized);
                    xobjDict.set(key, srcDoc.context.register(newStream));
                  }
                }
              }
            }
          }
        }
      }

      // C. Remove Overlapping Interactive Annotations (/Annots)
      const annotsRef = page.node.get(PDFName.of('Annots'));
      if (annotsRef) {
        const annots = srcDoc.context.lookup(annotsRef) as any;
        if (annots && typeof annots.size === 'function' && typeof annots.remove === 'function') {
          for (let aIdx = annots.size() - 1; aIdx >= 0; aIdx--) {
            const annot = srcDoc.context.lookup(annots.get(aIdx)) as any;
            if (annot && typeof annot.get === 'function') {
              const rectRef = annot.get(PDFName.of('Rect'));
              const rect = srcDoc.context.lookup(rectRef) as any;
              if (rect && typeof rect.size === 'function' && rect.size() >= 4) {
                const ax1 = rect.get(0).asNumber ? rect.get(0).asNumber() : 0;
                const ay1 = rect.get(1).asNumber ? rect.get(1).asNumber() : 0;
                const ax2 = rect.get(2).asNumber ? rect.get(2).asNumber() : 0;
                const ay2 = rect.get(3).asNumber ? rect.get(3).asNumber() : 0;
                const overlaps = pageRedactions.some(
                  (r) => !(ax2 < r.x || ax1 > r.x + r.width || ay2 < r.y || ay1 > r.y + r.height)
                );
                if (overlaps) {
                  annots.remove(aIdx);
                }
              }
            }
          }
        }
      }
    }

    // D. Sanitize Document Metadata Dictionaries & Catalog XMP Stream
    if (sanitizeMeta) {
      srcDoc.setTitle('');
      srcDoc.setAuthor('');
      srcDoc.setSubject('');
      srcDoc.setKeywords([]);
      if (srcDoc.catalog.has(PDFName.of('Metadata'))) {
        const metaRef = srcDoc.catalog.get(PDFName.of('Metadata'));
        if (metaRef) {
          try {
            srcDoc.context.delete(metaRef as any);
          } catch {
            // context delete fallback
          }
        }
        srcDoc.catalog.delete(PDFName.of('Metadata'));
      }
    }
  }

  // 2. Apply solid opaque blackout rectangles over visual coordinates
  for (const r of redactions) {
    if (r.page >= 1 && r.page <= pages.length) {
      const page = pages[r.page - 1];
      page.drawRectangle({
        x: r.x,
        y: r.y,
        width: r.width,
        height: r.height,
        color: rgb(0, 0, 0),
      });
    }
  }

  return await srcDoc.save();
}

// ----------------------------------------------------------------------
// 14. ZIP ARCHIVE BUNDLER
// ----------------------------------------------------------------------
export async function createZipFromFiles(
  items: Array<{ filename: string; bytes: Uint8Array | Blob }>
): Promise<Blob> {
  const zip = new JSZip();
  items.forEach((item) => {
    zip.file(item.filename, item.bytes);
  });
  return await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

// ----------------------------------------------------------------------
// 15. PROTECT / ENCRYPT PDF (AES-256)
// ----------------------------------------------------------------------
export async function encryptPdfFile(
  buffer: ArrayBuffer,
  userPassword: string,
  options?: {
    ownerPassword?: string;
    allowPrinting?: boolean;
    allowCopying?: boolean;
    allowModifying?: boolean;
  }
): Promise<Uint8Array> {
  const bytes = new Uint8Array(toSafeBuffer(buffer));
  const encOptions: EncryptPDFOptions = {
    ownerPassword: options?.ownerPassword || `${userPassword}_docunexa_sec`,
    algorithm: 'AES-256',
    allowPrinting: options?.allowPrinting ?? true,
    allowCopying: options?.allowCopying ?? false,
    allowModifying: options?.allowModifying ?? false,
    allowAnnotating: true,
  };
  return await encryptPDF(bytes, userPassword, encOptions);
}

// ----------------------------------------------------------------------
// 16. UNLOCK / DECRYPT PDF
// ----------------------------------------------------------------------
export async function decryptPdfFile(
  buffer: ArrayBuffer,
  password: string
): Promise<Uint8Array> {
  const bytes = new Uint8Array(toSafeBuffer(buffer));
  return await decryptPDF(bytes, password);
}

// ----------------------------------------------------------------------
// 17. CHECK IF PDF IS ENCRYPTED
// ----------------------------------------------------------------------
export async function checkPdfIsEncrypted(buffer: ArrayBuffer): Promise<{
  encrypted: boolean;
  algorithm?: 'AES-256' | 'RC4';
}> {
  const bytes = new Uint8Array(toSafeBuffer(buffer));
  return await isEncrypted(bytes);
}

// ----------------------------------------------------------------------
// 18. CROP PDF
// ----------------------------------------------------------------------
export interface CropBoxDimensions {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CropOptions {
  cropBox?: CropBoxDimensions;
  marginPercent?: number; // e.g. 5 for 5% margin trim
  trimTopPercent?: number; // e.g. 12 for header trim
  trimBottomPercent?: number; // e.g. 10 for footer trim
}

export async function cropPdf(
  buffer: ArrayBuffer,
  cropInput: CropBoxDimensions | CropOptions,
  targetPages?: number[]
): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(toSafeBuffer(buffer));
  const pages = srcDoc.getPages();

  if (pages.length === 0) {
    throw new Error('PDF document has 0 pages to crop.');
  }
  const validatedTargetPages = targetPages === undefined
    ? undefined
    : resolvePdfPageSelection(targetPages, pages.length, 'Crop PDF');
  const targetSet = validatedTargetPages ? new Set(validatedTargetPages) : null;

  if ('marginPercent' in cropInput && cropInput.marginPercent !== undefined &&
      (!Number.isFinite(cropInput.marginPercent) || cropInput.marginPercent < 0 || cropInput.marginPercent > 45)) {
    throw new Error('Crop margin must be between 0% and 45%.');
  }
  if ('trimTopPercent' in cropInput && cropInput.trimTopPercent !== undefined &&
      (!Number.isFinite(cropInput.trimTopPercent) || cropInput.trimTopPercent < 0 || cropInput.trimTopPercent > 90)) {
    throw new Error('Top crop must be between 0% and 90%.');
  }
  if ('trimBottomPercent' in cropInput && cropInput.trimBottomPercent !== undefined &&
      (!Number.isFinite(cropInput.trimBottomPercent) || cropInput.trimBottomPercent < 0 || cropInput.trimBottomPercent > 90)) {
    throw new Error('Bottom crop must be between 0% and 90%.');
  }

  pages.forEach((page, idx) => {
    const pageNum = idx + 1;
    if (!targetSet || targetSet.has(pageNum)) {
      const { width: pWidth, height: pHeight } = page.getSize();
      let x = 0;
      let y = 0;
      let w = pWidth;
      let h = pHeight;

      if ('marginPercent' in cropInput && cropInput.marginPercent !== undefined) {
        const mx = pWidth * (cropInput.marginPercent / 100);
        const my = pHeight * (cropInput.marginPercent / 100);
        x = mx;
        y = my;
        w = Math.max(10, pWidth - 2 * mx);
        h = Math.max(10, pHeight - 2 * my);
      } else if ('trimTopPercent' in cropInput && cropInput.trimTopPercent !== undefined) {
        const trimTop = pHeight * (cropInput.trimTopPercent / 100);
        x = 0;
        y = 0;
        w = pWidth;
        h = Math.max(10, pHeight - trimTop);
      } else if ('trimBottomPercent' in cropInput && cropInput.trimBottomPercent !== undefined) {
        const trimBottom = pHeight * (cropInput.trimBottomPercent / 100);
        x = 0;
        y = trimBottom;
        w = pWidth;
        h = Math.max(10, pHeight - trimBottom);
      } else {
        const box =
          'cropBox' in cropInput && cropInput.cropBox
            ? cropInput.cropBox
            : (cropInput as CropBoxDimensions);
        if (
          !Number.isFinite(box.x) || !Number.isFinite(box.y) ||
          !Number.isFinite(box.width) || !Number.isFinite(box.height) ||
          box.x < 0 || box.y < 0 || box.width < 10 || box.height < 10 ||
          box.x + box.width > pWidth || box.y + box.height > pHeight
        ) {
          throw new Error('Custom crop box for page ' + pageNum + ' must be at least 10×10 points and remain entirely inside the page.');
        }
        x = box.x;
        y = box.y;
        w = box.width;
        h = box.height;
      }

      if (
        !Number.isFinite(x) || !Number.isFinite(y) ||
        !Number.isFinite(w) || !Number.isFinite(h) ||
        x < 0 || y < 0 || w < 10 || h < 10 ||
        x + w > pWidth || y + h > pHeight
      ) {
        throw new Error('Crop bounds for page ' + pageNum + ' are invalid or outside the page. No page was silently clamped.');
      }

      page.setCropBox(x, y, w, h);
      page.setMediaBox(x, y, w, h);
    }
  });

  const croppedBytes = await srcDoc.save();

  // Acceptance Verification: Ensure cropped document opens cleanly in both parsers
  const verifyDoc = await PDFDocument.load(croppedBytes);
  if (verifyDoc.getPageCount() === 0) {
    throw new Error('Cropped PDF document verification failed: 0 pages generated.');
  }

  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument(getPdfJsDocumentParams(croppedBytes.slice(0)));
  let pdfjsDoc: any = null;
  try {
    pdfjsDoc = await loadingTask.promise;
    if (pdfjsDoc.numPages !== pages.length) {
      throw new Error('Cropped PDF document verification failed: page count changed from ' + pages.length + ' to ' + pdfjsDoc.numPages + '.');
    }
  } finally {
    try { if (pdfjsDoc && typeof pdfjsDoc.destroy === 'function') await pdfjsDoc.destroy(); } catch { /* best effort */ }
    try { if (typeof loadingTask.destroy === 'function') await loadingTask.destroy(); } catch { /* best effort */ }
  }

  return croppedBytes;
}

// ----------------------------------------------------------------------
// 19. COMPARE PDFS
// ----------------------------------------------------------------------
export interface PdfTextTokenDelta {
  addedText: string;
  removedText: string;
  orderChanged: boolean;
}

/**
 * Produces an ordered, word-token addition/removal summary without claiming
 * pixel-level or semantic comparison. Tokens retain their punctuation/case.
 */
export function diffPdfTextTokens(textA: string, textB: string): PdfTextTokenDelta {
  const tokensA = textA.split(/\s+/).filter(Boolean);
  const tokensB = textB.split(/\s+/).filter(Boolean);
  const remainingA = new Map<string, number>();
  const remainingB = new Map<string, number>();

  for (const token of tokensA) remainingA.set(token, (remainingA.get(token) || 0) + 1);
  for (const token of tokensB) remainingB.set(token, (remainingB.get(token) || 0) + 1);

  const added: string[] = [];
  for (const token of tokensB) {
    const count = remainingA.get(token) || 0;
    if (count > 0) remainingA.set(token, count - 1);
    else added.push(token);
  }

  const removed: string[] = [];
  for (const token of tokensA) {
    const count = remainingB.get(token) || 0;
    if (count > 0) remainingB.set(token, count - 1);
    else removed.push(token);
  }

  return {
    addedText: added.join(' '),
    removedText: removed.join(' '),
    orderChanged: textA !== textB && added.length === 0 && removed.length === 0,
  };
}

export interface PageDiffItem {
  pageNumber: number;
  status: 'identical' | 'modified' | 'added' | 'removed';
  charCountA: number;
  charCountB: number;
  snippetA?: string;
  snippetB?: string;
  addedText?: string;
  removedText?: string;
  layoutChanged?: boolean;
  textOrderChanged?: boolean;
}

export interface PdfComparisonResult {
  docA: { name: string; pageCount: number; charCount: number };
  docB: { name: string; pageCount: number; charCount: number };
  pageCountDiff: number;
  totalChangesCount: number;
  pageDiffs: PageDiffItem[];
}

export async function comparePdfs(
  bufferA: ArrayBuffer,
  nameA: string,
  bufferB: ArrayBuffer,
  nameB: string
): Promise<PdfComparisonResult> {
  if (typeof window === 'undefined') {
    const docA = await PDFDocument.load(toSafeBuffer(bufferA), { ignoreEncryption: true });
    const docB = await PDFDocument.load(toSafeBuffer(bufferB), { ignoreEncryption: true });
    const countA = docA.getPageCount();
    const countB = docB.getPageCount();
    const maxPages = Math.max(countA, countB);
    let changesCount = 0;
    const pageDiffs: PageDiffItem[] = [];

    for (let p = 1; p <= maxPages; p += 1) {
      let status: 'identical' | 'modified' | 'added' | 'removed' = 'identical';
      let layoutChanged = false;
      if (p > countA) {
        status = 'added';
        changesCount += 1;
      } else if (p > countB) {
        status = 'removed';
        changesCount += 1;
      } else {
        const sizeA = docA.getPage(p - 1).getSize();
        const sizeB = docB.getPage(p - 1).getSize();
        layoutChanged =
          Math.abs(sizeA.width - sizeB.width) > 0.5 ||
          Math.abs(sizeA.height - sizeB.height) > 0.5;
        if (layoutChanged) {
          status = 'modified';
          changesCount += 1;
        }
      }
      pageDiffs.push({
        pageNumber: p,
        status,
        charCountA: 0,
        charCountB: 0,
        snippetA: `Page ${p} (${p <= countA ? 'Present' : 'N/A'}; text not extracted in non-browser runtime)`,
        snippetB: `Page ${p} (${p <= countB ? 'Present' : 'N/A'}; text not extracted in non-browser runtime)`,
        layoutChanged,
      });
    }

    return {
      docA: { name: nameA, pageCount: countA, charCount: 0 },
      docB: { name: nameB, pageCount: countB, charCount: 0 },
      pageCountDiff: countB - countA,
      totalChangesCount: changesCount,
      pageDiffs,
    };
  }

  const pdfjs = await getPdfJs();
  const taskA = pdfjs.getDocument(getPdfJsDocumentParams(toSafeBuffer(bufferA)));
  let docA: any = null;
  let taskB: any = null;
  let docB: any = null;

  try {
    docA = await taskA.promise;
    taskB = pdfjs.getDocument(getPdfJsDocumentParams(toSafeBuffer(bufferB)));
    docB = await taskB.promise;

    const maxPages = Math.max(docA.numPages, docB.numPages);
    let totalCharsA = 0;
    let totalCharsB = 0;
    let changesCount = 0;
    const pageDiffs: PageDiffItem[] = [];

    for (let p = 1; p <= maxPages; p += 1) {
      let textA = '';
      let textB = '';
      let layoutChanged = false;

      if (p <= docA.numPages) {
        const pageA = await docA.getPage(p);
        try {
          const [textContentA, viewportA] = await Promise.all([
            pageA.getTextContent(),
            Promise.resolve(pageA.getViewport({ scale: 1 })),
          ]);
          textA = (textContentA.items || []).map((it: any) => it.str || '').join(' ').trim();
          totalCharsA += textA.length;
          if (p <= docB.numPages) {
            const pageB = await docB.getPage(p);
            try {
              const viewportB = pageB.getViewport({ scale: 1 });
              layoutChanged =
                Math.abs(viewportA.width - viewportB.width) > 0.5 ||
                Math.abs(viewportA.height - viewportB.height) > 0.5 ||
                Number(viewportA.rotation || 0) !== Number(viewportB.rotation || 0);
            } finally {
              if (typeof pageB.cleanup === 'function') pageB.cleanup();
            }
          }
        } finally {
          if (typeof pageA.cleanup === 'function') pageA.cleanup();
        }
      }

      if (p <= docB.numPages) {
        const pageB = await docB.getPage(p);
        try {
          const textContentB = await pageB.getTextContent();
          textB = (textContentB.items || []).map((it: any) => it.str || '').join(' ').trim();
          totalCharsB += textB.length;
        } finally {
          if (typeof pageB.cleanup === 'function') pageB.cleanup();
        }
      }

      const tokenDelta = diffPdfTextTokens(textA, textB);
      let status: 'identical' | 'modified' | 'added' | 'removed' = 'identical';
      if (p > docA.numPages) {
        status = 'added';
        changesCount += 1;
      } else if (p > docB.numPages) {
        status = 'removed';
        changesCount += 1;
      } else if (textA !== textB || layoutChanged) {
        status = 'modified';
        changesCount += 1;
      }

      pageDiffs.push({
        pageNumber: p,
        status,
        charCountA: textA.length,
        charCountB: textB.length,
        snippetA: textA.slice(0, 160) + (textA.length > 160 ? '...' : ''),
        snippetB: textB.slice(0, 160) + (textB.length > 160 ? '...' : ''),
        addedText: tokenDelta.addedText,
        removedText: tokenDelta.removedText,
        layoutChanged,
        textOrderChanged: tokenDelta.orderChanged,
      });
    }

    return {
      docA: { name: nameA, pageCount: docA.numPages, charCount: totalCharsA },
      docB: { name: nameB, pageCount: docB.numPages, charCount: totalCharsB },
      pageCountDiff: docB.numPages - docA.numPages,
      totalChangesCount: changesCount,
      pageDiffs,
    };
  } finally {
    try { if (docA && typeof docA.destroy === 'function') await docA.destroy(); } catch { /* best effort */ }
    try { if (docB && typeof docB.destroy === 'function') await docB.destroy(); } catch { /* best effort */ }
    try { if (taskA && typeof taskA.destroy === 'function') await taskA.destroy(); } catch { /* best effort */ }
    try { if (taskB && typeof taskB.destroy === 'function') await taskB.destroy(); } catch { /* best effort */ }
  }
}
