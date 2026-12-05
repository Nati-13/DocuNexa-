import assert from 'node:assert/strict';
import { PDFDocument } from 'pdf-lib';
import { repairPdf, verifyPdfWithSecondaryParser } from '../src/lib/tools/repairPdf';
import { normalizePdfInput } from '../src/lib/pdfInputNormalizer';

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function runRepairPdfVerificationTests() {
  const source = await PDFDocument.create();
  source.addPage([420, 595]).drawText('Repair verification fixture', { x: 48, y: 500, size: 14 });
  const sourceBytes = await source.save();
  const input = toArrayBuffer(sourceBytes);

  // Real output verification: a normal PDF must be opened by PDF-lib and PDF.js.
  const verified = await repairPdf(input, 'repair-verification');
  assert.equal(verified.status, 'Healthy');
  assert.equal(verified.dualParserVerified, true);
  assert.match(verified.filename, /Verified/);
  assert.equal(verified.recoveredPages, 1);

  // A recoverable PDF with a UTF-8 BOM and whitespace before %PDF- must
  // be normalized without dropping page content, then reopened by both parsers.
  const rawPrefixedBytes = Buffer.concat([
    Buffer.from([0xef, 0xbb, 0xbf, 0x0d, 0x0a, 0x20, 0x09]),
    Buffer.from(sourceBytes),
  ]);
  const prefixedInput = toArrayBuffer(rawPrefixedBytes);
  const standardNormalized = await normalizePdfInput(prefixedInput, { requirePdfHeader: false });
  assert.equal(standardNormalized.headerOffset, 7);
  assert.equal(String.fromCharCode(...standardNormalized.uint8Array.slice(0, 5)), '%PDF-');

  const preservedForRepair = await normalizePdfInput(prefixedInput, {
    requirePdfHeader: false,
    preserveOriginalBytes: true,
  });
  assert.equal(preservedForRepair.headerOffset, 7);
  assert.deepEqual(Array.from(preservedForRepair.uint8Array), Array.from(rawPrefixedBytes));
  const prefixed = await repairPdf(preservedForRepair.arrayBuffer, 'repair-leading-preamble');
  assert.equal(prefixed.status, 'Repaired');
  assert.equal(prefixed.dualParserVerified, true);
  assert.equal(prefixed.recoveredPages, 1);
  assert.ok(prefixed.bytes);
  const normalizedPrefixed = await PDFDocument.load(prefixed.bytes!);
  assert.equal(normalizedPrefixed.getPageCount(), 1);
  assert.match(prefixed.diagnostics.join(' '), /Trimming leading preamble\/BOM bytes/i);

  // A second-parser failure must never be converted into a green "Verified" result.
  const secondaryFailure = await repairPdf(
    input,
    'repair-secondary-failure',
    undefined,
    async () => ({ verified: false, pageCount: null, detail: 'Injected PDF.js failure for regression test.' })
  );
  assert.equal(secondaryFailure.status, 'Parsed, Not Verified');
  assert.equal(secondaryFailure.dualParserVerified, false);
  assert.match(secondaryFailure.filename, /Not Verified/);
  assert.ok(secondaryFailure.bytes && secondaryFailure.bytes.length > 0);
  assert.ok(secondaryFailure.diagnostics.some((item) => item.includes('Injected PDF.js failure')));

  // Missing magic header must not be reported as a healthy original document.
  // PDF-lib may still be permissive enough to parse this fixture; the state must
  // therefore be a recovery result, never "Healthy".
  const headerlessInput = toArrayBuffer(sourceBytes.slice(9));
  const headerless = await repairPdf(headerlessInput, 'repair-missing-header');
  assert.notEqual(headerless.status, 'Healthy');
  assert.ok(
    headerless.diagnostics.some((item) => /header.*missing|magic header.*missing/i.test(item)),
    'The missing PDF header must appear in the diagnostics.'
  );

  // A page-count mismatch also fails closed, even if the secondary parser loads.
  const mismatchedVerifier = async (_bytes: Uint8Array, _expectedPageCount: number) => ({
    verified: false,
    pageCount: 2,
    detail: 'PDF.js page-count mismatch: expected 1, received 2.',
  });
  const mismatch = await repairPdf(input, 'repair-page-count-mismatch', undefined, mismatchedVerifier);
  assert.equal(mismatch.status, 'Parsed, Not Verified');
  assert.equal(mismatch.dualParserVerified, false);
  assert.match(mismatch.diagnostics.join(' '), /page-count mismatch/i);

  // Verify that the exported verifier checks that page count matches the expectation.
  const fakePdfJsLoader = async () => ({
    getDocument: () => ({
      promise: Promise.resolve({
        numPages: 2,
        getPage: async () => ({ getOperatorList: async () => ({}), cleanup: () => undefined }),
        destroy: async () => undefined,
      }),
      destroy: async () => undefined,
    }),
  });
  const helperMismatch = await verifyPdfWithSecondaryParser(sourceBytes, 1, fakePdfJsLoader as any);
  assert.equal(helperMismatch.verified, false);
  assert.equal(helperMismatch.pageCount, 2);

  console.log('Repair PDF verification: real dual-parser success, missing-header diagnosis, injected parser failure, page-count mismatch, verifier contract passed.');
}

runRepairPdfVerificationTests().catch((error) => {
  console.error('Repair PDF verification tests failed:', error);
  process.exit(1);
});
