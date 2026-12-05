import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { mergePdfs, splitPdfEveryNPages } from '../src/lib/pdfEngine';
import { performPdfCompression } from '../src/lib/tools/compressPdf';
import { getPdfJs, getPdfJsDocumentParams } from '../src/lib/pdfReader';

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function makePdf(pageTokens: string[]): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const token of pageTokens) {
    const page = doc.addPage([612, 792]);
    page.drawText(token, { x: 48, y: 700, size: 14, font });
  }
  return asArrayBuffer(await doc.save());
}

async function extractPageTexts(bytes: Uint8Array | ArrayBuffer): Promise<string[]> {
  const pdfjs = await getPdfJs();
  const task = pdfjs.getDocument(getPdfJsDocumentParams(bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)));
  const doc = await task.promise;
  const texts: string[] = [];
  try {
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      texts.push((content.items || []).map((item: any) => item.str || '').join(' ').trim());
    }
  } finally {
    await doc.destroy();
  }
  return texts;
}

async function main() {
  const firstTokens = ['FIRST_INPUT_PAGE_1', 'FIRST_INPUT_PAGE_2', 'FIRST_INPUT_PAGE_3'];
  const secondTokens = ['SECOND_INPUT_PAGE_1', 'SECOND_INPUT_PAGE_2'];
  const first = await makePdf(firstTokens);
  const second = await makePdf(secondTokens);

  const merged = await mergePdfs([first, second]);
  const mergedDoc = await PDFDocument.load(merged);
  assert.equal(mergedDoc.getPageCount(), 5, 'Batch merge should preserve the sum of source page counts');
  const mergedText = await extractPageTexts(merged);
  assert.deepEqual(
    mergedText,
    [...firstTokens, ...secondTokens],
    'Batch merge must preserve the exact page content and the selected input order'
  );

  const firstParts = await splitPdfEveryNPages(first, 2, '01 - first');
  const secondParts = await splitPdfEveryNPages(second, 2, '02 - second');
  const expectedParts = [
    firstTokens.slice(0, 2),
    firstTokens.slice(2),
    secondTokens,
  ];
  const partTexts = await Promise.all([...firstParts, ...secondParts].map(async (part) => {
    const doc = await PDFDocument.load(part.bytes);
    assert.ok(part.name.endsWith('.pdf'));
    const text = await extractPageTexts(part.bytes);
    assert.equal(text.length, doc.getPageCount(), 'Every split output must contain the expected number of readable pages');
    return text;
  }));
  assert.deepEqual(partTexts, expectedParts, 'Batch split must preserve source page content and order across every chunk');

  const compressed = await performPdfCompression(first, 'first', 'balanced');
  const compressedDoc = await PDFDocument.load(compressed.bytes);
  assert.equal(compressedDoc.getPageCount(), firstTokens.length, 'Compression must preserve every source page');
  assert.equal(compressed.newSize, compressed.bytes.byteLength, 'Reported output size must match the actual compressed bytes');
  assert.equal(compressed.originalSize, first.byteLength, 'Reported input size must match the original PDF bytes');
  const compressedText = await extractPageTexts(compressed.bytes);
  assert.deepEqual(compressedText, firstTokens, 'Compression must preserve extractable page content');

  const source = readFileSync(new URL('../src/components/tools/BatchPdfProcessingTool.tsx', import.meta.url), 'utf8');
  assert.match(source, /MAX_FILES = 10/);
  assert.match(source, /MAX_FILE_BYTES = 20 \* 1024 \* 1024/);
  assert.match(source, /MAX_TOTAL_BYTES = 50 \* 1024 \* 1024/);
  assert.match(source, /assertToolExecutionAccess\('batch-pdf-processing'\)/);
  assert.match(source, /performPdfCompression/);

  console.log('PASS: batch merge page content and order, split page content and order, truthful compression sizes, PDF structure, client-side limits, and access guard.');
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
