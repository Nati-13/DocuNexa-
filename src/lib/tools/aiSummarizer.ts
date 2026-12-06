import { getPdfJs, getPdfJsDocumentParams, reconstructPageLines } from '../pdfReader';
import { getAIProvider, DocumentSummaryResult } from '../ai/aiProvider';

class SummaryResourceLimitError extends Error {
  constructor(message: string) { super(message); this.name = 'SummaryResourceLimitError'; }
}

export interface ChunkedSummaryResult {
  engineLabel: string;
  summary: DocumentSummaryResult;
  totalPages: number;
  pagesAnalyzed: number;
  pagesFailed: number;
  pagesWithoutText: number;
  isScannedWarning: boolean;
  progressMessage: string;
}

/**
 * Progressively extracts and summarizes text from PDF documents in batches.
 * Honestly labeled as Local Document Summarizer (Rule-Based Heuristics).
 * For scanned PDFs, strictly avoids fabricating summaries and recommends OCR PDF first.
 */
export async function summarizePdfDocument(
  pdfBuffer: ArrayBuffer,
  baseName: string,
  onProgress?: (percent: number, status: string) => void,
  loadPdfJs: typeof getPdfJs = getPdfJs
): Promise<ChunkedSummaryResult> {
  onProgress?.(5, 'Opening PDF for progressive layout analysis...');

  const pdfjs = await loadPdfJs();
  const loadingTask = pdfjs.getDocument(getPdfJsDocumentParams(pdfBuffer));

  let doc: any;
  try {
    doc = await loadingTask.promise;
  } catch (err: any) {
    try { await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
    throw new Error(`Failed to parse PDF document for summarization: ${err.message || err}`);
  }

  const totalPages = Number(doc.numPages) || 0;
  if (totalPages < 1) {
    try { await doc.destroy(); } catch { /* best-effort cleanup */ }
    try { await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
    throw new Error('Document Summarizer cannot process a PDF with no pages.');
  }
  const MAX_SUMMARY_PAGES = 200;
  if (totalPages > MAX_SUMMARY_PAGES) {
    try { await doc.destroy(); } catch { /* best-effort cleanup */ }
    try { await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
    throw new Error('The local summarizer supports up to 200 pages per run. Split the PDF into smaller parts; no pages will be silently skipped.');
  }
  const chunkSize = 10;
  const totalChunks = Math.ceil(totalPages / chunkSize);
  const MAX_TEXT_ITEMS_PER_PAGE = 20_000;
  const MAX_TOTAL_TEXT_ITEMS = 500_000;
  const MAX_AGGREGATED_TEXT_CHARACTERS = 20 * 1024 * 1024;
  let totalTextItems = 0;
  let aggregatedText = '';
  let pagesAnalyzed = 0;
  let pagesFailed = 0;
  let pagesWithoutText = 0;

  try {
    for (let chunkIdx = 0; chunkIdx < totalChunks; chunkIdx++) {
      const startPage = chunkIdx * chunkSize + 1;
      const endPage = Math.min(totalPages, (chunkIdx + 1) * chunkSize);
      const progressStatus = `Analyzing pages ${startPage}–${endPage} of ${totalPages}...`;
      const pct = Math.round(10 + (chunkIdx / totalChunks) * 70);

      onProgress?.(pct, progressStatus);

      for (let p = startPage; p <= endPage; p++) {
        try {
          const page = await doc.getPage(p);
          try {
            const textContent = await page.getTextContent();
            const items = textContent.items || [];
            totalTextItems += items.length;
            if (items.length > MAX_TEXT_ITEMS_PER_PAGE || totalTextItems > MAX_TOTAL_TEXT_ITEMS) {
              throw new SummaryResourceLimitError(
                'Document Summarizer exceeded its text extraction limit (20,000 items per page / 500,000 items per run). Split the PDF into smaller parts.'
              );
            }
            const pageStr = reconstructPageLines(items).rawText.trim();
            if (pageStr) {
              aggregatedText += `\n[Page ${p}]\n` + pageStr;
              if (aggregatedText.length > MAX_AGGREGATED_TEXT_CHARACTERS) {
                throw new SummaryResourceLimitError('Document Summarizer exceeded its 20 MB extracted-text budget. Split the PDF into smaller parts.');
              }
              pagesAnalyzed++;
            } else {
              pagesWithoutText++;
            }
          } finally { if (typeof page.cleanup === 'function') page.cleanup(); }
        } catch (cause) {
          if (cause instanceof SummaryResourceLimitError) throw cause;
          pagesFailed++;
        }
      }
    }
  } finally {
    try { await doc.destroy(); } catch { /* best-effort cleanup */ }
    try { await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
  }

  const isScannedWarning = aggregatedText.trim().length === 0;

  if (isScannedWarning) {
    onProgress?.(100, 'Scan analysis complete (No selectable text).');
    return {
      engineLabel: 'Local Document Summarizer (Rule-Based Heuristics)',
      summary: {
        overview:
          'This document contains zero selectable text across all analyzed pages. Because it consists of scanned images, please run OCR PDF first to recognize and extract text before generating an executive summary.',
        keyPoints: [],
        sectionSummaries: [],
        keyDefinitions: [],
        studyQuestions: [],
      },
      totalPages,
      pagesAnalyzed: 0,
      pagesFailed,
      pagesWithoutText,
      isScannedWarning: true,
      progressMessage: '0 selectable text pages detected. ' + pagesWithoutText + ' page(s) contained no text; ' + pagesFailed + ' page(s) failed extraction. OCR may be required.',
    };
  }

  onProgress?.(85, 'Synthesizing structured executive overview and key concepts...');

  const provider = getAIProvider();
  const summary = await provider.summarizeDocument(aggregatedText, baseName);

  onProgress?.(100, `Pages analyzed: ${pagesAnalyzed} / ${totalPages}`);

  return {
    engineLabel: 'Local Document Summarizer (Rule-Based Heuristics)',
    summary,
    totalPages,
    pagesAnalyzed,
    pagesFailed,
    pagesWithoutText,
    isScannedWarning: false,
    progressMessage: 'Text extracted from ' + pagesAnalyzed + ' of ' + totalPages + ' pages; ' + pagesWithoutText + ' page(s) had no text and ' + pagesFailed + ' page(s) failed extraction.',
  };
}

export function formatSummaryAsMarkdown(res: ChunkedSummaryResult, title: string): string {
  const s = res.summary;
  let md = `# Executive Document Summary: ${title}\n\n`;
  md += `*Generated by DocuNexa ${res.engineLabel}*\n\n`;
  md += `## Overview\n${s.overview}\n\n`;

  if (s.keyPoints && s.keyPoints.length > 0) {
    md += `## Key Takeaways\n`;
    s.keyPoints.forEach((kp) => {
      md += `- ${kp}\n`;
    });
    md += `\n`;
  }

  if (s.sectionSummaries && s.sectionSummaries.length > 0) {
    md += `## Section Outlines\n`;
    s.sectionSummaries.forEach((sec) => {
      md += `### ${sec.title}\n${sec.summary}\n\n`;
    });
  }

  if (s.keyDefinitions && s.keyDefinitions.length > 0) {
    md += `## Core Concept Definitions\n`;
    s.keyDefinitions.forEach((d) => {
      md += `- **${d.term}**: ${d.definition}\n`;
    });
    md += `\n`;
  }

  if (s.studyQuestions && s.studyQuestions.length > 0) {
    md += `## Review & Study Questions\n`;
    s.studyQuestions.forEach((q, idx) => {
      md += `${idx + 1}. ${q}\n`;
    });
    md += `\n`;
  }

  return md;
}

export function formatSummaryAsPlainText(res: ChunkedSummaryResult, title: string): string {
  const s = res.summary;
  let txt = `EXECUTIVE DOCUMENT SUMMARY: ${title.toUpperCase()}\n`;
  txt += `Generated by DocuNexa ${res.engineLabel}\n`;
  txt += `================================================================\n\n`;
  txt += `OVERVIEW:\n${s.overview}\n\n`;

  if (s.keyPoints && s.keyPoints.length > 0) {
    txt += `KEY TAKEAWAYS:\n`;
    s.keyPoints.forEach((kp) => {
      txt += `  * ${kp}\n`;
    });
    txt += `\n`;
  }

  if (s.sectionSummaries && s.sectionSummaries.length > 0) {
    txt += `SECTION BREAKDOWNS:\n`;
    s.sectionSummaries.forEach((sec) => {
      txt += `[${sec.title}]\n${sec.summary}\n\n`;
    });
  }

  if (s.keyDefinitions && s.keyDefinitions.length > 0) {
    txt += `CORE DEFINITIONS:\n`;
    s.keyDefinitions.forEach((d) => {
      txt += `  * ${d.term}: ${d.definition}\n`;
    });
    txt += `\n`;
  }

  if (s.studyQuestions && s.studyQuestions.length > 0) {
    txt += `STUDY QUESTIONS:\n`;
    s.studyQuestions.forEach((q, idx) => {
      txt += `  ${idx + 1}. ${q}\n`;
    });
    txt += `\n`;
  }

  return txt;
}
