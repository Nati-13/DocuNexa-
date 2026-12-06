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
  if (!result.validationReport || result.validationReport.overallStatus !== 'PREFLIGHT_PASSED_UNVERIFIED' || result.validationReport.rulesFailed > 0) {
    const failedRules = result.validationReport?.ruleResults
      .filter((rule) => rule.status === 'FAIL')
      .slice(0, 6)
      .map((rule) => rule.ruleId + ': ' + rule.title + ' — ' + rule.message) || [];
    const detail = failedRules.length > 0 ? ' Failed checks: ' + failedRules.join(' | ') : ' The preflight report was incomplete.';
    throw new Error('PDF/A-2b preflight did not pass. The candidate file was withheld rather than presented as an archival conversion.' + detail);
  }

  return {
    filename: result.filename,
    bytes: result.bytes,
    disclaimer: result.validationReport.disclaimer,
    validationReport: result.validationReport,
  };
}
