import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { convertExcelToPdf, convertWordToPdf, convertPowerPointToPdf, convertHtmlToPdf } from '../src/lib/tools/officeToPdf';
import { getPdfJs, getPdfJsDocumentParams } from '../src/lib/pdfReader';
import { addWatermarkToPdf, splitPdfByRanges, diffPdfTextTokens, imagesToPdf, removePdfPages, extractPdfPages as extractSelectedPdfPages, organizePdfPages, rotatePdf, addPageNumbersToPdf, cropPdf, applySignatureToPdf } from '../src/lib/pdfEngine';
import { translatePdfDocument } from '../src/lib/tools/translatePdf';
import { LocalRuleBasedTranslationProvider, SUPPORTED_LANGUAGES_MATRIX } from '../src/lib/tools/translationProvider';
import { summarizePdfDocument } from '../src/lib/tools/aiSummarizer';
import { preparePdfA } from '../src/lib/tools/pdfToPdfA';
import { performPdfOcr, prepareOcrPdfInput } from '../src/lib/tools/ocrPdf';
import { convertPdfToWord } from '../src/lib/tools/pdfToWord';
import { convertPdfToPowerPoint as convertPdfToPptx } from '../src/lib/tools/pdfToPowerPoint';
import { convertPdfToExcel } from '../src/lib/tools/pdfToExcel';
import { parsePdfPageSelectionInput, resolvePdfPageSelection } from '../src/lib/tools/pdfPageSelection';
import { compileScanFilesToPdf } from '../src/lib/tools/scanToPdf';
import { convertPdfToMarkdown } from '../src/lib/tools/pdfToMarkdown';

function toArrayBuffer(value: Uint8Array | ArrayBuffer): ArrayBuffer {
  if (value instanceof ArrayBuffer) return value;
  return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer;
}

async function extractPdfPages(bytes: Uint8Array): Promise<string[]> {
  const pdfjs = await getPdfJs();
  const task = pdfjs.getDocument(getPdfJsDocumentParams(bytes.slice()));
  const doc = await task.promise;
  try {
    const pages: string[] = [];
    for (let number = 1; number <= doc.numPages; number += 1) {
      const page = await doc.getPage(number);
      try {
        const text = await page.getTextContent();
        pages.push((text.items || []).map((item: any) => item.str || '').join(' '));
      } finally {
        if (typeof page.cleanup === 'function') page.cleanup();
      }
    }
    return pages;
  } finally {
    try { await doc.destroy(); } catch { /* best-effort cleanup */ }
    try { await task.destroy(); } catch { /* best-effort cleanup */ }
  }
}

function pngCrc32(buffer: Buffer): number {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBytes = Buffer.from(type, 'ascii');
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length, 0);
  typeBytes.copy(chunk, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(pngCrc32(Buffer.concat([typeBytes, data])), data.length + 8);
  return chunk;
}

function makeTinyPng(): ArrayBuffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0);
  header.writeUInt32BE(2, 4);
  header[8] = 8;
  header[9] = 6;
  const pixelRows = Buffer.from([
    0, 255, 0, 0, 255, 0, 255, 0, 255,
    0, 0, 0, 255, 255, 255, 255, 255, 255,
  ]);
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(pixelRows)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  return png.buffer.slice(png.byteOffset, png.byteOffset + png.byteLength) as ArrayBuffer;
}

async function makeXlsx(rows: any[][]): Promise<ArrayBuffer> {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Integrity');
  return toArrayBuffer(XLSX.write(workbook, { bookType: 'xlsx', type: 'array' }) as any);
}

async function makeDocx(paragraphs: string[]): Promise<ArrayBuffer> {
  const zip = new JSZip();
  const body = paragraphs.map((paragraph, index) => {
    const style = index === 0 ? '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' : '';
    return '<w:p>' + style + '<w:r><w:t>' + paragraph + '</w:t></w:r></w:p>';
  }).join('');
  zip.file('word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' + body + '</w:body></w:document>');
  return zip.generateAsync({ type: 'arraybuffer' });
}

async function makePptx(): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file(
    'ppt/presentation.xml',
    '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId1"/></p:sldIdLst></p:presentation>'
  );
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="slides/slide1.xml" Type="slide" Id="rId1"/><Relationship Target="slides/slide2.xml" Type="slide" Id="rId2"/></Relationships>'
  );
  const slideOne = '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:r><a:t>ARCHIVE_SLIDE_ONE</a:t></a:r></a:p><a:p><a:r><a:t>ARCHIVE_BODY_ONE</a:t></a:r></a:p></p:sld>';
  const slideTwoParagraphs = ['PRESENTATION_FIRST_SLIDE', 'PRESENTATION_BODY_START'];
  for (let index = 0; index < 55; index += 1) {
    slideTwoParagraphs.push('CONTINUATION_ROW_' + index + '_CONTENT');
  }
  slideTwoParagraphs.push('PRESENTATION_LAST_BODY_SENTINEL');
  const slideTwo = '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
    slideTwoParagraphs.map((value) => '<a:p><a:r><a:t>' + value + '</a:t></a:r></a:p>').join('') + '</p:sld>';
  zip.file('ppt/slides/slide1.xml', slideOne);
  zip.file('ppt/slides/slide2.xml', slideTwo);
  return zip.generateAsync({ type: 'arraybuffer' });
}

