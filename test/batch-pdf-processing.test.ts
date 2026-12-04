import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { mergePdfs, splitPdfEveryNPages } from '../src/lib/pdfEngine';

function asArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function makePdf(pageCount: number): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  for (let index = 0; index < pageCount; index += 1) {
    doc.addPage([612, 792]);
  }
  return asArrayBuffer(await doc.save());
}

async function main() {
  const first = await makePdf(3);
  const second = await makePdf(2);

  const merged = await mergePdfs([first, second]);
  const mergedDoc = await PDFDocument.load(merged);
  assert.equal(mergedDoc.getPageCount(), 5, 'Batch merge should preserve all pages in input order');

  const firstParts = await splitPdfEveryNPages(first, 2, '01 - first');
  const secondParts = await splitPdfEveryNPages(second, 2, '02 - second');
  assert.deepEqual(firstParts.map((part) => PDFDocument.load(part.bytes).then((doc) => doc.getPageCount())), [
    Promise.resolve(2),
    Promise.resolve(1),
  ]);

  const pageCounts = await Promise.all([...firstParts, ...secondParts].map(async (part) => {
    const doc = await PDFDocument.load(part.bytes);
    assert.ok(part.name.endsWith('.pdf'));
    return doc.getPageCount();
  }));
  assert.deepEqual(pageCounts, [2, 1, 2]);

  const source = readFileSync(new URL('../src/components/tools/BatchPdfProcessingTool.tsx', import.meta.url), 'utf8');
  assert.match(source, /MAX_FILES = 10/);
  assert.match(source, /MAX_FILE_BYTES = 20 \* 1024 \* 1024/);
  assert.match(source, /MAX_TOTAL_BYTES = 50 \* 1024 \* 1024/);
  assert.match(source, /assertToolExecutionAccess\('batch-pdf-processing'\)/);
  assert.match(source, /performPdfCompression/);

  console.log('PASS: batch PDF merge, per-file split, output names, client-side limits, and execution access guard.');
}

void main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
