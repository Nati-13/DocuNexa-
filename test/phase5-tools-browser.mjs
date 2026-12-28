import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { PDFDocument } from 'pdf-lib';
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs';
import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import { deflateSync } from 'node:zlib';

const port = Number(process.env.PHASE5_BROWSER_PORT || 3218);
const baseUrl = 'http://127.0.0.1:' + port;
const nextBin = new URL('../node_modules/next/dist/bin/next', import.meta.url);

function pngCrc32(buffer) {
  let crc = 0xffffffff;
  for (const byte of buffer) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const chunk = Buffer.alloc(data.length + 12);
  chunk.writeUInt32BE(data.length, 0);
  typeBytes.copy(chunk, 4);
  data.copy(chunk, 8);
  chunk.writeUInt32BE(pngCrc32(Buffer.concat([typeBytes, data])), data.length + 8);
  return chunk;
}

function makeTestPng() {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(2, 0);
  header.writeUInt32BE(2, 4);
  header[8] = 8;
  header[9] = 6;
  // Each scanline is one filter byte plus two RGBA pixels.
  const rows = Buffer.from([
    0, 255, 0, 0, 255, 0, 255, 0, 255,
    0, 0, 0, 255, 255, 0, 255, 255, 255,
  ]);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', header),
    pngChunk('IDAT', deflateSync(rows)),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

async function makeDocxBrowser(paragraphs) {
  const zip = new JSZip();
  const body = paragraphs.map((paragraph, index) => {
    const style = index === 0 ? '<w:pPr><w:pStyle w:val="Heading1"/></w:pPr>' : '';
    return '<w:p>' + style + '<w:r><w:t>' + paragraph + '</w:t></w:r></w:p>';
  }).join('');
 
…[1 chars truncated — re-run with head/grep/tail for full output]…
(/DOCUNEXA_CHAT_REFERENCE_7821/).waitFor({ timeout: 10000 });
    await page.getByText(/Source page\(s\): 2/).waitFor();
    await query.fill('QUANTUM_BICYCLE_NOT_IN_THIS_DOCUMENT');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByText(/No matching passage was found/).waitFor();
    await query.fill('what is the pdf document');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByText(/Common question words are ignored/).waitFor();
    await page.getByRole('button', { name: 'Change PDF' }).click();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'image-only-search.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('', { imagePng: makeTestPng() }),
    });
    await page.getByRole('alert').getByText(/No selectable text was found/).waitFor({ timeout: 15000 });
    await page.close();
  }

  } else {
    console.log('SKIP: Search Inside PDF functional browser test requires a dedicated Pro/Admin storage state.');
  }

  // PDF translation is intentionally hidden from public discovery until its output is validated.

  if (hasProBrowserSession) {
  // 7. Text Clarity Improver: verify multiple edits and capitalization preservation.
  {
    const page = await runOpenBeta('ai-humanizer');
    await page.getByLabel('Text to improve').fill('IN ORDER TO finish the task. In spite of the fact that it rained, we went. A large number of users arrived.');
    await page.getByRole('button', { name: 'Improve clarity and flow' }).click();
    const output = page.locator('textarea[readonly]');
    await output.waitFor({ state: 'visible' });
    const edited = await output.inputValue();
    assert.match(edited, /TO finish the task/);
    assert.match(edited, /Although it rained/);
    assert.match(edited, /Many users arrived/, 'The rewrite should preserve the initial capitalization of the source phrase.');
    assert.doesNotMatch(edited, /IN ORDER TO|in spite of the fact that|a large number of/);
    await page.close();
  }

  } else {
    console.log('SKIP: Text Clarity Improver functional browser test requires a dedicated Pro/Admin storage state.');
  }

  if (hasProBrowserSession) {
  // 8. Writing Pattern Analyzer: enforce minimum input and inspect actual statistics.
  {
    const page = await runOpenBeta('ai-writing-detector');
    await page.getByLabel('Text to review').fill('This input is deliberately too short.');
    await page.getByRole('button', { name: 'Analyze writing patterns' }).click();
    await page.getByRole('alert').getByText(/at least 40 words/).waitFor();
    const sampleText = Array.from({ length: 48 }, (_, index) => 'Document analysis sample word ' + index + ' explains the process clearly.').join(' ');
    await page.getByLabel('Text to review').fill(sampleText);
    await page.getByRole('button', { name: 'Analyze writing patterns' }).click();
    await page.getByText(/Word count: 432/).waitFor({ timeout: 10000 });
    await page.getByText(/Sentence count: 48/).waitFor();
    await page.getByText(/No reliable AI-authorship verdict can be inferred/).waitFor();
    await page.close();
  }

  } else {
    console.log('SKIP: Writing Pattern Analyzer functional browser test requires a dedicated Pro/Admin storage state.');
  }

  // 9. Secure redaction: prove the masked text is absent and unmarked text survives.
  {
    const page = await runOpenBeta('secure-pdf-redaction');
    const fixture = await PDFDocument.create();
    const fixturePage = fixture.addPage([612, 792]);
    fixturePage.drawText('DOCUNEXA_REDACTED_CONTENT_7821', { x: 48, y: 45, size: 14 });
    const unaffectedPage = fixture.addPage([612, 792]);
    unaffectedPage.drawText('DOCUNEXA_UNAFFECTED_PAGE_7821', { x: 48, y: 700, size: 14 });
    const fixtureBytes = await fixture.save();
    await page.locator('input[type="file"]').setInputFiles({
      name: 'secure-redaction-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: Buffer.from(fixtureBytes),
    });
    await page.waitForFunction(() => {
      const canvas = document.querySelector('canvas');
      return Boolean(canvas && canvas.width > 0 && canvas.height > 0);
    }, null, { timeout: 15000 });
    await page.getByRole('button', { name: '+ Footer' }).click();
    await page.getByRole('button', { name: /Apply Permanent Redaction/ }).click();
    await page.getByRole('heading', { name: 'Permanent Content Redaction Complete!' }).waitFor({ timeout: 45000 });
    await page.getByText('secure-redaction-acceptance-redacted.pdf').waitFor();
    const [download] = await Promise.all([
      page.waitForEvent('download', { timeout: 15000 }),
      page.getByRole('button', { name: /Download secure-redaction-acceptance-redacted\.pdf/ }).first().click(),
    ]);
    const downloadedBytes = await readFile(await download.path());
    const verifiedPdf = await PDFDocument.load(downloadedBytes);
    assert.equal(verifiedPdf.getPageCount(), 2, 'Downloaded redacted PDF must preserve the full page count.');
    const extracted = (await extractPdfText(downloadedBytes)).join(' ');
    assert.equal(extracted.includes('DOCUNEXA_REDACTED_CONTENT_7821'), false, 'The selected sensitive text must be absent after redaction.');
    assert.equal(extracted.includes('DOCUNEXA_UNAFFECTED_PAGE_7821'), true, 'The unmarked page content must remain.');
    await page.close();
  }

  // 10. Batch PDF Processing: run compression, splitting, and ordered merge through the interface.
  {
    const openBatch = async () => runOpenBeta('batch-pdf-processing');
    const downloadZip = async (page) => {
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.getByRole('button', { name: 'Download all files as a ZIP archive' }).click(),
      ]);
      return JSZip.loadAsync(await readFile(await download.path()));
    };

    // Compression: each selected input must produce a readable PDF preserving its text.
    {
      const page = await openBatch();
      await page.locator('input[type="file"]').setInputFiles([
        { name: 'batch-alpha.pdf', mimeType: 'application/pdf', buffer: await makePdf('BATCH_ALPHA_PAGE_1') },
        { name: 'batch-beta.pdf', mimeType: 'application/pdf', buffer: await makePdf('BATCH_BETA_PAGE_1') },
      ]);
      await page.getByRole('button', { name: 'Compress all PDFs' }).click();
      await page.getByRole('heading', { name: 'Batch processing complete' }).waitFor({ timeout: 30000 });
      await page.getByText(/Original: \d+ bytes; output: \d+ bytes; (reduced|grew) by \d+ bytes|remained the same size/).first().waitFor();
      const archive = await downloadZip(page);
      const pdfNames = Object.keys(archive.files).filter((name) => name.toLowerCase().endsWith('.pdf'));
      assert.equal(pdfNames.length, 2);
      const contents = [];
      for (const name of pdfNames) {
        const bytes = await archive.file(name).async('nodebuffer');
        const output = await PDFDocument.load(bytes);
        assert.equal(output.getPageCount(), 1);
        contents.push((await extractPdfText(bytes)).join(' '));
      }
      assert.ok(contents.some((value) => value.includes('BATCH_ALPHA_PAGE_1')));
      assert.ok(contents.some((value) => value.includes('BATCH_BETA_PAGE_1')));
      await page.close();
    }

    // Splitting: three pages split into page groups [2, 1], preserving each page's text.
    {
      const page = await openBatch();
      await page.locator('input[type="file"]').setInputFiles({
        name: 'batch-split.pdf',
        mimeType: 'application/pdf',
        buffer: await makePdf('SPLIT_PAGE_1', { pages: ['SPLIT_PAGE_1', 'SPLIT_PAGE_2', 'SPLIT_PAGE_3'] }),
      });
      await page.getByRole('button', { name: 'Split each PDF' }).click();
      await page.getByLabel('Pages per output PDF').fill('2');
      await page.getByRole('button', { name: 'Split all PDFs' }).click();
      await page.getByRole('heading', { name: 'Batch processing complete' }).waitFor({ timeout: 30000 });
      const archive = await downloadZip(page);
      const parts = Object.keys(archive.files).filter((name) => name.toLowerCase().endsWith('.pdf')).sort();
      assert.equal(parts.length, 2);
      const texts = [];
      const counts = [];
      for (const name of parts) {
        const bytes = await archive.file(name).async('nodebuffer');
        const output = await PDFDocument.load(bytes);
        counts.push(output.getPageCount());
        texts.push(...await extractPdfText(bytes));
      }
      assert.deepEqual(counts, [2, 1]);
      assert.deepEqual(texts, ['SPLIT_PAGE_1', 'SPLIT_PAGE_2', 'SPLIT_PAGE_3']);
      await page.close();
    }

    // Merge: selected input order and all source page content must be preserved.
    {
      const page = await openBatch();
      await page.locator('input[type="file"]').setInputFiles([
        { name: 'merge-first.pdf', mimeType: 'application/pdf', buffer: await makePdf('MERGE_INPUT_ONE') },
        { name: 'merge-second.pdf', mimeType: 'application/pdf', buffer: await makePdf('MERGE_INPUT_TWO', { pages: ['MERGE_INPUT_TWO_PAGE_1', 'MERGE_INPUT_TWO_PAGE_2'] }) },
      ]);
      await page.getByRole('button', { name: 'Merge all PDFs' }).click();
      await page.getByRole('button', { name: 'Merge PDFs' }).click();
      await page.getByRole('heading', { name: 'Batch processing complete' }).waitFor({ timeout: 30000 });
      const [download] = await Promise.all([
        page.waitForEvent('download'),
        page.locator('button[aria-label^="Download "]').first().click(),
      ]);
      const bytes = await readFile(await download.path());
      const merged = await PDFDocument.load(bytes);
      assert.equal(merged.getPageCount(), 3);
      assert.deepEqual(await extractPdfText(bytes), ['MERGE_INPUT_ONE', 'MERGE_INPUT_TWO_PAGE_1', 'MERGE_INPUT_TWO_PAGE_2']);
      await page.close();
    }
  }
  // 10. Repair PDF: the real route must report the secondary-parser check.
  {
    const page = await runOpenBeta('repair-pdf');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'repair-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('REPAIR_ROUTE_SENTINEL'),
    });
    await page.getByRole('button', { name: 'Repair PDF →' }).click();
    await page.getByRole('heading', { name: 'Diagnostic Result: Healthy' }).waitFor({ timeout: 20000 });
    await page.getByText(/Dual-parser verified/).waitFor();
    const diagnosticText = await page.locator('body').innerText();
    assert.match(diagnosticText, /PDF\.js independently opened all 1 page/);
    await page.close();
  }

  if (hasProBrowserSession) {
  // 11. Document Summarizer: verify the route surfaces blank/failed page coverage.
  {
    const page = await runOpenBeta('ai-summarizer');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'summary-coverage-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('', {
        pages: [
          'Executive overview sentinel. First page contains searchable source information.',
          '',
          'Final conclusion sentinel. Third page contains the final source information.',
        ],
      }),
    });
    await page.getByRole('button', { name: 'Document Summarizer →' }).click();
    await page.getByRole('heading', { name: 'Structured Document Overview' }).waitFor({ timeout: 20000 });
    await page.getByText('Extraction coverage', { exact: true }).waitFor();
    await page.getByText(/Text extracted from 2 of 3 pages; 1 page\(s\) had no text and 0 page\(s\) failed extraction/).waitFor();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download AI document summary as plain text' }).click(),
    ]);
    const summaryText = await readFile(await download.path(), 'utf8');
    assert.match(summaryText, /Executive overview sentinel|Final conclusion sentinel/i);
    await page.close();
  }

  } else {
    console.log('SKIP: Document Summarizer functional browser test requires a dedicated Pro/Admin storage state.');
  }

  // Hidden PDF translation routes are checked explicitly below and are not run as public Pro beta workflows.

  {
    const manualContext = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      reducedMotion: 'reduce',
      acceptDownloads: true,
    });
    await manualContext.addInitScript(() => {
      window.__docunexaPrintCalls = 0;
      window.print = () => { window.__docunexaPrintCalls += 1; };
    });
    const manualPage = await manualContext.newPage();
    const manualResponse = await manualPage.goto(baseUrl + '/manual', { waitUntil: 'domcontentloaded' });
    assert.equal(manualResponse?.status(), 200, 'Customer manual should load successfully');
    assert.equal(await manualPage.title(), 'User Manual — PDF Tools, Plans & Support | DocuNexa');
    const manualMain = manualPage.locator('main');
    await manualMain.waitFor({ state: 'visible' });
    assert.equal(await manualMain.locator('h1').innerText(), 'DocuNexa User Manual');
    assert.equal(await manualPage.locator('nav[aria-label="Breadcrumb"]').count(), 1);
    assert.equal(await manualPage.locator('nav[aria-label="Manual contents"]').count(), 1);
    assert.equal(await manualPage.locator('link[rel="canonical"]').getAttribute('href'), 'https://docunexa.pro.et/manual');

    const catalogue = manualPage.locator('#tool-catalogue');
    assert.equal(await catalogue.locator('article').count(), 41, 'Manual catalogue must include all 41 validated public tools');
    const manualSearch = manualPage.getByLabel('Search the public tool catalogue');
    await manualSearch.fill('PDF Unit Cutter');
    assert.match(await catalogue.innerText(), /1 of 41 tools/);
    const cutterCard = catalogue.locator('article').filter({ hasText: 'PDF Unit Cutter' });
    assert.equal(await cutterCard.count(), 1);
    assert.equal(await cutterCard.getByRole('link', { name: 'PDF Unit Cutter' }).getAttribute('href'), '/tools/pdf-unit-cutter');
    const stepsSummary = cutterCard.getByText('Steps, capabilities, and limitations');
    await stepsSummary.click();
    assert.equal(await stepsSummary.locator('xpath=..').getAttribute('open'), '');

    await manualSearch.fill('');
    assert.match(await catalogue.innerText(), /41 of 41 tools/);

    const [manualDownload] = await Promise.all([
      manualPage.waitForEvent('download', { timeout: 20000 }),
      manualPage.getByRole('link', { name: 'Download offline HTML' }).click(),
    ]);
    assert.equal(manualDownload.suggestedFilename(), 'DocuNexa-User-Manual.html');
    const standaloneHtml = await readFile(await manualDownload.path(), 'utf8');
    assert.match(standaloneHtml, /<html lang="en">/i);
    assert.match(standaloneHtml, /id="tool-search" type="search"/i);
    assert.match(standaloneHtml, /@media\s*print/i);
    assert.match(standaloneHtml, /PDF Unit Cutter/);
    assert.match(standaloneHtml, /application\/ld\+json/i);
    assert.ok(standaloneHtml.trimEnd().toLowerCase().endsWith('</html>'));

    await manualPage.getByRole('button', { name: 'Print manual' }).click();
    assert.equal(
      await manualPage.evaluate(() => window.__docunexaPrintCalls),
      1,
      'Print manual button must invoke the browser print action',
    );
    await manualPage.emulateMedia({ media: 'print' });
    assert.equal(
      await manualPage.locator('.manual-screen-only').first().evaluate((element) => getComputedStyle(element).display),
      'none',
      'Screen-only manual controls must be hidden in print mode',
    );
    assert.equal(
      await manualPage.locator('.manual-print-details').first().locator('div').first().evaluate((element) => getComputedStyle(element).display),
      'block',
      'Tool instructions and limitations must expand for print',
    );
    await manualContext.close();

    const manualMobileContext = await browser.newContext({
      viewport: { width: 390, height: 844 },
      reducedMotion: 'reduce',
    });
    const manualMobilePage = await manualMobileContext.newPage();
    const mobileManualResponse = await manualMobilePage.goto(baseUrl + '/manual', { waitUntil: 'domcontentloaded' });
    assert.equal(mobileManualResponse?.status(), 200);
    const manualMobileDimensions = await manualMobilePage.evaluate(() => ({
      viewportWidth: document.documentElement.clientWidth,
      documentWidth: document.documentElement.scrollWidth,
      mainWidth: document.querySelector('main')?.scrollWidth || 0,
      mainClientWidth: document.querySelector('main')?.clientWidth || 0,
    }));
    assert.ok(
      manualMobileDimensions.documentWidth <= manualMobileDimensions.viewportWidth + 1,
      'Manual must not overflow horizontally on mobile: ' + JSON.stringify(manualMobileDimensions),
    );
    assert.ok(
      manualMobileDimensions.mainWidth <= manualMobileDimensions.mainClientWidth + 1,
      'Manual main content must not overflow on mobile: ' + JSON.stringify(manualMobileDimensions),
    );
    assert.equal(await manualMobilePage.locator('#tool-catalogue article').count(), 41);
    await manualMobileContext.close();
  }

  console.log('PASS: 41-tool discovery, public Beta workspace visibility, server-rendered Pro/Admin guest gates, public processing workflows, Repair PDF, PDF/A failure path, metadata editing, AcroForm flattening, embedded-image export, redaction, batch processing, office conversions, page selections, OCR page limits, route responses, and mobile layout.');
  if (hasProBrowserSession) {
    console.log('PASS: Authenticated Pro/Admin browser workflows ran with the supplied dedicated storage state.');
  } else {
    console.log('SKIP: Authenticated Pro/Admin processing workflows were not run; hosted CI has no dedicated test-account session. Server-side entitlement rules and guest-denial behavior remain covered separately.');
  } 
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