async function createTextPdf(pages: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of pages) {
    const page = doc.addPage([595, 842]);
    if (text) page.drawText(text, { x: 42, y: 760, size: 12, font });
  }
  return doc.save();
}

async function createMultiLineTextPdf(lines: string[]): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const page = doc.addPage([595, 842]);
  lines.forEach((text, index) => {
    page.drawText(text, { x: 42, y: 780 - index * 24, size: 12, font });
  });
  return doc.save();
}

async function run() {
  let passed = 0;
  const failures: string[] = [];
  const test = async (name: string, fn: () => Promise<void>) => {
    try {
      await fn();
      passed += 1;
      console.log('PASS ' + name);
    } catch (error: any) {
      failures.push(name + ': ' + (error?.message || String(error)));
      console.error('FAIL ' + name + ': ' + (error?.message || String(error)));
    }
  };

  await test('Excel: all ten columns survive horizontal PDF pagination and long cell content is not truncated', async () => {
    const headers = Array.from({ length: 10 }, (_, index) => 'HEADER_COL_' + (index + 1));
    const values = Array.from({ length: 10 }, (_, index) => 'VALUE_COL_' + (index + 1));
    values[9] = 'LAST_COLUMN_SENTINEL';
    const longCell = 'LONGCELLTOKENWITHOUTSPACES_' + '0123456789'.repeat(15);
    values[2] = longCell;
    const input = await makeXlsx([headers, values]);
    const output = await convertExcelToPdf(input, 'ten-column-regression');
    const pages = await extractPdfPages(output.bytes);
    const flattened = pages.join(' ').replace(/\s+/g, '');
    assert.ok(output.pageCount >= 2, 'A ten-column workbook should be split into at least two column groups.');
    for (const token of headers) assert.ok(flattened.includes(token), 'Missing header ' + token);
    for (const token of values.filter((value) => value !== longCell)) assert.ok(flattened.includes(token), 'Missing value ' + token);
    assert.ok(flattened.includes(longCell), 'A long cell was clipped or truncated.');
  });

  await test('Word: legacy .doc binary input is rejected with an explicit conversion path', async () => {
    const legacyBinary = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]).buffer;
    await assert.rejects(
      () => convertWordToPdf(legacyBinary, 'legacy-doc'),
      /Legacy binary Word \(\.doc\) format is not supported.*\.docx/i
    );
  });

  await test('PowerPoint: legacy .ppt binary input is rejected with an explicit conversion path', async () => {
    const legacyBinary = new Uint8Array([0xd0, 0xcf, 0x11, 0xe0]).buffer;
    await assert.rejects(
      () => convertPowerPointToPdf(legacyBinary, 'legacy-ppt'),
      /Legacy binary PowerPoint \(\.ppt\) format is not supported.*\.pptx/i
    );
  });

  await test('Excel: unsupported Amharic text fails explicitly instead of being silently deleted', async () => {
    const input = await makeXlsx([['Label'], ['አማርኛ']]);
    await assert.rejects(() => convertExcelToPdf(input, 'amharic-sheet'), /U\+1200|unsupported script/i);
  });

  await test('Word: long unbroken text is preserved across line wraps and saved output opens', async () => {
    const longToken = 'DOCX_LONG_TOKEN_' + 'Q'.repeat(190);
    const input = await makeDocx(['DOCX_INTEGRITY_HEADING', longToken, 'DOCX_FINAL_PARAGRAPH_SENTINEL']);
    const output = await convertWordToPdf(input, 'word-integrity');
    const pages = await extractPdfPages(output.bytes);
    const flattened = pages.join(' ').replace(/\s+/g, '');
    assert.ok(output.pageCount >= 1);
    assert.ok(flattened.includes('DOCX_INTEGRITY_HEADING'));
    assert.ok(flattened.includes(longToken), 'Long DOCX text was truncated or clipped.');
    assert.ok(flattened.includes('DOCX_FINAL_PARAGRAPH_SENTINEL'));
  });

  await test('PDF to Word: scanned/image-only PDFs are rejected with an OCR-first message, not a placeholder DOCX', async () => {
    const blank = await PDFDocument.create();
    blank.addPage([595, 842]);
    const bytes = await blank.save();
    await assert.rejects(
      () => convertPdfToWord(toArrayBuffer(bytes), 'scanned-only'),
      /no selectable text.*OCR PDF first/i
    );
  });

  await test('Word: unsupported Amharic characters fail clearly rather than producing a lossy PDF', async () => {
    const input = await makeDocx(['Amharic አማርኛ']);
    await assert.rejects(() => convertWordToPdf(input, 'amharic-docx'), /U\+1200|unsupported script/i);
  });

  await test('PowerPoint: slide order follows presentation.xml relationships, not archive filename order', async () => {
    const input = await makePptx();
    const output = await convertPowerPointToPdf(input, 'pptx-order');
    const pages = await extractPdfPages(output.bytes);
    assert.ok(pages.length >= 3, 'Long slide text should create continuation pages.');
    const firstPresentationSlide = pages.findIndex((page) => page.includes('PRESENTATION_FIRST_SLIDE'));
    const secondPresentationSlide = pages.findIndex((page) => page.includes('ARCHIVE_SLIDE_ONE'));
    assert.ok(firstPresentationSlide >= 0, 'Presentation-declared first slide was not exported.');
    assert.ok(secondPresentationSlide > firstPresentationSlide, 'The archive-first slide appeared before the presentation-declared first slide.');
    assert.ok(pages.join(' ').includes('PRESENTATION_LAST_BODY_SENTINEL'), 'Continuation content was omitted.');
  });

  await test('Text stamp: Current Page Only targets the selected page, respects 0-degree rotation, and rejects unsupported scripts', async () => {
    const source = await createTextPdf(['STAMP_SOURCE_PAGE_ONE', 'STAMP_SOURCE_PAGE_TWO', 'STAMP_SOURCE_PAGE_THREE']);
    const stamped = await addWatermarkToPdf(toArrayBuffer(source), {
      text: 'CURRENT_PAGE_SENTINEL',
      targetPages: [3],
      rotation: 0,
      opacity: 1,
      fontSize: 16,
      x: 40,
      y: 500,
      color: { r: 0, g: 0, b: 0 },
    });
    const pages = await extractPdfPages(stamped);
    assert.ok(!pages[0].includes('CURRENT_PAGE_SENTINEL'));
    assert.ok(!pages[1].includes('CURRENT_PAGE_SENTINEL'));
    assert.ok(pages[2].includes('CURRENT_PAGE_SENTINEL'));

    const pdfjs = await getPdfJs();
    const task = pdfjs.getDocument(getPdfJsDocumentParams(stamped.slice()));
    const document = await task.promise;
    try {
      const page = await document.getPage(3);
      const items = (await page.getTextContent()).items as Array<{ str?: string; transform?: number[] }>;
      const stamp = items.find((item) => item.str === 'CURRENT_PAGE_SENTINEL');
      assert.ok(stamp?.transform, 'The zero-degree stamp should expose a text transform.');
      const angle = Math.atan2(stamp.transform[1], stamp.transform[0]) * 180 / Math.PI;
      assert.ok(Math.abs(angle) < 0.1, 'An explicit rotation of 0 degrees must render horizontally, not at the default 45 degrees.');
    } finally {
      await document.destroy();
      await task.destroy();
    }

    await assert.rejects(
      () => addWatermarkToPdf(toArrayBuffer(source), { text: 'አማርኛ', targetPages: [3], opacity: 1, rotation: 0, fontSize: 16 }),
      /ASCII characters only/i
    );
  });

  await test('Translate PDF: unmatched page text is retained and marked NOT TRANSLATED', async () => {
    const source = await createTextPdf([
      'Chapter science introduction summary',
      'Cobalt artifact phrase remains exactly as written',
    ]);
    const result = await translatePdfDocument(toArrayBuffer(source), 'amh');
    assert.equal(result.pagesAnalyzed, 2);
    assert.equal(result.pagesTranslated, 1);
    assert.equal(result.pagesSkipped, 1);
    assert.ok(result.translatedText.includes('ሳይንስ'));
    assert.ok(result.translatedText.includes('Cobalt artifact phrase remains exactly as written'));
    assert.ok(result.translatedText.includes('NOT TRANSLATED'));
  });

  await test('Translation provider rejects unsupported language claims', async () => {
    const provider = new LocalRuleBasedTranslationProvider();
    const result = await provider.translateText('hello world', 'en', 'fra');
    assert.equal(result.isSupported, false);
    assert.match(result.unsupportedMessage || '', /Amharic is the only implemented target language/i);
  });

  await test('Unimplemented Afaan Oromo and Tigrinya are not labelled experimental or supported', async () => {
    const provider = new LocalRuleBasedTranslationProvider();
    for (const code of ['orm', 'tir']) {
      const language = SUPPORTED_LANGUAGES_MATRIX.find((item) => item.code === code);
      assert.ok(language, code + ' must remain explicitly listed');
      assert.equal(language.isLocallySupported, false);
      assert.equal(language.statusTier, 'Unsupported');
      const result = await provider.translateText('chapter introduction', 'en', code);
      assert.equal(result.isSupported, false);
      assert.equal(result.translatedText, '');
    }
  });

  await test('Translate PDF: blank and failed pages are explicitly reported instead of disappearing', async () => {
    const fakeDocument = {
      numPages: 3,
      getPage: async (pageNumber: number) => {
        if (pageNumber === 3) throw new Error('Synthetic page read failure');
        return {
          getTextContent: async () => ({
            items: pageNumber === 1
              ? [{ str: 'science chapter', transform: [1, 0, 0, 1, 40, 760], width: 105 }]
              : [],
          }),
          cleanup() {},
        };
      },
      async destroy() {},
    };
    const fakePdfJs = {
      getDocument: () => ({
        promise: Promise.resolve(fakeDocument),
        async destroy() {},
      }),
    };
    const result = await translatePdfDocument(
      new ArrayBuffer(1),
      'amh',
      undefined,
      async () => fakePdfJs as any
    );
    assert.equal(result.pagesAnalyzed, 3);
    assert.equal(result.pagesWithText, 1);
    assert.equal(result.pagesWithoutText, 1);
    assert.equal(result.pagesFailed, 1);
    assert.equal(result.pagesTranslated, 1);
    assert.match(result.translatedText, /Page 1 \(GLOSSARY SUBSTITUTIONS APPLIED/);
    assert.match(result.translatedText, /Page 2 \(NO SELECTABLE TEXT/);
    assert.match(result.translatedText, /Page 3 \(EXTRACTION FAILED/);
    assert.match(result.progressMessage, /pages with extraction failures: 1/);
  });

  await test('Translate PDF: no glossary matches still returns original text for review and download', async () => {
    const source = await createTextPdf(['Cobalt artifact phrase remains exactly as written']);
    const result = await translatePdfDocument(toArrayBuffer(source), 'amh');
    assert.equal(result.isSupported, false);
    assert.equal(result.pagesSkipped, 1);
    assert.match(result.translatedText, /NOT TRANSLATED — ORIGINAL TEXT PRESERVED/);
    assert.match(result.translatedText, /Cobalt artifact phrase remains exactly as written/);
  });


  await test('PDF to Markdown: preserves readable text, marks blank pages, and rejects oversized PDFs', async () => {
    const source = await createTextPdf([
      'CHAPTER 1 MARKDOWN HEADING',
      '',
      'Final paragraph sentinel must be present in the Markdown output.',
    ]);
    const result = await convertPdfToMarkdown(toArrayBuffer(source), 'markdown-integrity');
    assert.equal(result.totalPages, 3);
    assert.ok(result.wordCount > 5);
    assert.match(result.markdown, /CHAPTER 1 MARKDOWN HEADING/);
    assert.match(result.markdown, /Final paragraph sentinel/);
    assert.match(result.markdown, /Page 2: no selectable text/);
    assert.ok(result.bytes.byteLength > 0);

    const oversized = await PDFDocument.create();
    for (let index = 0; index < 201; index += 1) oversized.addPage([100, 100]);
    const oversizedBytes = await oversized.save();
    await assert.rejects(
      () => convertPdfToMarkdown(toArrayBuffer(oversizedBytes), 'oversized-markdown'),
      /up to 200 pages/i
    );
  });

  await test('Document Summarizer reports blank pages and extracts every readable page', async () => {
    const source = await createTextPdf([
      'Executive summary and key takeaways are on the first page.',
      '',
      'Final conclusion and next steps appear on the third page.',
    ]);
    const result = await summarizePdfDocument(toArrayBuffer(source), 'summary-integrity');
    assert.equal(result.totalPages, 3);
    assert.equal(result.pagesAnalyzed, 2);
    assert.equal(result.pagesWithoutText, 1);
    assert.equal(result.pagesFailed, 0);
    assert.ok(result.progressMessage.includes('1 page(s) had no text'));
  });

  await test('Document Summarizer does not invent overview, key points, definitions, or questions when evidence is absent', async () => {
    const source = await createTextPdf(['Quiet valley.']);
    const result = await summarizePdfDocument(toArrayBuffer(source), 'sparse-evidence');
    assert.match(result.summary.overview, /not contain enough readable paragraph content/i);
    assert.equal(result.summary.keyPoints.length, 0);
    assert.equal(result.summary.keyDefinitions.length, 0);
    assert.equal(result.summary.studyQuestions.length, 0);
  });

  await test('Document Summarizer extracts real headings, evidence-backed key points, and explicit definitions', async () => {
    const source = await createMultiLineTextPdf([
      'CHAPTER 1 INTRODUCTION',
      'Photosynthesis is defined as the process by which green plants',
      'use sunlight to synthesize food from carbon dioxide and water.',
      'This important process supports ecosystems and contributes to oxygen production.',
    ]);
    const result = await summarizePdfDocument(toArrayBuffer(source), 'grounded-summary');
    assert.equal(result.summary.sectionSummaries[0]?.title, 'CHAPTER 1 INTRODUCTION');
    assert.match(result.summary.sectionSummaries[0]?.summary || '', /Photosynthesis is defined as/);
    assert.ok(result.summary.keyPoints.some((point) => /important process/i.test(point)));
    assert.ok(
      result.summary.keyDefinitions.some((definition) =>
        definition.term === 'Photosynthesis' && /process by which green plants/i.test(definition.definition)
      ),
      'Extracted definitions were: ' + JSON.stringify(result.summary.keyDefinitions) +
        '; section summaries: ' + JSON.stringify(result.summary.sectionSummaries)
    );
    assert.equal(result.summary.studyQuestions.length, 1);
    assert.match(result.summary.studyQuestions[0], /CHAPTER 1 INTRODUCTION/);
  });

  await test('Document Summarizer refuses oversized files rather than silently summarizing a prefix', async () => {
    const doc = await PDFDocument.create();
    for (let index = 0; index < 201; index += 1) doc.addPage([100, 100]);
    const bytes = await doc.save();
    await assert.rejects(
      () => summarizePdfDocument(toArrayBuffer(bytes), 'too-many-pages'),
      /up to 200 pages/i
    );
  });

  await test('PDF/A wrapper withholds a candidate that fails mandatory font preflight', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([595, 842]);
    const standardFont = await doc.embedFont(StandardFonts.Helvetica);
    page.drawText('Visible standard font requires an embedded font for PDF/A.', { x: 40, y: 760, size: 12, font: standardFont });
    const bytes = await doc.save();
    await assert.rejects(
      () => preparePdfA(toArrayBuffer(bytes), 'unembedded-font'),
      /PDF\/A-2b preflight did not pass/i
    );
  });

  await test('Scan to PDF: mixed PDF and image files preserve selection order without sending image bytes to PDF merge', async () => {
    const firstPdf = toArrayBuffer(await createTextPdf(['SCAN_ORDER_FIRST_PDF_SENTINEL']));
    const lastPdf = toArrayBuffer(await createTextPdf(['SCAN_ORDER_LAST_PDF_SENTINEL']));
    const output = await compileScanFilesToPdf([
      { buffer: firstPdf, name: 'first.pdf', type: 'application/pdf' },
      { buffer: makeTinyPng(), name: 'middle.png', type: 'image/png' },
      { buffer: lastPdf, name: 'last.pdf', type: 'application/pdf' },
    ]);
    const pages = await extractPdfPages(output);
    assert.equal(pages.length, 3);
    assert.match(pages[0], /SCAN_ORDER_FIRST_PDF_SENTINEL/);
    assert.equal(pages[1].trim(), '', 'The middle scanned-image page should not be reordered or replaced by a PDF page.');
    assert.match(pages[2], /SCAN_ORDER_LAST_PDF_SENTINEL/);
    await assert.rejects(
      () => compileScanFilesToPdf([{ buffer: new TextEncoder().encode('not a PDF or image').buffer, name: 'invalid.bin' }]),
      /unsupported file type/i
    );
  });

  await test('JPG to PDF: rejects invalid/empty selections and emits one page for every accepted PNG', async () => {
    await assert.rejects(() => imagesToPdf([]), /at least one image/i);
    await assert.rejects(() => imagesToPdf([{ buffer: new ArrayBuffer(0), name: 'empty.png' }]), /empty/i);
    await assert.rejects(() => imagesToPdf([{ buffer: new TextEncoder().encode('not-an-image').buffer, name: 'bad.png' }]), /unsupported or invalid image format/i);

    const output = await imagesToPdf([
      { buffer: makeTinyPng(), name: 'first.png', type: 'image/png' },
      { buffer: makeTinyPng(), name: 'second.png', type: 'image/png' },
    ]);
    const verified = await PDFDocument.load(output);
    assert.equal(verified.getPageCount(), 2, 'Every accepted image must produce exactly one page.');
  });

  await test('HTML to PDF: long source text is wrapped and preserved without executing scripts or truncating lines', async () => {
    const longToken = 'HTML_LONG_IDENTIFIER_' + 'H'.repeat(230);
    const html = '<html><head><style>.hidden { color: red; }</style><script>EXECUTABLE_SCRIPT_SENTINEL</script></head>' +
      '<body><h1>HTML_TEXT_HEADING</h1><p>' + longToken + '</p><p>Entities &amp; punctuation must remain readable.</p></body></html>';
    const result = await convertHtmlToPdf(html, 'html-integrity');
    const pages = await extractPdfPages(result.bytes);
    const text = pages.join(' ');
    assert.match(text, /HTML_TEXT_HEADING/);
    assert.ok(text.replace(/\s+/g, '').includes(longToken), 'Long unbroken HTML text must not be clipped.');
    assert.match(text, /Entities & punctuation must remain readable/);
    assert.doesNotMatch(text, /EXECUTABLE_SCRIPT_SENTINEL|hidden \{ color/);
    assert.match(result.disclaimer, /text-only HTML extraction/i);

    await assert.rejects(
      () => convertHtmlToPdf('<p>አማርኛ</p>', 'unsupported-script'),
      /outside the bundled PDF font support/i
    );
  });

  await test('OCR: PNG input is normalized into one valid PDF page before PDF.js processing', async () => {
    const prepared = await prepareOcrPdfInput(makeTinyPng(), 'ocr-png-input');
    assert.equal(prepared.inputWasImage, true);
    const normalized = await PDFDocument.load(prepared.pdfBuffer);
    assert.equal(normalized.getPageCount(), 1);
    const pngSignature = new Uint8Array(prepared.pdfBuffer);
    assert.deepEqual(Array.from(pngSignature.slice(0, 5)), [0x25, 0x50, 0x44, 0x46, 0x2d]);
  });

  await test('OCR: PDF input passes through without image re-encoding', async () => {
    const original = await createTextPdf(['OCR PDF pass-through sentinel']);
    const input = toArrayBuffer(original);
    const prepared = await prepareOcrPdfInput(input, 'ocr-pdf-input');
    assert.equal(prepared.inputWasImage, false);
    assert.equal(prepared.pdfBuffer, input);
    const normalized = await PDFDocument.load(prepared.pdfBuffer);
    assert.equal(normalized.getPageCount(), 1);
  });

  await test('OCR: oversized render dimensions are rejected before creating the OCR WebAssembly worker', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([3200, 3200]); // 2x viewport is 6,400 x 6,400 (above the 20M pixel/page cap)
    const bytes = await doc.save();
    await assert.rejects(
      () => performPdfOcr(toArrayBuffer(bytes), 'oversized-render', 'eng'),
      /exceeds the safe canvas size/i
    );
  });

  await test('OCR: page-count limit is enforced before an expensive OCR worker is created', async () => {
    const doc = await PDFDocument.create();
    for (let index = 0; index < 81; index += 1) doc.addPage([100, 100]);
    const bytes = await doc.save();
    await assert.rejects(
      () => performPdfOcr(toArrayBuffer(bytes), 'large-ocr-input', 'eng'),
      /up to 80 PDF pages/i
    );
  });

  await test('Document Summarizer and Translate PDF fail clearly on excessive text-item counts and release PDF.js resources', async () => {
    let summarizerDocDestroyed = false;
    let summarizerTaskDestroyed = false;
    const syntheticItems = Array.from({ length: 20_001 }, () => ({
      str: 'DENSE_TEXT',
      transform: [1, 0, 0, 1, 40, 760],
      width: 40,
    }));
    const makeFakePdfJs = (onDestroy: () => void) => {
      const documentProxy = {
        numPages: 1,
        async getPage() {
          return {
            async getTextContent() { return { items: syntheticItems }; },
            cleanup() {},
          };
        },
        async destroy() { onDestroy(); },
      };
      return {
        getDocument() {
          return {
            promise: Promise.resolve(documentProxy),
            async destroy() { /* task cleanup observed separately below */ },
          };
        },
      };
    };
    const summarizerPdfJs = makeFakePdfJs(() => { summarizerDocDestroyed = true; });
    const summarizerLoader = async () => ({
      ...summarizerPdfJs,
      getDocument: () => {
        const task = summarizerPdfJs.getDocument();
        return {
          promise: task.promise,
          async destroy() { summarizerTaskDestroyed = true; },
        };
      },
    }) as any;
    await assert.rejects(
      () => summarizePdfDocument(new ArrayBuffer(1), 'dense-text', undefined, summarizerLoader),
      /text extraction limit/i
    );
    assert.equal(summarizerDocDestroyed, true, 'Summarizer must release its document after a resource-limit failure.');
    assert.equal(summarizerTaskDestroyed, true, 'Summarizer must release its loading task after a resource-limit failure.');

    let translatorDocDestroyed = false;
    let translatorTaskDestroyed = false;
    const translatorPdfJs = makeFakePdfJs(() => { translatorDocDestroyed = true; });
    const translatorLoader = async () => ({
      ...translatorPdfJs,
      getDocument: () => {
        const task = translatorPdfJs.getDocument();
        return {
          promise: task.promise,
          async destroy() { translatorTaskDestroyed = true; },
        };
      },
    }) as any;
    await assert.rejects(
      () => translatePdfDocument(new ArrayBuffer(1), 'amh', undefined, translatorLoader),
      /text extraction limit/i
    );
    assert.equal(translatorDocDestroyed, true, 'Translator must release its document after a resource-limit failure.');
    assert.equal(translatorTaskDestroyed, true, 'Translator must release its loading task after a resource-limit failure.');
  });

  await test('Shared page selection parser rejects malformed, duplicate, reversed, and out-of-range pages', async () => {
    assert.equal(parsePdfPageSelectionInput('all', 4, 'Test Tool'), undefined);
    assert.throws(() => parsePdfPageSelectionInput('', 4, 'Test Tool'), /page selection is empty/i);
    assert.deepEqual(parsePdfPageSelectionInput('1, 3-4', 4, 'Test Tool'), [1, 3, 4]);
    assert.deepEqual(resolvePdfPageSelection(undefined, 3, 'Test Tool'), [1, 2, 3]);
    assert.throws(() => parsePdfPageSelectionInput('1,,3', 4, 'Test Tool'), /empty page selections/i);
    assert.throws(() => parsePdfPageSelectionInput('2-1', 4, 'Test Tool'), /reversed/i);
    assert.throws(() => parsePdfPageSelectionInput('0,2', 4, 'Test Tool'), /outside the valid page range/i);
    assert.throws(() => parsePdfPageSelectionInput('1-5', 4, 'Test Tool'), /outside the valid page range/i);
    assert.throws(() => parsePdfPageSelectionInput('1,1', 4, 'Test Tool'), /appears more than once/i);
    assert.throws(() => parsePdfPageSelectionInput('first', 4, 'Test Tool'), /invalid page selection/i);
    assert.throws(() => resolvePdfPageSelection([], 3, 'Test Tool'), /choose at least one page/i);
    assert.throws(() => resolvePdfPageSelection([4], 3, 'Test Tool'), /1 to 3/i);
    assert.throws(() => resolvePdfPageSelection([1, 1], 3, 'Test Tool'), /more than once/i);
  });

  await test('PDF-to-Word, PDF-to-PowerPoint, and PDF-to-Excel reject invalid page selections instead of falling back', async () => {
    const source = await createTextPdf(['SELECTION_PAGE_ONE', 'SELECTION_PAGE_TWO', 'SELECTION_PAGE_THREE']);
    const input = toArrayBuffer(source);
    await assert.rejects(() => convertPdfToWord(input, 'invalid-word', undefined, { pages: [4] }), /1 to 3/i);
    await assert.rejects(() => convertPdfToPptx(input, 'invalid-pptx', undefined, { pages: [4] }), /1 to 3/i);
    await assert.rejects(() => convertPdfToExcel(input, 'invalid-xlsx', undefined, { pages: [] }), /choose at least one page/i);
  });

  await test('Remove Pages and Extract Pages reject empty, duplicate, and out-of-range selections', async () => {
    const source = toArrayBuffer(await createTextPdf(['ENGINE_PAGE_ONE', 'ENGINE_PAGE_TWO', 'ENGINE_PAGE_THREE']));
    await assert.rejects(() => removePdfPages(source, []), /choose at least one page/i);
    await assert.rejects(() => removePdfPages(source, [4]), /1 to 3/i);
    await assert.rejects(() => removePdfPages(source, [2, 2]), /more than once/i);
    await assert.rejects(() => removePdfPages(source, [1, 2, 3]), /Cannot remove all pages/i);
    const removed = await removePdfPages(source, [2]);
    const remainingText = (await extractPdfPages(removed)).join(' ');
    assert.match(remainingText, /ENGINE_PAGE_ONE/);
    assert.match(remainingText, /ENGINE_PAGE_THREE/);
    assert.doesNotMatch(remainingText, /ENGINE_PAGE_TWO/);

    await assert.rejects(() => extractSelectedPdfPages(source, []), /choose at least one page/i);
    await assert.rejects(() => extractSelectedPdfPages(source, [4]), /1 to 3/i);
    await assert.rejects(() => extractSelectedPdfPages(source, [1, 1]), /more than once/i);
    const extracted = await extractSelectedPdfPages(source, [3, 1]);
    const extractedText = await extractPdfPages(extracted);
    assert.equal(extractedText.length, 2);
    assert.match(extractedText[0], /ENGINE_PAGE_THREE/);
    assert.match(extractedText[1], /ENGINE_PAGE_ONE/);
  });

  await test('Split every N pages rejects zero, negative, and fractional group sizes', async () => {
    const source = toArrayBuffer(await createTextPdf(['SPLIT_N_ONE', 'SPLIT_N_TWO']));
    await assert.rejects(() => import('../src/lib/pdfEngine').then((engine) => engine.splitPdfEveryNPages(source, 0, 'bad')), /positive whole number/i);
    await assert.rejects(() => import('../src/lib/pdfEngine').then((engine) => engine.splitPdfEveryNPages(source, -1, 'bad')), /positive whole number/i);
    await assert.rejects(() => import('../src/lib/pdfEngine').then((engine) => engine.splitPdfEveryNPages(source, 1.5, 'bad')), /positive whole number/i);
  });

  await test('Organize PDF supports intentional duplicate pages and rejects invalid indexes/rotations', async () => {
    const source = toArrayBuffer(await createTextPdf(['ORGANIZE_PAGE_ONE', 'ORGANIZE_PAGE_TWO', 'ORGANIZE_PAGE_THREE']));
    await assert.rejects(() => organizePdfPages(source, []), /at least one selected source page/i);
    await assert.rejects(() => organizePdfPages(source, [{ pageIndex: 3, rotation: 0 }]), /invalid source page index/i);
    await assert.rejects(() => organizePdfPages(source, [{ pageIndex: 0, rotation: 45 }]), /multiples of 90/i);

    const duplicated = await organizePdfPages(source, [
      { pageIndex: 0, rotation: 0 },
      { pageIndex: 0, rotation: 90 },
    ]);
    const duplicatedDoc = await PDFDocument.load(duplicated);
    assert.equal(duplicatedDoc.getPageCount(), 2);
    assert.equal(duplicatedDoc.getPage(0).getRotation().angle, 0);
    assert.equal(duplicatedDoc.getPage(1).getRotation().angle, 90);
    const duplicatedText = await extractPdfPages(duplicated);
    assert.match(duplicatedText[0], /ORGANIZE_PAGE_ONE/);
    assert.match(duplicatedText[1], /ORGANIZE_PAGE_ONE/);

    const organized = await organizePdfPages(source, [
      { pageIndex: 2, rotation: 90 },
      { pageIndex: 0, rotation: 0 },
    ]);
    const doc = await PDFDocument.load(organized);
    assert.equal(doc.getPageCount(), 2);
    assert.equal(doc.getPage(0).getRotation().angle, 90);
    const text = await extractPdfPages(organized);
    assert.match(text[0], /ORGANIZE_PAGE_THREE/);
    assert.match(text[1], /ORGANIZE_PAGE_ONE/);
  });

  await test('Rotate PDF rejects arbitrary angles and invalid or empty targets', async () => {
    const source = toArrayBuffer(await createTextPdf(['ROTATE_PAGE_ONE', 'ROTATE_PAGE_TWO']));
    await assert.rejects(() => rotatePdf(source, 45), /multiples of 90/i);
    await assert.rejects(() => rotatePdf(source, 90, []), /choose at least one page/i);
    await assert.rejects(() => rotatePdf(source, 90, [3]), /1 to 2/i);
    await assert.rejects(() => rotatePdf(source, { 3: 90 }), /invalid page number/i);
    const rotated = await rotatePdf(source, 90, [2]);
    const doc = await PDFDocument.load(rotated);
    assert.equal(doc.getPage(0).getRotation().angle, 0);
    assert.equal(doc.getPage(1).getRotation().angle, 90);
  });

  await test('Add Watermark rejects an empty page scope instead of watermarking every page', async () => {
    const source = toArrayBuffer(await createTextPdf(['WATERMARK_PAGE_ONE', 'WATERMARK_PAGE_TWO']));
    await assert.rejects(
      () => addWatermarkToPdf(source, { text: 'SCOPE_SENTINEL', opacity: 0.5, fontSize: 18, rotation: 0, targetPages: [] }),
      /choose at least one page/i
    );
    await assert.rejects(
      () => addWatermarkToPdf(source, { text: 'SCOPE_SENTINEL', opacity: 0.5, fontSize: 18, rotation: 0, targetPages: [3] }),
      /1 to 2/i
    );
    const stamped = await addWatermarkToPdf(source, {
      text: 'SCOPE_SENTINEL', opacity: 0.5, fontSize: 18, rotation: 0, targetPages: [2],
    });
    const pageText = await extractPdfPages(stamped);
    assert.doesNotMatch(pageText[0], /SCOPE_SENTINEL/);
    assert.match(pageText[1], /SCOPE_SENTINEL/);
  });

  await test('Add Page Numbers rejects invalid sizes and keeps page labels within bounds', async () => {
    const source = toArrayBuffer(await createTextPdf(['NUMBER_PAGE_ONE', 'NUMBER_PAGE_TWO']));
    await assert.rejects(() => addPageNumbersToPdf(source, {
      position: 'bottom-center', format: 'number', startNumber: 0, fontSize: 10,
    }), /start with a whole number/i);
    await assert.rejects(() => addPageNumbersToPdf(source, {
      position: 'bottom-center', format: 'number', startNumber: 1, fontSize: 100,
    }), /font size must be between/i);
    await assert.rejects(() => addPageNumbersToPdf(source, {
      position: 'top-center', format: 'number', startNumber: 1, fontSize: 10, margin: 1000,
    }), /margin must be between/i);
    await assert.rejects(() => addPageNumbersToPdf(source, {
      position: 'bottom-center', format: 'roman', startNumber: 3999, fontSize: 10,
    }), /Roman page numbering supports values up to 3,999/i);
    const output = await addPageNumbersToPdf(source, {
      position: 'bottom-center', format: 'page-of-total', startNumber: 1, fontSize: 10, margin: 20,
    });
    const text = (await extractPdfPages(output)).join(' ');
    assert.match(text, /Page 1 of 2/);
    assert.match(text, /Page 2 of 2/);
  });

  await test('Crop PDF rejects empty scopes and out-of-page custom crop boxes', async () => {
    const source = toArrayBuffer(await createTextPdf(['CROP_PAGE_ONE', 'CROP_PAGE_TWO']));
    await assert.rejects(
      () => cropPdf(source, { x: 10, y: 10, width: 100, height: 100 }, []),
      /choose at least one page/i
    );
    await assert.rejects(
      () => cropPdf(source, { x: -1, y: 10, width: 100, height: 100 }),
      /crop box.*inside the page/i
    );
    await assert.rejects(
      () => cropPdf(source, { marginPercent: 60 }),
      /between 0% and 45%/i
    );
    const cropped = await cropPdf(source, { cropBox: { x: 10, y: 10, width: 500, height: 800 } }, [1]);
    const verified = await PDFDocument.load(cropped);
    assert.equal(verified.getPageCount(), 2);
  });

  await test('Sign PDF accepts PNG data URLs and rejects clamped invalid page numbers and out-of-bounds placements', async () => {
    const source = toArrayBuffer(await createTextPdf(['SIGN_PAGE_ONE', 'SIGN_PAGE_TWO']));
    const pngData = 'data:image/png;base64,' + Buffer.from(new Uint8Array(makeTinyPng())).toString('base64');
    await assert.rejects(() => applySignatureToPdf(source, pngData, 3, 10, 10, 40, 40), /between 1 and 2/i);
    await assert.rejects(() => applySignatureToPdf(source, pngData, 1, 590, 10, 40, 40), /entirely inside/i);
    const signed = await applySignatureToPdf(source, pngData, 2, 10, 10, 40, 40);
    const verified = await PDFDocument.load(signed);
    assert.equal(verified.getPageCount(), 2);
  });

  await test('Compare PDF: word-token changes identify additions, removals, and sequence-only changes', async () => {
    const delta = diffPdfTextTokens('The old value remains here.', 'The new value remains here.');
    assert.equal(delta.addedText, 'new');
    assert.equal(delta.removedText, 'old');
    assert.equal(delta.orderChanged, false);

    const reordered = diffPdfTextTokens('alpha beta gamma', 'gamma beta alpha');
    assert.equal(reordered.addedText, '');
    assert.equal(reordered.removedText, '');
    assert.equal(reordered.orderChanged, true);
  });

  await test('Split PDF: invalid ranges are rejected instead of silently clamped or replaced with page one', async () => {
    const source = await createTextPdf(['SPLIT_RANGE_PAGE_ONE', 'SPLIT_RANGE_PAGE_TWO', 'SPLIT_RANGE_PAGE_THREE']);
    const input = toArrayBuffer(source);
    await assert.rejects(() => splitPdfByRanges(input, []), /at least one valid page range/i);
    await assert.rejects(() => splitPdfByRanges(input, [{ start: 0, end: 1, name: 'bad.pdf' }]), /is invalid/i);
    await assert.rejects(() => splitPdfByRanges(input, [{ start: 2, end: 4, name: 'bad.pdf' }]), /is invalid/i);
    await assert.rejects(() => splitPdfByRanges(input, [{ start: 3, end: 2, name: 'bad.pdf' }]), /is invalid/i);
    await assert.rejects(() => splitPdfByRanges(input, [{ start: 1.5, end: 2, name: 'bad.pdf' }]), /whole-number page indexes/i);
    const outputs = await splitPdfByRanges(input, [
      { start: 1, end: 2, name: 'first-two.pdf' },
      { start: 3, end: 3, name: 'last.pdf' },
    ]);
    assert.equal(outputs.length, 2);
    assert.equal((await extractPdfPages(outputs[0].bytes)).length, 2);
    assert.match((await extractPdfPages(outputs[0].bytes)).join(' '), /SPLIT_RANGE_PAGE_ONE/);
    assert.match((await extractPdfPages(outputs[0].bytes)).join(' '), /SPLIT_RANGE_PAGE_TWO/);
    assert.match((await extractPdfPages(outputs[1].bytes)).join(' '), /SPLIT_RANGE_PAGE_THREE/);
  });

  console.log('Beta tool integrity: ' + passed + ' passed, ' + failures.length + ' failed.');
  if (failures.length > 0) {
    throw new Error('Beta tool integrity regressions failed:\n' + failures.join('\n'));
  }
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
