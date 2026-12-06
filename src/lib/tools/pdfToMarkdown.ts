import { getPdfJs, getPdfJsDocumentParams } from '../pdfReader';
import { sanitizeDownloadFilename } from '../downloadContract';

export interface MarkdownResult {
  filename: string;
  markdown: string;
  bytes: Uint8Array;
  totalPages: number;
  wordCount: number;
}

/**
 * Extracts selectable PDF text and infers lightweight Markdown structure.
 * This is text reconstruction, not OCR or perfect recovery of document layout.
 */
export async function convertPdfToMarkdown(
  pdfBuffer: ArrayBuffer,
  baseName: string,
  onProgress?: (percent: number, status: string) => void
): Promise<MarkdownResult> {
  if (!(pdfBuffer instanceof ArrayBuffer) || pdfBuffer.byteLength === 0) {
    throw new Error('PDF to Markdown requires a non-empty PDF document.');
  }

  onProgress?.(5, 'Opening PDF for structural analysis...');
  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument(getPdfJsDocumentParams(pdfBuffer.slice(0)));
  let doc: any = null;

  try {
    doc = await loadingTask.promise;
    const totalPages = Number(doc.numPages) || 0;
    const MAX_PAGES = 200;
    const MAX_ITEMS_PER_PAGE = 100_000;
    const MAX_TOTAL_TEXT_ITEMS = 1_000_000;
    const MAX_MARKDOWN_BYTES = 20 * 1024 * 1024;
    const encoder = new TextEncoder();

    if (totalPages < 1) throw new Error('PDF to Markdown could not find any pages in this file.');
    if (totalPages > MAX_PAGES) {
      throw new Error('PDF to Markdown supports up to ' + MAX_PAGES + ' pages per run. Split the PDF into smaller parts; no partial Markdown file was produced.');
    }

    const safeTitle = (baseName || 'Document').replace(/[\\r\\n]+/g, ' ').trim() || 'Document';
    let mdOutput = '# ' + safeTitle + '\\n\\n';
    let totalWords = 0;
    let totalTextItems = 0;

    for (let p = 1; p <= totalPages; p += 1) {
      const pct = Math.round(10 + (p / totalPages) * 80);
      onProgress?.(pct, 'Parsing page ' + p + ' of ' + totalPages + '...');

      const page = await doc.getPage(p);
      try {
        const content = await page.getTextContent();
        const items = (content.items || []) as any[];
        if (items.length > MAX_ITEMS_PER_PAGE) {
          throw new Error('Page ' + p + ' contains more than ' + MAX_ITEMS_PER_PAGE + ' text items. The export was stopped to protect browser memory.');
        }
        totalTextItems += items.length;
        if (totalTextItems > MAX_TOTAL_TEXT_ITEMS) {
          throw new Error('PDF to Markdown exceeded the ' + MAX_TOTAL_TEXT_ITEMS + ' text-item safety limit. Select or split a smaller source document.');
        }
        if (items.length === 0) {
          mdOutput += '<!-- Page ' + p + ': no selectable text -->\\n\\n';
          continue;
        }

        mdOutput += '<!-- Page ' + p + ' -->\\n\\n';

        // Group text items by Y coordinate into approximate visual lines.
        const lineBuckets: { y: number; fontSize: number; text: string }[] = [];
        const bucketsByY = new Map<number, (typeof lineBuckets)[number]>();
        const yTolerance = 5;

        for (const item of items) {
          const text = typeof item?.str === 'string' ? item.str.trim() : '';
          if (!text) continue;
          const transform = Array.isArray(item.transform) ? item.transform : [];
          const y = Math.round(Number(transform[5]) || 0);
          const fontSize = Math.round(Math.hypot(Number(transform[0]) || 12, Number(transform[1]) || 0));
          let existing: (typeof lineBuckets)[number] | undefined;
          for (let offset = -yTolerance; offset <= yTolerance; offset += 1) {
            const candidate = bucketsByY.get(y + offset);
            if (candidate) { existing = candidate; break; }
          }
          if (existing) {
            existing.text += ' ' + text;
            if (fontSize > existing.fontSize) existing.fontSize = fontSize;
          } else {
            const bucket = { y, fontSize, text };
            lineBuckets.push(bucket);
            bucketsByY.set(y, bucket);
          }
        }

        lineBuckets.sort((a, b) => b.y - a.y);
        for (const line of lineBuckets) {
          const text = line.text.trim();
          if (!text) continue;
          totalWords += text.split(/\\s+/).length;

          if (line.fontSize >= 20 || (/^(unit|chapter)\\b/i.test(text) && text.length < 80)) {
            mdOutput += '\\n## ' + text + '\\n\\n';
          } else if (line.fontSize >= 15 && text.length < 90) {
            mdOutput += '\\n### ' + text + '\\n\\n';
          } else if (text.startsWith('•') || text.startsWith('-') || /^\\d+\\.\\s/.test(text)) {
            mdOutput += '- ' + text.replace(/^[•\\-]\\s*/, '') + '\\n';
          } else if (/^note:\\s*/i.test(text) || /^important:\\s*/i.test(text)) {
            mdOutput += '> ' + text + '\\n\\n';
          } else {
            mdOutput += text + '\\n\\n';
          }

          if (mdOutput.length > MAX_MARKDOWN_BYTES) {
            throw new Error('PDF to Markdown would exceed the 20 MB output limit. Split the PDF into smaller parts; no partial download was produced.');
          }
        }
      } finally {
        if (typeof page.cleanup === 'function') page.cleanup();
      }
    }

    onProgress?.(95, 'Verifying Markdown output...');
    const bytes = encoder.encode(mdOutput);
    if (bytes.byteLength > MAX_MARKDOWN_BYTES) {
      throw new Error('PDF to Markdown output exceeded the 20 MB safety limit. No partial download was produced.');
    }
    onProgress?.(100, 'Markdown conversion complete!');

    return {
      filename: sanitizeDownloadFilename(baseName, 'md'),
      markdown: mdOutput,
      bytes,
      totalPages,
      wordCount: totalWords,
    };
  } finally {
    try { if (doc && typeof doc.destroy === 'function') await doc.destroy(); } catch { /* best-effort cleanup */ }
    try { if (typeof loadingTask.destroy === 'function') await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
  }
}
