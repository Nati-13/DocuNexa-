import { getPdfJs, getPdfJsDocumentParams, reconstructPageLines } from '../pdfReader';
import { getTranslationProvider } from './translationProvider';

class TranslationResourceLimitError extends Error {
  constructor(message: string) { super(message); this.name = 'TranslationResourceLimitError'; }
}

export interface TranslationResult {
  engineLabel: string;
  sourceLang: string;
  targetLang: string;
  translatedText: string;
  totalPages: number;
  pagesAnalyzed: number;
  pagesWithText: number;
  pagesWithoutText: number;
  pagesFailed: number;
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
 * glossary. This is not machine translation. Every analyzed page is accounted for:
 * text pages are retained, blank/scanned pages are marked, and failed extractions
 * are called out rather than silently disappearing from the exported review.
 *
 * The optional loader exists to make page-level extraction failures testable.
 */
export async function translatePdfDocument(
  pdfBuffer: ArrayBuffer,
  targetLang: string,
  onProgress?: (percent: number, status: string) => void,
  loadPdfJs: typeof getPdfJs = getPdfJs
): Promise<TranslationResult> {
  onProgress?.(5, 'Checking local glossary language support...');

  const provider = getTranslationProvider();
  const normalizedTarget = targetLang.toLowerCase().trim();
  const targetOption = provider.supportedLanguages().find((language) =>
    language.code.toLowerCase() === normalizedTarget ||
    language.name.toLowerCase() === normalizedTarget
  );
  if (!targetOption || !targetOption.isLocallySupported || targetOption.code !== 'amh') {
    const message = 'Language ' + (targetOption?.name || targetLang) +
      ' is not available in this local glossary. Amharic is the only implemented target language.';
    onProgress?.(100, message);
    return {
      engineLabel: provider.providerName,
      sourceLang: 'English',
      targetLang,
      translatedText: '',
      totalPages: 0,
      pagesAnalyzed: 0,
      pagesWithText: 0,
      pagesWithoutText: 0,
      pagesFailed: 0,
      pagesTranslated: 0,
      pagesSkipped: 0,
      remainingPages: 0,
      matchedTermsCount: 0,
      isScannedWarning: false,
      isSupported: false,
      unsupportedMessage: message,
      progressMessage: message,
    };
  }

  onProgress?.(10, 'Opening PDF for glossary analysis...');

  const pdfjs = await loadPdfJs();
  const loadingTask = pdfjs.getDocument(getPdfJsDocumentParams(pdfBuffer));
  let doc: any;

  try {
    doc = await loadingTask.promise;
  } catch (err: any) {
    try { await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
    throw new Error('Failed to parse PDF document for glossary analysis: ' + (err?.message || err));
  }

  const totalPages = Number(doc.numPages) || 0;
  if (totalPages < 1) {
    try { await doc.destroy(); } catch { /* best-effort cleanup */ }
    try { await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
    throw new Error('Translate PDF cannot process a document with no pages.');
  }
  const pagesAnalyzed = Math.min(totalPages, 25);
  const MAX_TEXT_ITEMS_PER_PAGE = 20_000;
  const MAX_TOTAL_TEXT_ITEMS = 250_000;
  const MAX_TEXT_CHARACTERS = 10 * 1024 * 1024;
  let totalTextItems = 0;
  let totalExtractedCharacters = 0;
  const pageRecords: Array<
    | { pageNumber: number; kind: 'text'; text: string }
    | { pageNumber: number; kind: 'no-text' }
    | { pageNumber: number; kind: 'failed' }
  > = [];
  let pagesFailed = 0;
  let pagesWithoutText = 0;

  try {
    for (let pageNumber = 1; pageNumber <= pagesAnalyzed; pageNumber += 1) {
      const percent = Math.round(10 + (pageNumber / Math.max(1, pagesAnalyzed)) * 60);
      onProgress?.(percent, 'Extracting text from page ' + pageNumber + ' of ' + pagesAnalyzed + '...');

      let page: any = null;
      try {
        page = await doc.getPage(pageNumber);
        const textContent = await page.getTextContent();
        const items = textContent.items || [];
        totalTextItems += items.length;
        if (items.length > MAX_TEXT_ITEMS_PER_PAGE || totalTextItems > MAX_TOTAL_TEXT_ITEMS) {
          throw new TranslationResourceLimitError(
            'Translate PDF exceeded its text extraction limit (20,000 items per page / 250,000 items per run). Split the PDF into smaller parts.'
          );
        }
        const reconstructed = reconstructPageLines(items);
        const pageText = reconstructed.rawText.trim();
        totalExtractedCharacters += pageText.length;
        if (totalExtractedCharacters > MAX_TEXT_CHARACTERS) {
          throw new TranslationResourceLimitError('Translate PDF exceeded its 10 MB extracted-text budget. Split the source PDF.');
        }
        if (pageText) {
          pageRecords.push({ pageNumber, kind: 'text', text: pageText });
        } else {
          pagesWithoutText += 1;
          pageRecords.push({ pageNumber, kind: 'no-text' });
        }
      } catch (cause) {
        if (cause instanceof TranslationResourceLimitError) throw cause;
        pagesFailed += 1;
        pageRecords.push({ pageNumber, kind: 'failed' });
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

  const pagesWithText = pageRecords.filter((record) => record.kind === 'text').length;
  const remainingPages = totalPages - pagesAnalyzed;
  const common = {
    totalPages,
    pagesAnalyzed,
    pagesWithText,
    pagesWithoutText,
    pagesFailed,
    remainingPages,
  };

  if (pagesWithText === 0) {
    const diagnosticPages = pageRecords.map((record) => {
      if (record.kind === 'failed') {
        return '\n--- Page ' + record.pageNumber + ' (EXTRACTION FAILED — REVIEW SOURCE PAGE) ---\n[The page could not be read. Its original content was not extracted.]';
      }
      return '\n--- Page ' + record.pageNumber + ' (NO SELECTABLE TEXT — MAY BE BLANK OR SCANNED) ---\n[No selectable text was extracted from this page. OCR may be required.]';
    });
    const progressMessage = 'Text pages found: 0 of ' + pagesAnalyzed +
      ' analyzed page(s); ' + pagesWithoutText + ' page(s) had no selectable text; ' +
      pagesFailed + ' page(s) failed extraction.';
    return {
      engineLabel: 'Local English–Amharic Glossary',
      sourceLang: 'English',
      targetLang,
      translatedText: diagnosticPages.join('\n').trim(),
      ...common,
      pagesTranslated: 0,
      pagesSkipped: 0,
      matchedTermsCount: 0,
      isScannedWarning: pagesFailed === 0,
      isSupported: false,
      unsupportedMessage: pagesFailed > 0
        ? 'No selectable text was extracted. ' + pagesFailed + ' page(s) could not be read; review those source pages manually. Blank or scanned pages may require OCR.'
        : 'No selectable text was found in the analyzed pages. The diagnostic output marks each page; scanned PDFs require OCR before glossary processing.',
      progressMessage,
    };
  }

  onProgress?.(75, 'Applying local terminology substitutions for ' + targetLang + '...');

  const outputByPage = new Map<number, string>();
  let pagesTranslated = 0;
  let pagesSkipped = 0;
  let matchedTermsCount = 0;
  let lastUnsupportedMessage = '';

  for (const pageItem of pageRecords) {
    if (pageItem.kind === 'no-text') {
      outputByPage.set(
        pageItem.pageNumber,
        '--- Page ' + pageItem.pageNumber + ' (NO SELECTABLE TEXT — MAY BE BLANK OR SCANNED) ---\n' +
        '[No selectable text was extracted from this page. OCR may be required.]'
      );
      continue;
    }
    if (pageItem.kind === 'failed') {
      outputByPage.set(
        pageItem.pageNumber,
        '--- Page ' + pageItem.pageNumber + ' (EXTRACTION FAILED — REVIEW SOURCE PAGE) ---\n' +
        '[The page could not be read. Its original content was not extracted.]'
      );
      continue;
    }

    const pageResult = await provider.translateText(pageItem.text, 'English', targetLang);
    if (pageResult.isSupported && pageResult.matchedTermsCount > 0) {
      matchedTermsCount += pageResult.matchedTermsCount;
      pagesTranslated += 1;
      outputByPage.set(
        pageItem.pageNumber,
        '--- Page ' + pageItem.pageNumber + ' (GLOSSARY SUBSTITUTIONS APPLIED; NOT FULL TRANSLATION) ---\n' +
        pageResult.translatedText
      );
    } else {
      pagesSkipped += 1;
      lastUnsupportedMessage = pageResult.unsupportedMessage || lastUnsupportedMessage;
      outputByPage.set(
        pageItem.pageNumber,
        '--- Page ' + pageItem.pageNumber + ' (NOT TRANSLATED — ORIGINAL TEXT PRESERVED) ---\n' +
        pageItem.text
      );
    }
  }

  const translatedText = pageRecords
    .map((record) => outputByPage.get(record.pageNumber) || '')
    .filter(Boolean)
    .join('\n\n');
  if (translatedText.length > MAX_TEXT_CHARACTERS) {
    throw new TranslationResourceLimitError('Translate PDF output exceeded its 10 MB text budget. Split the source PDF or review fewer pages.');
  }

  const progressMessage = 'Pages with glossary substitutions: ' + pagesTranslated + ' of ' + pagesWithText +
    '; unchanged original text pages: ' + pagesSkipped +
    '; pages without selectable text: ' + pagesWithoutText +
    '; pages with extraction failures: ' + pagesFailed +
    '; matched term occurrences: ' + matchedTermsCount + '.';
  onProgress?.(100, progressMessage);

  const noMatchesMessage = pagesTranslated === 0
    ? lastUnsupportedMessage ||
      'No supported glossary terms were found. The extracted original text is included below unchanged; no full-sentence translation was attempted.'
    : pagesSkipped > 0
      ? pagesSkipped + ' text page(s) did not contain supported glossary terms and are included unchanged. Review every page marker before using this text.'
      : 'Only matched glossary terms were substituted. This is not full-sentence machine translation.';
  const pageWarnings = [
    pagesWithoutText > 0 ? pagesWithoutText + ' page(s) had no selectable text.' : '',
    pagesFailed > 0 ? pagesFailed + ' page(s) failed extraction and are marked for manual review.' : '',
  ].filter(Boolean).join(' ');

  return {
    engineLabel: provider.providerName,
    sourceLang: 'English',
    targetLang,
    translatedText,
    ...common,
    pagesTranslated,
    pagesSkipped,
    matchedTermsCount,
    isScannedWarning: false,
    isSupported: pagesTranslated > 0,
    unsupportedMessage: [noMatchesMessage, pageWarnings].filter(Boolean).join(' '),
    progressMessage,
  };
}
