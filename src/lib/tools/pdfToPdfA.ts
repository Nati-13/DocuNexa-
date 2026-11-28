import { convertToPdfA, PdfAConversionResult, PdfAOptions } from '../pdfa/pdfaEngine';
import { validatePdfA, PdfAValidationReport, PdfARuleResult } from '../pdfa/pdfaValidator';

export { convertToPdfA, validatePdfA };
export type { PdfAConversionResult, PdfAOptions, PdfAValidationReport, PdfARuleResult };

export interface PdfAResult {
  filename: string;
  bytes: Uint8Array;
  disclaimer: string;
  validationReport?: PdfAValidationReport;
}

/**
 * Prepares PDF metadata, embeds sRGB ICC OutputIntent, injects ISO 19005-2 XMP metadata,
 * sanitizes prohibited actions, and runs independent standards preflight validation.
 */
export async function preparePdfA(
  pdfBuffer: ArrayBuffer,
  baseName: string
): Promise<PdfAResult> {
  const result = await convertToPdfA(pdfBuffer, { baseName });
  return {
    filename: result.filename,
    bytes: result.bytes,
    disclaimer: result.validationReport.disclaimer,
    validationReport: result.validationReport,
  };
}
