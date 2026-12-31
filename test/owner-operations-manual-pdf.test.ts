import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { renderOwnerOperationsManualPdf } from '../src/lib/admin/ownerOperationsManualPdf';

async function runOwnerManualPdfTest() {
  const bytes = await renderOwnerOperationsManualPdf();
  assert.ok(bytes instanceof Uint8Array);
  assert.ok(bytes.byteLength > 12_000, 'Private Owner runbook PDF should contain substantive content');
  assert.equal(Buffer.from(bytes.slice(0, 5)).toString('ascii'), '%PDF-', 'Export must be a valid PDF document');

  const parsed = await PDFDocument.load(bytes);
  assert.ok(parsed.getPageCount() >= 8, 'PDF includes a cover, chapters, error guide and tool diagnostics');
  assert.equal(parsed.getTitle(), 'DocuNexa Operations and Recovery Manual');
  assert.equal(parsed.getAuthor(), 'DocuNexa');
  assert.match(parsed.getSubject() || '', /Private Owner-only/);
  assert.ok(parsed.getKeywords()?.includes('incident response'));

  console.log(
    'Owner operations manual PDF integrity: ' +
      parsed.getPageCount() +
      ' pages, ' +
      bytes.byteLength +
      ' bytes, valid PDF metadata and private Owner designation passed.',
  );
}

runOwnerManualPdfTest().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
