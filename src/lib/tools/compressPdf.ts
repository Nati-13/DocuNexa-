import { PDFDocument } from 'pdf-lib';
import { getPdfJs, getPdfJsDocumentParams } from '../pdfReader';
import { normalizePdfInput } from '../pdfInputNormalizer';

export interface CompressResult {
  filename: string;
  bytes: Uint8Array;
  originalBytes: Uint8Array;
  originalSize: number;
  newSize: number;
  deltaPercent: number; // positive = saved %, negative = grew %
  isLarger: boolean;
  summaryText: string;
  dualParserVerified?: boolean;
}

/**
 * Optimizes PDF streams and object dictionaries without fabricating compression statistics.
 * Accurately reports byte difference, warns if the re-serialized file is larger,
 * and performs dual-parser verification (pdf-lib + PDF.js) before reporting success.
 */
export async function performPdfCompression(
  pdfBuffer: ArrayBuffer,
  baseName: string,
  level: 'balanced' | 'strong' | 'low' = 'balanced',
  onProgress?: (percent: number, status: string) => void
): Promise<CompressResult> {
  onProgress?.(10, 'Normalizing and loading original PDF bytes...');

  const norm = await normalizePdfInput(pdfBuffer, { toolName: 'Compress PDF' });
  const originalBytes = norm.uint8Array;
  const originalSize = norm.size;

  // Use pdf-lib with stream reconstruction
  const doc = await PDFDocument.load(norm.arrayBuffer, { ignoreEncryption: true });

  onProgress?.(45, 'Compacting object streams and dictionary references...');

  // Stream compaction options
  const newBytes = await doc.save({
    useObjectStreams: level !== 'low',
  });
  const newSize = newBytes.byteLength;

  const byteDelta = originalSize - newSize;
  const isLarger = newSize > originalSize;
  const deltaPercent = Math.round(Math.abs((byteDelta / Math.max(1, originalSize)) * 100));

  let summaryText = '';
  if (isLarger) {
    summaryText = `Output is larger by ${Math.abs(byteDelta)} bytes (${deltaPercent}%); no size reduction was achieved.`;
  } else if (byteDelta === 0) {
    summaryText = 'Output size was unchanged.';
  } else if (deltaPercent === 0) {
    summaryText = `Output is ${byteDelta} bytes smaller (less than 1% reduction).`;
  } else {
    summaryText = `Saved ${deltaPercent}% (${Math.round(byteDelta / 1024)} KB reduction).`;
  }

  // STRICT DUAL-PARSER VERIFICATION:
  // Reopen with both pdf-lib and PDF.js before confirming success
  onProgress?.(80, 'Verifying compressed PDF structure with dual parsers...');
  let loadingTask: any = null;
  let pdfjsDoc: any = null;
  try {
    // 1. pdf-lib verification
    const verifyDoc = await PDFDocument.load(newBytes, { ignoreEncryption: true });
    if (verifyDoc.getPageCount() === 0) {
      throw new Error('Compressed PDF contains 0 pages in pdf-lib.');
    }

    // 2. PDF.js verification
    const pdfjs = await getPdfJs();
    loadingTask = pdfjs.getDocument(getPdfJsDocumentParams(newBytes.slice(0)));
    pdfjsDoc = await loadingTask.promise;
    if (pdfjsDoc.numPages === 0) {
      throw new Error('Compressed PDF failed verification in PDF.js.');
    }
  } catch (err: any) {
    throw new Error(`Compression verification failed: Output file could not be parsed: ${err.message || err}`);
  } finally {
    try {
      if (pdfjsDoc) await pdfjsDoc.destroy();
      else if (loadingTask) await loadingTask.destroy();
    } catch {
      // Parser cleanup is best-effort; it must not turn a verified output into a failure.
    }
  }

  onProgress?.(100, 'Compression complete and verified!');

  return {
    filename: `${baseName} - (Compressed).pdf`,
    bytes: newBytes,
    originalBytes,
    originalSize,
    newSize,
    deltaPercent: isLarger ? -deltaPercent : deltaPercent,
    isLarger,
    summaryText,
    dualParserVerified: true,
  };
}
