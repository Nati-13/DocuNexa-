import { PDFDocument } from 'pdf-lib';
import { getPdfJs, getPdfJsDocumentParams } from '../pdfReader';

export type RepairStatus = 'Healthy' | 'Parsed, Not Verified' | 'Repaired' | 'Partially Recovered' | 'Unrecoverable';

export interface RepairPdfResult {
  status: RepairStatus;
  filename: string;
  bytes: Uint8Array | null;
  recoveredPages: number;
  failedPages: number;
  diagnostics: string[];
  dualParserVerified?: boolean;
}

export interface SecondaryPdfVerification {
  verified: boolean;
  pageCount: number | null;
  detail: string;
}

/**
 * Independently opens the serialized output with PDF.js and reads every page's
 * operator list. A successful first-parser load is never reported as a
 * dual-parser verification unless this second pass completes and page counts match.
 */
export async function verifyPdfWithSecondaryParser(
  bytes: Uint8Array,
  expectedPageCount: number,
  loadPdfJs: typeof getPdfJs = getPdfJs
): Promise<SecondaryPdfVerification> {
  let loadingTask: any = null;
  let documentProxy: any = null;
  try {
    const pdfjs = await loadPdfJs();
    loadingTask = pdfjs.getDocument(getPdfJsDocumentParams(bytes.slice()));
    documentProxy = await loadingTask.promise;
    const actualPageCount = Number(documentProxy.numPages);
    if (!Number.isInteger(actualPageCount) || actualPageCount !== expectedPageCount) {
      return {
        verified: false,
        pageCount: Number.isInteger(actualPageCount) ? actualPageCount : null,
        detail: `PDF.js page-count mismatch: expected ${expectedPageCount}, received ${String(documentProxy.numPages)}.`,
      };
    }

    for (let pageNumber = 1; pageNumber <= actualPageCount; pageNumber += 1) {
      const page = await documentProxy.getPage(pageNumber);
      await page.getOperatorList();
      if (typeof page.cleanup === 'function') page.cleanup();
    }

    return {
      verified: true,
      pageCount: actualPageCount,
      detail: `PDF.js independently opened all ${actualPageCount} page(s) and read their page content operators.`,
    };
  } catch (error: any) {
    return {
      verified: false,
      pageCount: Number.isInteger(documentProxy?.numPages) ? documentProxy.numPages : null,
      detail: `PDF.js secondary verification failed: ${error?.message || String(error)}`,
    };
  } finally {
    try { if (documentProxy && typeof documentProxy.destroy === 'function') await documentProxy.destroy(); } catch { /* best-effort cleanup */ }
    try { if (loadingTask && typeof loadingTask.destroy === 'function') await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
  }
}

/**
 * Tests whether PDF-lib can reopen and normalize a document, including PDFs with a
 * leading preamble or a missing final EOF marker. It does not reconstruct damaged
 * cross-reference tables, recreate lost page dictionaries, or recover missing streams.
 * Every candidate output is checked again with PDF-lib and PDF.js before it is labelled
 * dual-parser verified; an unverified parsed copy is clearly reported as such.
 */
export async function repairPdf(
  pdfBuffer: ArrayBuffer,
  baseName: string,
  onProgress?: (percent: number, status: string) => void,
  verifySecondaryParser: typeof verifyPdfWithSecondaryParser = verifyPdfWithSecondaryParser
): Promise<RepairPdfResult> {
  onProgress?.(10, 'Analyzing PDF binary header and byte structure...');

  const diagnostics: string[] = [];

  if (!pdfBuffer || pdfBuffer.byteLength === 0) {
    diagnostics.push('Critical: Provided document binary is empty (0 bytes).');
    return {
      status: 'Unrecoverable',
      filename: '',
      bytes: null,
      recoveredPages: 0,
      failedPages: 1,
      diagnostics,
    };
  }

  const rawBytes = new Uint8Array(pdfBuffer.slice(0));

  // 1. Scan for PDF Magic Header (%PDF-) within the first 1024 bytes
  let headerOffset = -1;
  const searchLimit = Math.min(rawBytes.byteLength - 4, 1024);
  for (let i = 0; i < searchLimit; i++) {
    if (
      rawBytes[i] === 0x25 && // %
      rawBytes[i + 1] === 0x50 && // P
      rawBytes[i + 2] === 0x44 && // D
      rawBytes[i + 3] === 0x46 && // F
      rawBytes[i + 4] === 0x2d    // -
    ) {
      headerOffset = i;
      break;
    }
  }

  let workingBytes = rawBytes;
  let wasRealigned = false;

  if (headerOffset > 0) {
    diagnostics.push(`PDF magic header detected at byte offset +${headerOffset}. Trimming leading preamble/BOM bytes.`);
    workingBytes = rawBytes.slice(headerOffset);
    wasRealigned = true;
  } else if (headerOffset === 0) {
    const versionStr = String.fromCharCode(...workingBytes.slice(0, 8));
    diagnostics.push(`Standard PDF header detected at offset 0 (${versionStr.trim()}).`);
  } else {
    diagnostics.push('Critical: PDF magic header (%PDF-) missing from initial binary stream.');
  }

  onProgress?.(30, 'Testing standard parser recovery...');

  // 2. Attempt standard load
  let standardDoc: PDFDocument | null = null;
  // A missing PDF header must never be labelled healthy, even if a permissive parser opens it.
  let isCorrupted = headerOffset < 0;

  try {
    standardDoc = await PDFDocument.load(workingBytes, {
      ignoreEncryption: true,
    });
  } catch (err: any) {
    isCorrupted = true;
    diagnostics.push(`Standard parser failure: ${err.message || err}`);
  }

  // A valid PDF found after a leading preamble is already a complete parsed
  // document. Save that parsed document directly instead of copying its pages
  // into a second PDF (which can unnecessarily discard page-level structures).
  if (standardDoc && !isCorrupted && wasRealigned) {
    const pageCount = standardDoc.getPageCount();
    diagnostics.push(`PDF-lib opened the PDF after trimming the leading preamble and enumerated ${pageCount} page(s).`);
    onProgress?.(70, 'Normalizing the realigned PDF and verifying it with PDF.js...');
    const normalizedBytes = await standardDoc.save();
    const secondaryCheck = await verifySecondaryParser(normalizedBytes, pageCount);
    diagnostics.push(secondaryCheck.detail);
    onProgress?.(100, 'Diagnostic complete.');
    return {
      status: secondaryCheck.verified ? 'Repaired' : 'Parsed, Not Verified',
      filename: secondaryCheck.verified
        ? `${baseName} - (Repaired).pdf`
        : `${baseName} - (Parsed, Not Verified).pdf`,
      bytes: normalizedBytes,
      recoveredPages: pageCount,
      failedPages: 0,
      diagnostics,
      dualParserVerified: secondaryCheck.verified,
    };
  }

  // If standard load succeeded and it was NOT offset/realigned
  if (standardDoc && !isCorrupted && !wasRealigned) {
    const pageCount = standardDoc.getPageCount();
    diagnostics.push(`PDF-lib opened the input and enumerated ${pageCount} page(s). A normalized copy will be independently checked with PDF.js.`);
    onProgress?.(70, 'Verifying document with secondary parser (PDF.js)...');

    const cleanBytes = await standardDoc.save();

    // Independent PDF.js verification must actually succeed before the output
    // is labelled "Verified". A primary-parser success is not a second-parser pass.
    const secondaryCheck = await verifySecondaryParser(cleanBytes, pageCount);
    diagnostics.push(secondaryCheck.detail);

    onProgress?.(100, 'Diagnostic complete.');

    return {
      status: secondaryCheck.verified ? 'Healthy' : 'Parsed, Not Verified',
      filename: secondaryCheck.verified
        ? `${baseName} - (Verified).pdf`
        : `${baseName} - (PDF-lib Parsed, Not Verified).pdf`,
      bytes: cleanBytes,
      recoveredPages: pageCount,
      failedPages: 0,
      diagnostics,
      dualParserVerified: secondaryCheck.verified,
    };
  }

  onProgress?.(50, 'Trying conservative parser recovery and a missing EOF terminator repair...');

  // 3. Conservative recovery: retry parser loading and, where appropriate, restore a missing EOF marker.
  let recoveredPages = 0;
  let failedPages = 0;
  const newDoc = await PDFDocument.create();

  // Try loading workingBytes or EOF-patched bytes
  let recoveredDoc: PDFDocument | null = standardDoc;
  if (!recoveredDoc) {
    try {
      recoveredDoc = await PDFDocument.load(workingBytes, {
        ignoreEncryption: true,
        parseSpeed: 1,
      });
    } catch (deepErr: any) {
      diagnostics.push(`Primary deep parser failed: ${deepErr.message || deepErr}`);
      // Attempt EOF termination patch if trailer truncated
      const endChunk = workingBytes.slice(-64);
      let hasEof = false;
      for (let i = 0; i < endChunk.length - 4; i++) {
        if (
          endChunk[i] === 0x25 && // %
          endChunk[i + 1] === 0x25 && // %
          endChunk[i + 2] === 0x45 && // E
          endChunk[i + 3] === 0x4f && // O
          endChunk[i + 4] === 0x46    // F
        ) {
          hasEof = true;
          break;
        }
      }

      if (!hasEof) {
        diagnostics.push('Truncated EOF marker detected. Applying synthetic %%EOF trailer terminator.');
        const eofPatch = new Uint8Array(workingBytes.length + 8);
        eofPatch.set(workingBytes, 0);
        eofPatch.set([0x0a, 0x25, 0x25, 0x45, 0x4f, 0x46, 0x0a], workingBytes.length);
        try {
          recoveredDoc = await PDFDocument.load(eofPatch, {
            ignoreEncryption: true,
            parseSpeed: 1,
          });
          diagnostics.push('Successfully recovered document using synthetic EOF terminator.');
        } catch (eofErr: any) {
          diagnostics.push(`EOF patch recovery failed: ${eofErr.message || eofErr}`);
        }
      }
    }
  }

  if (recoveredDoc) {
    const total = recoveredDoc.getPageCount();
    for (let i = 0; i < total; i++) {
      try {
        const [copiedPage] = await newDoc.copyPages(recoveredDoc, [i]);
        newDoc.addPage(copiedPage);
        recoveredPages++;
      } catch (pageErr: any) {
        failedPages++;
        diagnostics.push(`Page ${i + 1} stream could not be salvaged: ${pageErr.message || pageErr}`);
      }
    }
  }

  if (recoveredPages === 0) {
    diagnostics.push('No parseable page objects could be extracted from the binary data.');
    onProgress?.(100, 'Repair analysis finished.');

    return {
      status: 'Unrecoverable',
      filename: '',
      bytes: null,
      recoveredPages: 0,
      failedPages: Math.max(1, failedPages),
      diagnostics,
    };
  }

  onProgress?.(80, 'Serializing reconstructed PDF bytes...');
  const repairedBytes = await newDoc.save();

  // STRICT DUAL-PARSER VERIFICATION ON RECONSTRUCTED OUTPUT
  onProgress?.(90, 'Performing dual-parser verification on reconstructed output...');
  let dualVerified = false;
  try {
    const pdfLibCheck = await PDFDocument.load(repairedBytes, { ignoreEncryption: true });
    if (pdfLibCheck.getPageCount() !== recoveredPages) {
      diagnostics.push(`Reconstructed output page-count mismatch: expected ${recoveredPages}, PDF-lib reopened ${pdfLibCheck.getPageCount()}.`);
    } else {
      const secondaryCheck = await verifySecondaryParser(repairedBytes, recoveredPages);
      dualVerified = secondaryCheck.verified;
      diagnostics.push(secondaryCheck.detail);
    }
  } catch (valErr: any) {
    diagnostics.push(`Reconstructed validation error: ${valErr.message || valErr}`);
  }

  if (!dualVerified) {
    diagnostics.push('Reconstructed file failed dual-parser validation (corrupt references persist). File marked unrecoverable to avoid distributing corrupted data.');
    return {
      status: 'Unrecoverable',
      filename: '',
      bytes: null,
      recoveredPages: 0,
      failedPages: Math.max(1, failedPages),
      diagnostics,
    };
  }

  const finalStatus: RepairStatus = failedPages > 0 ? 'Partially Recovered' : 'Repaired';
  diagnostics.push(`Rebuilt a new PDF containing ${recoveredPages} page(s). Both PDF-lib and PDF.js reopened the output and read every page.`);

  onProgress?.(100, 'Repair complete!');

  return {
    status: finalStatus,
    filename: `${baseName} - (${finalStatus}).pdf`,
    bytes: repairedBytes,
    recoveredPages,
    failedPages,
    diagnostics,
    dualParserVerified: true,
  };
}
