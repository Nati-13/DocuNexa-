import { PDFDocument } from 'pdf-lib';
import { mergePdfs, imagesToPdf } from '../pdfEngine';

export interface ScanToPdfInput {
  buffer: ArrayBuffer;
  name: string;
  type?: string;
}

/**
 * Compiles an ordered selection of PDF documents and scan images into one PDF.
 * Each image becomes one page; PDF page sequences are kept in-place.
 */
export async function compileScanFilesToPdf(inputs: ScanToPdfInput[]): Promise<Uint8Array> {
  if (!Array.isArray(inputs) || inputs.length === 0) {
    throw new Error('Choose at least one PDF or image to compile.');
  }
  if (inputs.length > 100) {
    throw new Error('Scan to PDF supports up to 100 selected files per run.');
  }

  const orderedPdfBuffers: ArrayBuffer[] = [];
  let totalBytes = 0;
  let expectedPageCount = 0;
  const MAX_OUTPUT_PAGES = 500;

  for (let index = 0; index < inputs.length; index += 1) {
    const input = inputs[index];
    const name = input?.name || 'File ' + (index + 1);
    if (!(input?.buffer instanceof ArrayBuffer) || input.buffer.byteLength === 0) {
      throw new Error(name + ': file is empty or could not be read.');
    }
    totalBytes += input.buffer.byteLength;
    if (totalBytes > 100 * 1024 * 1024) {
      throw new Error('Combined PDF and scan image input exceeds the 100 MB limit.');
    }

    const bytes = new Uint8Array(input.buffer);
    const hasPdfSignature = bytes.length >= 5 && bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
    const isPdf = hasPdfSignature || /\.pdf$/i.test(name) || String(input.type || '').toLowerCase() === 'application/pdf';
    if (isPdf) {
      let pdf: PDFDocument;
      try {
        pdf = await PDFDocument.load(input.buffer.slice(0));
      } catch (cause: any) {
        throw new Error(name + ': PDF could not be opened. ' + (cause?.message || String(cause)));
      }
      if (pdf.getPageCount() < 1) {
        throw new Error(name + ': PDF contains no pages.');
      }
      expectedPageCount += pdf.getPageCount();
      if (expectedPageCount > MAX_OUTPUT_PAGES) {
        throw new Error('Scan to PDF supports up to ' + MAX_OUTPUT_PAGES + ' output pages. Reduce or split the selected PDFs.');
      }
      orderedPdfBuffers.push(input.buffer.slice(0));
      continue;
    }

    const normalizedName = name.toLowerCase();
    const isImageMime = typeof input.type === 'string' && input.type.toLowerCase().startsWith('image/');
    const isImageExtension = /\.(?:jpe?g|png|webp|bmp|gif|tiff?)$/i.test(normalizedName);
    if (!isImageMime && !isImageExtension) {
      throw new Error(name + ': unsupported file type. Select a PDF or an image file.');
    }

    const imagePdf = await imagesToPdf([
      { buffer: input.buffer, name, type: input.type || '' },
    ]);
    expectedPageCount += 1;
    if (expectedPageCount > MAX_OUTPUT_PAGES) {
      throw new Error('Scan to PDF supports up to ' + MAX_OUTPUT_PAGES + ' output pages. Reduce the selected images and PDFs.');
    }
    orderedPdfBuffers.push(imagePdf.buffer.slice(imagePdf.byteOffset, imagePdf.byteOffset + imagePdf.byteLength) as ArrayBuffer);
  }

  if (orderedPdfBuffers.length !== inputs.length) {
    throw new Error('Scan to PDF verification failed: not every selected file was converted.');
  }

  const result = await mergePdfs(orderedPdfBuffers);
  if (result.byteLength > 150 * 1024 * 1024) {
    throw new Error('Generated Scan to PDF output exceeds the 150 MB safety limit.');
  }
  const verified = await PDFDocument.load(result.slice());
  if (verified.getPageCount() !== expectedPageCount) {
    throw new Error(
      'Scan to PDF verification failed: expected ' + expectedPageCount +
      ' output page(s), but the merged document contains ' + verified.getPageCount() + '.'
    );
  }
  return result;
}
