import { getPdfJs, getPdfJsDocumentParams, reconstructPageLines } from '../pdfReader';
import { getTranslationProvider } from './translationProvider';

export interface TranslationResult {
  engineLabel: string;
  sourceLang: string;
  targetLang: string;
  translatedText: string;
  totalPages: number;
  pagesAnalyzed: number;
  pagesWithText: number;
  pagesTranslated: number;
  pagesSkipped: number;
  remainingPages: number;
  matchedTermsCount: number;
  isScannedWarning: boolean;
  isSupported: boolean;
  unsupportedMessage?: string;
  progressMessage: string;
}

/**
 * Extracts selectable text and applies a deliberately limited local terminology
 * glossary. This is not machine translation. Every page with selectable text is
 * retained in the result: matched pages show glossary substitutions and unmatched
 * pages are carried through unchanged with an explicit NOT TRANSLATED marker.
 */
export async function translatePdfDocument(
  pdfBuffer: ArrayBuffer,
  targetLang: string,
  onProgress?: (percent: number, status: string) => void
): Promise<TranslationResult> {
  onProgress?.(5, 'Opening PDF for glossary analysis...');

  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument(getPdfJsDocumentParams(pdfBuffer));
  let doc: any;

  try {
    doc = await loadingTask.promise;
  } catch (err: any) {
    try { await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
    throw new Error('Failed to parse PDF document for glossary analysis: ' + (err?.message || err));
  }

  const totalPages = doc.numPages;
  const pagesAnalyzed = Math.min(totalPages, 25);
  const extractedPages: Array<{ pageNumber: number; text: string }> = [];
  let failedPages = 0;

  try {
    for (let pageNumber = 1; pageNumber <= pagesAnalyzed; pageNumber += 1) {
      const percent = Math.round(10 + (pageNumber / Math.max(1, pagesAnalyzed)) * 60);
      onProgress?.(percent, 'Extracting text from page ' + pageNumber + ' of ' + pagesAnalyzed + '...');

      let page: any = null;
      try {
        page = await doc.getPage(pageNumber);
        const textContent = await page.getTextContent();
        const reconstructed = reconstructPageLines(textContent.items || []);
        const pageText = reconstructed.rawText.trim();
        if (pageText) extractedPages.push({ pageNumber, text: pageText });
      } catch {
        failedPages += 1;
      } finally {
        if (page && typeof page.cleanup === 'function') {
          try { page.cleanup(); } catch { /* best-effort cleanup */ }
        }
      }
    }
  } finally {
    try { await doc.destroy(); } catch { /* best-effort cleanup */ }
    try { await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
  }

  const pagesWithText = extractedPages.length;
  const remainingPages = totalPages - pagesAnalyzed;
  const common = {
    totalPages,
    pagesAnalyzed,
    pagesWithText,
    remainingPages,
  };

  if (pagesWithText === 0) {
    return {
      engineLabel: 'Local English–Amharic Glossary',
      sourceLang: 'English',
      targetLang,
      translatedText: '',
      ...common,
      pagesTranslated: 0,
      pagesSkipped: 0,
      matchedTermsCount: 0,
      isScannedWarning: failedPages === 0,
      isSupported: false,
      unsupportedMessage: failedPages > 0
        ? 'No selectable text was extracted from the analyzed pages. ' + failedPages + ' page(s) could not be read; retry with a readable PDF. Scanned pages may require OCR first.'
        : 'No selectable text was found in the analyzed pages. Scanned PDFs require OCR before glossary processing.',
      progressMessage: 'Text pages found: 0 of ' + pagesAnalyzed + ' analyzed page(s).',
    };
  }

  onProgress?.(75, 'Applying local terminology substitutions for ' + targetLang + '...');

  const provider = getTranslationProvider();
  const outputPages: string[] = [];
  let pagesTranslated = 0;
  let pagesSkipped = 0;
  let matchedTermsCount = 0;
  let lastUnsupportedMessage = '';

  for (const pageItem of extractedPages) {
    const pageResult = await provider.translateText(pageItem.text, 'English', targetLang);
    if (pageResult.isSupported && pageResult.matchedTermsCount > 0) {
      matchedTermsCount += pageResult.matchedTermsCount;
      pagesTranslated += 1;
      outputPages.push(
        '\n--- Page ' + pageItem.pageNumber + ' (GLOSSARY SUBSTITUTIONS APPLIED; NOT FULL TRANSLATION) ---\n' +
        pageResult.translatedText
      );
    } else {
      pagesSkipped += 1;
      lastUnsupportedMessage = pageResult.unsupportedMessage || lastUnsupportedMessage;
      outputPages.push(
        '\n--- Page ' + pageItem.pageNumber + ' (NOT TRANSLATED — ORIGINAL TEXT PRESERVED) ---\n' +
        pageItem.text
      );
    }
  }

  const progressMessage = 'Pages with glossary substitutions: ' + pagesTranslated + ' of ' + pagesWithText +
    '; unchanged original pages preserved: ' + pagesSkipped +
    '; matched term occurrences: ' + matchedTermsCount + '.';
  onProgress?.(100, progressMessage);

  const noMatchesMessage = pagesTranslated === 0
    ? lastUnsupportedMessage ||
      'No supported glossary terms were found. The extracted original text is included below unchanged; no full-sentence translation was attempted.'
    : pagesSkipped > 0
      ? pagesSkipped + ' page(s) did not contain supported glossary terms and are included unchanged. Review the page markers before using this text as a translation.'
      : 'Only matched glossary terms were substituted. This is not full-sentence machine translation.';

  return {
    engineLabel: provider.providerName,
    sourceLang: 'English',
    targetLang,
    translatedText: outputPages.join('\n').trim(),
    ...common,
    pagesTranslated,
    pagesSkipped,
    matchedTermsCount,
    isScannedWarning: false,
    isSupported: pagesTranslated > 0,
    unsupportedMessage: noMatchesMessage,
    progressMessage,
  };
}
