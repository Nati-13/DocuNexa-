import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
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

  const route = readFileSync('src/app/api/admin/owner-manual/download-pdf/route.ts', 'utf8');
  const ownerCheckIndex = route.indexOf('await requireOwner();');
  const pdfRenderIndex = route.indexOf('await renderOwnerOperationsManualPdf();');
  assert.ok(ownerCheckIndex >= 0, 'The export route must require an authenticated Owner.');
  assert.ok(pdfRenderIndex > ownerCheckIndex, 'Owner authorization must happen before private PDF rendering.');
  assert.ok(route.includes("'Cache-Control': 'private, no-store, max-age=0'"));
  assert.ok(route.includes("'Vary': 'Cookie'"));
  assert.ok(route.includes("'X-Robots-Tag': 'noindex, nofollow, noarchive'"));
  assert.ok(route.includes("rateLimitAction: 'admin-owner-manual-pdf'"));
  assert.ok(route.includes('maxRequests: 6'));
  assert.match(route, /X-Robots-Tag/);
  assert.match(route, /noindex, nofollow, noarchive/);

  const page = readFileSync('src/app/admin/owner-manual/page.tsx', 'utf8');
  assert.match(page, /<AdminOwnerGate>/);
  const component = readFileSync('src/components/admin/OwnerOperationsManual.tsx', 'utf8');
  assert.ok(component.includes('href="/api/admin/owner-manual/download-pdf"'));
  assert.ok(component.includes('Download private PDF'));
  const footer = readFileSync('src/components/layout/Footer.tsx', 'utf8');
  const sitemap = readFileSync('src/app/sitemap.ts', 'utf8');
  assert.doesNotMatch(footer, /owner-manual/i);
  assert.doesNotMatch(sitemap, /owner-manual/i);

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
