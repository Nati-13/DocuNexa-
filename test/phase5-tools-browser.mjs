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
  zip.file(
    'word/document.xml',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
      body + '</w:body></w:document>'
  );
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function makePptxBrowser(slideTexts) {
  const zip = new JSZip();
  zip.file(
    'ppt/presentation.xml',
    '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst>' +
      slideTexts.map((_, index) => '<p:sldId id="' + (256 + index) + '" r:id="rId' + (index + 1) + '"/>').join('') +
      '</p:sldIdLst></p:presentation>'
  );
  zip.file(
    'ppt/_rels/presentation.xml.rels',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      slideTexts.map((_, index) => '<Relationship Target="slides/slide' + (index + 1) + '.xml" Type="slide" Id="rId' + (index + 1) + '"/>').join('') +
      '</Relationships>'
  );
  slideTexts.forEach((text, index) => {
    zip.file(
      'ppt/slides/slide' + (index + 1) + '.xml',
      '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:p><a:r><a:t>' +
        text + '</a:t></a:r></a:p></p:sld>'
    );
  });
  return zip.generateAsync({ type: 'nodebuffer' });
}

async function makeXlsxBrowser(rows) {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet(rows), 'Browser Acceptance');
  return XLSX.write(workbook, { bookType: 'xlsx', type: 'buffer' });
}

async function extractPdfText(bytes) {
  const task = getDocument({ data: new Uint8Array(bytes), useSystemFonts: true, isEvalSupported: false });
  const doc = await task.promise;
  const pages = [];
  try {
    for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
      const page = await doc.getPage(pageNumber);
      const content = await page.getTextContent();
      pages.push((content.items || []).map((item) => item.str || '').join(' ').trim());
    }
  } finally {
    await doc.destroy();
  }
  return pages;
}
const server = spawn(process.execPath, [nextBin.pathname, 'start', '-p', String(port)], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://geohojaknkovgecxgroa.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'phase5-browser-smoke-anon-placeholder',
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY || 'phase5-browser-smoke-service-placeholder',
  },
  stdio: 'ignore',
});

let browser;
try {
  let ready = false;
  let lastError = null;
  for (let attempt = 0; attempt < 45; attempt++) {
    if (server.exitCode !== null) throw new Error('Next.js server exited early with code ' + server.exitCode);
    try {
      const response = await fetch(baseUrl);
      if (response.ok) { ready = true; break; }
      lastError = new Error('HTTP ' + response.status);
    } catch (error) { lastError = error; }
    await delay(1000);
  }
  assert.ok(ready, 'Production server did not become ready: ' + String(lastError));

  browser = await chromium.launch();

  const assertCount = async (locator, expected) => {
    for (let attempt = 0; attempt < 30; attempt++) {
      if (await locator.count() === expected) return;
      await delay(100);
    }
    assert.equal(await locator.count(), expected);
  };

  const openBetaIds = [
    'ai-humanizer',
    'ai-writing-detector',
    'chat-with-pdf',
    'secure-pdf-redaction',
    'pdf-metadata-editor',
    'flatten-pdf',
    'pdf-accessibility-checker',
    'extract-images-from-pdf',
  ];

  const proRestrictedBetaIds = new Set([
    'ai-summarizer',
    'pdf-to-markdown',
    'ai-humanizer',
    'ai-writing-detector',
    'chat-with-pdf',
    'pdf-accessibility-checker',
  ]);
  // Unvalidated translation routes remain hidden from the tool registry and are
  // verified by the discovery/SEO tests, not treated as public Pro/Beta tools.
  // A real Pro/Admin session is optional in hosted CI. Supply a dedicated,
  // short-lived test-account Playwright storage-state file to exercise these
  // protected workspaces; never mock the server-side entitlement decision.
  const proStorageStatePath = process.env.DOCUNEXA_PHASE5_PRO_STORAGE_STATE || '';
  const hasProBrowserSession = Boolean(proStorageStatePath);

  const exerciseDiscovery = async (path, searchSelector) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    const response = await page.goto(baseUrl + path, { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200, path + ' should load successfully');
    if (path === '/tools') assert.match(await page.title(), /PDF Tools Online — Split, Merge, Convert & Edit \| DocuNexa/);

    const grid = page.locator('[data-tool-discovery-grid="true"]');
    await grid.waitFor({ state: 'visible' });
    const availableLinks = grid.locator('[data-tool-status="available"]');
    const upcomingCards = grid.locator('[data-tool-status="coming-soon"]');
    const originalAvailableCount = await availableLinks.count();
    const originalUpcomingCount = await upcomingCards.count();
    assert.equal(originalAvailableCount, 41, 'All 41 validated public tools should be openable');
    assert.equal(originalUpcomingCount, 0, 'No listed tool may be a dead Coming Soon card');

    const liveHrefs = await availableLinks.evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('href')).filter(Boolean).sort()
    );
    assert.equal(new Set(liveHrefs).size, liveHrefs.length);

    for (const id of openBetaIds) {
      const card = grid.locator('[data-tool-id="' + id + '"]');
      assert.equal(await card.count(), 1, 'Open-beta tool ' + id + ' should appear exactly once');
      assert.equal(await card.getAttribute('href'), '/tools/' + id, id + ' must have its own route');
      assert.match(await card.innerText(), /Beta/i, id + ' should be visibly labelled Beta');
    }

    const batchTool = grid.locator('[data-tool-id="batch-pdf-processing"]');
    assert.equal(await batchTool.count(), 1, 'Batch PDF Processing should be a live tool');
    assert.equal(await batchTool.getAttribute('href'), '/tools/batch-pdf-processing');

    const search = page.locator(searchSelector);
    await search.fill('english amharic glossary');
    await assertCount(grid.locator('[data-tool-status="available"]'), 0);
    assert.equal(await grid.locator('[data-tool-status="coming-soon"]').count(), 0);
    assert.equal(await grid.locator('[data-tool-id="ai-pdf-translator"]').count(), 0, 'Unvalidated glossary translation must stay out of public search and discovery');

    await search.fill('Compare PDF');
    const compare = grid.locator('[data-tool-status="available"]').filter({ hasText: 'Compare PDF' });
    assert.equal(await compare.count(), 1);
    assert.match(await compare.getAttribute('href'), /^\/tools\//);

    await search.fill('');
    await page.getByRole('button', { name: 'PDF Security' }).click();
    assert.equal(await grid.locator('[data-tool-id="secure-pdf-redaction"]').count(), 1);
    assert.equal(await grid.locator('[data-tool-id="ai-pdf-translator"]').count(), 0);
    assert.equal(await grid.locator('[data-tool-id="secure-pdf-redaction"]').getAttribute('href'), '/tools/secure-pdf-redaction');

    await search.fill('no-such-docunexa-tool-123');
    const empty = grid.locator('[data-tool-discovery-empty="true"]');
    await empty.waitFor({ state: 'visible' });
    await empty.getByRole('button', { name: 'Reset filters' }).click();
    assert.equal(await grid.locator('[data-tool-discovery-empty="true"]').count(), 0);
    assert.equal(await grid.locator('[data-tool-status="available"]').count(), originalAvailableCount);
    assert.equal(await grid.locator('[data-tool-status="coming-soon"]').count(), 0);

    await page.close();
    await context.close();
    return liveHrefs;
  };

  const homeHrefs = await exerciseDiscovery('/', '#search-tools-input');
  const directoryHrefs = await exerciseDiscovery('/tools', '#tools-directory-search');
  assert.deepEqual(directoryHrefs, homeHrefs);

  const publicHeadingAuditPage = await browser.newPage();
  for (const path of ['/', '/how-it-works', '/legal', '/privacy-policy', '/security-policy']) {
    const response = await publicHeadingAuditPage.goto(baseUrl + path, { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200, path + ' must be publicly crawlable');
    await publicHeadingAuditPage.locator('main h1').first().waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(await publicHeadingAuditPage.locator('main h1').count(), 1, path + ' must render exactly one page-level H1');
    const description = await publicHeadingAuditPage.locator('meta[name="description"]').getAttribute('content');
    assert.ok(description && description.length >= 80 && description.length <= 155, path + ' meta description must be 80–155 characters');
    const headingLevels = await publicHeadingAuditPage.locator('main h1, main h2, main h3, main h4, main h5, main h6').evaluateAll((elements) =>
      elements.map((element) => Number(element.tagName.slice(1)))
    );
    const skippedHeadingLevels = headingLevels.flatMap((level, index) =>
      index > 0 && level > headingLevels[index - 1] + 1
        ? [{ previous: headingLevels[index - 1], current: level, index }]
        : []
    );
    assert.deepEqual(skippedHeadingLevels, [], path + ' must not skip heading levels');
  }
  await publicHeadingAuditPage.close();

  const mobileContext = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  for (const [path, searchSelector] of [['/', '#search-tools-input'], ['/tools', '#tools-directory-search']]) {
    const page = await mobileContext.newPage();
    const response = await page.goto(baseUrl + path, { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200);
    const grid = page.locator('[data-tool-discovery-grid="true"]');
    await grid.waitFor({ state: 'visible' });
    const dimensions = await grid.evaluate((element) => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }));
    assert.ok(dimensions.scrollWidth <= dimensions.clientWidth + 1, path + ' cards must not overflow horizontally on mobile');
    assert.ok(await page.locator(searchSelector).isVisible());
    await page.close();
  }
  await mobileContext.close();

  const routeUrls = [...new Set(homeHrefs)];
  const failedRoutes = [];
  for (const href of routeUrls) {
    const response = await fetch(baseUrl + href);
    if (!response.ok) failedRoutes.push({ href, status: response.status });
  }
  assert.deepEqual(failedRoutes, [], 'Every published live-tool route must return HTTP 200');

  for (const hiddenTranslationSlug of ['translate-pdf', 'ai-pdf-translator']) {
    const hiddenResponse = await fetch(baseUrl + '/tools/' + hiddenTranslationSlug);
    assert.equal(
      hiddenResponse.status,
      404,
      hiddenTranslationSlug + ' must remain unavailable until PDF translation output is validated'
    );
  }

  // Public Beta routes expose documentation. Intelligence-category tools
  // render a server-side Pro/Admin landing page to guests and do not mount the
  // interactive workspace. Other Beta tools mount their public workspace.
  const workspaceSelector =
    '[role="button"][aria-label*="Choose"], [role="button"][aria-label*="Select"], [role="button"][aria-label*="Drop"], textarea';
  const routeGateIds = [...new Set([...openBetaIds, ...proRestrictedBetaIds])];

  for (const id of routeGateIds) {
    const page = await browser.newPage();
    const isProRestricted = proRestrictedBetaIds.has(id);
    const accessPath = `/api/tools/${id}/access`;
    let accessRequestCount = 0;
    page.on('request', (request) => {
      if (new URL(request.url()).pathname === accessPath) accessRequestCount += 1;
    });

    if (!isProRestricted) {
      await page.route((url) => url.pathname === accessPath, async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            success: true,
            accessMode: 'public',
            requiresPro: false,
            requiresAuth: false,
            isAuthenticated: false,
            allowed: true,
            error: null,
          }),
        });
      });
    }

    const publicAccessResponsePromise = isProRestricted
      ? null
      : page.waitForResponse(
          (apiResponse) => new URL(apiResponse.url()).pathname === accessPath && apiResponse.status() === 200,
          { timeout: 10000 },
        );
    const response = await page.goto(baseUrl + '/tools/' + id, { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200, id + ' route must open');
    await page.locator('main h1').first().waitFor({ state: 'visible', timeout: 10000 });
    assert.equal(
      await page.locator('main h1').count(),
      1,
      id + ' must render exactly one page-level H1 for search and assistive-technology structure',
    );
    await page.waitForFunction(() => {
      const titleSuffixCount = document.title.split(' | DocuNexa').length - 1;
      const description = document.querySelector('meta[name="description"]')?.getAttribute('content') || '';
      return titleSuffixCount === 1 && description.length >= 80 && description.length <= 155;
    }, null, { timeout: 10000 });
    const renderedToolTitle = await page.title();
    assert.equal((renderedToolTitle.match(/ \| DocuNexa/g) || []).length, 1, id + ' title must contain one DocuNexa suffix');
    assert.ok(renderedToolTitle.length <= 70, id + ' title must be at most 70 characters');
    const renderedToolDescription = await page.locator('meta[name="description"]').getAttribute('content');
    assert.ok(renderedToolDescription && renderedToolDescription.length >= 80 && renderedToolDescription.length <= 155, id + ' meta description must be 80–155 characters');

    const workspaceControl = page.locator(workspaceSelector).first();
    if (isProRestricted) {
      await page.getByText(
        /Launching the interactive workspace requires a Pro plan or Admin test access/i,
      ).waitFor({ state: 'visible', timeout: 10000 });
      await page.getByRole('link', { name: 'Sign in' }).waitFor({ state: 'visible' });
      await page.getByRole('link', { name: 'Explore Pro access' }).waitFor({ state: 'visible' });
      assert.equal(
        await workspaceControl.count(),
        0,
        id + ' must keep its interactive workspace out of the guest-rendered page',
      );
      assert.equal(
        accessRequestCount,
        0,
        id + ' must be gated by the server layout before the client access endpoint is mounted',
      );
    } else {
      assert.ok(publicAccessResponsePromise, id + ' must register an access-response waiter before navigation');
      await publicAccessResponsePromise;
      assert.ok(accessRequestCount > 0, id + ' should resolve its public access policy');
      await workspaceControl.waitFor({ state: 'visible', timeout: 10000 });
    }

    await page.close();
  }

  // Functional open-beta smoke tests: each route must process a representative input.
  const makePdf = async (text, options = {}) => {
    const doc = await PDFDocument.create();
    doc.setTitle(options.title || 'DocuNexa Browser Acceptance');
    doc.setAuthor('Automated Browser Test');
    const pageTexts = options.pages || [text];
    let firstPage = null;
    const embeddedImage = options.imagePng ? await doc.embedPng(options.imagePng) : null;
    for (const pageText of pageTexts) {
      const page = doc.addPage([612, 792]);
      if (!firstPage) firstPage = page;
      page.drawText(pageText, { x: 48, y: 700, size: 14 });
      if (embeddedImage) page.drawImage(embeddedImage, { x: 90, y: 380, width: 180, height: 180 });
    }
    if (options.fillable && firstPage) {
      const form = doc.getForm();
      const field = form.createTextField('acceptance.testField');
      field.setText('Flatten this sample field');
      field.addToPage(firstPage, { x: 48, y: 640, width: 250, height: 28 });
      if (options.radio) {
        const contact = form.createRadioGroup('acceptance.contact');
        contact.addOptionToPage('Email', firstPage, { x: 48, y: 590, width: 90, height: 20 });
        contact.addOptionToPage('Phone', firstPage, { x: 150, y: 590, width: 90, height: 20 });
        contact.select('Email');
      }
    }
    return Buffer.from(await doc.save());
  };

  const runOpenBeta = async (id) => {
    const isProRestricted = proRestrictedBetaIds.has(id);
    assert.ok(
      !isProRestricted || proStorageStatePath,
      id + ' requires a dedicated authenticated Pro/Admin storage state; client API mocks cannot bypass the server-side gate.',
    );
    const page = await browser.newPage(
      isProRestricted && proStorageStatePath ? { storageState: proStorageStatePath } : {},
    );
    // Public tools use a deterministic access response. Pro/Admin tools still
    // require a real server-recognized test session from the supplied storage state.
    await page.route('**/api/tools/*/access', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          accessMode: 'public',
          requiresPro: isProRestricted,
          requiresAuth: false,
          isAuthenticated: true,
          allowed: true,
          error: null,
        }),
      });
    });
    await page.route('**/api/tools/**/verify-access', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ allowed: true }),
      });
    });
    const response = await page.goto(baseUrl + '/tools/' + id, { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200, id + ' should open');
    await page.locator('[role="button"][aria-label*="Choose"], [role="button"][aria-label*="Select"], [role="button"][aria-label*="Drop"], textarea').first().waitFor({ state: 'visible', timeout: 10000 });
    return page;
  };

  // Repair PDF: force the conservative recovery path with leading preamble bytes, then verify the output.
  {
    const page = await runOpenBeta('repair-pdf');
    const sourcePdf = await makePdf('DOCUNEXA_REPAIR_PREAMBLE_SENTINEL');
    const damagedInput = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf, 0x0d, 0x0a, 0x20, 0x09]), sourcePdf]);
    await page.locator('input[type="file"]').setInputFiles({
      name: 'repair-preamble-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: damagedInput,
    });
    await page.getByRole('button', { name: 'Repair PDF →' }).click();
    await page.getByRole('heading', { name: 'Diagnostic Result: Repaired' }).waitFor({ timeout: 30000 });
    await page.getByText(/Dual-parser verified/).waitFor();
    await page.getByText(/Trimming leading preamble\/BOM bytes/i).waitFor();
    const downloadButton = page.locator('button[aria-label^="Download "]').first();
    await downloadButton.waitFor({ state: 'visible', timeout: 15000 });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      downloadButton.click(),
    ]);
    const bytes = await readFile(await download.path());
    const repaired = await PDFDocument.load(bytes);
    assert.equal(repaired.getPageCount(), 1);
    assert.match((await extractPdfText(bytes)).join(' '), /DOCUNEXA_REPAIR_PREAMBLE_SENTINEL/);
    await page.close();
  }

  // OCR PDF: generate an actual scanned image in-browser and exercise the real Tesseract worker.
  // This deliberately downloads only the public language model; no document content is sent to a server.
  {
    const page = await runOpenBeta('ocr-pdf');
    const ocrDiagnostics = {
      pageErrors: [],
      consoleErrors: [],
      dialogs: [],
      failedRequests: [],
      ocrResponses: [],
    };
    page.on('pageerror', (error) => ocrDiagnostics.pageErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') ocrDiagnostics.consoleErrors.push(message.text());
    });
    page.on('dialog', async (dialog) => {
      ocrDiagnostics.dialogs.push(dialog.message());
      await dialog.dismiss();
    });
    page.on('requestfailed', (request) => {
      if (/tesseract|\/ocr\/|traineddata/i.test(request.url())) {
        ocrDiagnostics.failedRequests.push({
          url: request.url(),
          error: request.failure()?.errorText || 'unknown request failure',
        });
      }
    });
    page.on('response', (response) => {
      if (/tesseract|\/ocr\/|traineddata/i.test(response.url())) {
        ocrDiagnostics.ocrResponses.push({ url: response.url(), status: response.status() });
      }
    });

    const workerAsset = await page.request.get(baseUrl + '/ocr/worker.min.js');
    assert.equal(workerAsset.status(), 200, 'Tesseract worker must be served locally');
    const coreAsset = await page.request.get(baseUrl + '/ocr/core/tesseract-core-lstm.wasm.js');
    assert.equal(coreAsset.status(), 200, 'Tesseract LSTM core loader must be served locally');
    const wasmAsset = await page.request.get(baseUrl + '/ocr/core/tesseract-core-lstm.wasm');
    assert.equal(wasmAsset.status(), 200, 'Tesseract LSTM WebAssembly binary must be served locally');

    const imageDataUrl = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      // Keep the 2x OCR render under the production 4,096px per-side canvas
      // safety limit while preserving the original fixture's text proportions.
      canvas.width = 1920;
      canvas.height = 416;
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Could not create OCR acceptance fixture canvas.');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.fillStyle = '#111111';
      context.font = 'bold 90px Arial';
      context.textBaseline = 'middle';
      context.fillText('DOCUNEXA OCR SENTINEL 7821', 72, 208);
      return canvas.toDataURL('image/png');
    });
    const imageBuffer = Buffer.from(imageDataUrl.split(',')[1], 'base64');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'scanned-ocr-acceptance.png',
      mimeType: 'image/png',
      buffer: imageBuffer,
    });
    await page.getByRole('button', { name: 'OCR PDF →' }).click();
    try {
      await page.getByRole('heading', {
        name: /Searchable OCR PDF & Transcript Ready|OCR PDF & UTF-8 Transcript Ready/,
      }).waitFor({ timeout: 120000 });
    } catch (cause) {
      const progressStatus = await page.locator('h4[aria-live="polite"]').allTextContents().catch(() => []);
      throw new Error(
        'OCR did not produce a transcript/searchable PDF. Latest progress: ' +
        JSON.stringify(progressStatus) +
        '; dialogs: ' + JSON.stringify(ocrDiagnostics.dialogs) +
        '; page errors: ' + JSON.stringify(ocrDiagnostics.pageErrors) +
        '; console errors: ' + JSON.stringify(ocrDiagnostics.consoleErrors) +
        '; failed OCR requests: ' + JSON.stringify(ocrDiagnostics.failedRequests) +
        '; OCR responses: ' + JSON.stringify(ocrDiagnostics.ocrResponses) +
        '; original error: ' + (cause instanceof Error ? cause.message : String(cause))
      );
    }
    assert.ok(await page.getByText(/characters recognized/).count());
    const [transcriptDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 20000 }),
      page.getByRole('button', { name: 'Download OCR transcript as a text file' }).click(),
    ]);
    const transcript = await readFile(await transcriptDownload.path(), 'utf8');
    assert.match(transcript.replace(/\s+/g, ' '), /DOCUNEXA\s+OCR\s+SENTINEL/i);
    const pdfButton = page.locator('button[aria-label^="Download OCR PDF"]');
    assert.match(
      await pdfButton.getAttribute('aria-label') || '',
      /full searchability: verified/i,
      'OCR must report the PDF text layer as independently verified before offering the searchable-PDF label.'
    );
    const [pdfDownload] = await Promise.all([
      page.waitForEvent('download', { timeout: 20000 }),
      pdfButton.click(),
    ]);
    const ocrBytes = await readFile(await pdfDownload.path());
    const ocrPdf = await PDFDocument.load(ocrBytes);
    assert.equal(ocrPdf.getPageCount(), 1);
    const recognizedText = (await extractPdfText(ocrBytes)).join(' ');
    assert.match(recognizedText, /DOCUNEXA OCR SENTINEL/i);
    await page.close();
  }

  // PDF Unit Cutter: exercise its own real scanned-document OCR path in Chromium.
  // This is a deterministic synthetic scan, not a substitute for the supplied full-size textbook.
  {
    const page = await browser.newPage();
    const diagnostics = {
      pageErrors: [],
      consoleErrors: [],
      dialogs: [],
      failedRequests: [],
      ocrResponses: [],
    };
    page.on('pageerror', (error) => diagnostics.pageErrors.push(error.message));
    page.on('console', (message) => {
      if (message.type() === 'error') diagnostics.consoleErrors.push(message.text());
    });
    page.on('dialog', async (dialog) => {
      diagnostics.dialogs.push(dialog.message());
      await dialog.dismiss();
    });
    page.on('requestfailed', (request) => {
      if (/tesseract|\/ocr\/|traineddata/i.test(request.url())) {
        diagnostics.failedRequests.push({
          url: request.url(),
          error: request.failure()?.errorText || 'unknown request failure',
        });
      }
    });
    page.on('response', (response) => {
      if (/tesseract|\/ocr\/|traineddata/i.test(response.url())) {
        diagnostics.ocrResponses.push({ url: response.url(), status: response.status() });
      }
    });
    await page.route('**/api/tools/pdf-unit-cutter/access', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          success: true,
          accessMode: 'public',
          requiresPro: false,
          requiresAuth: false,
          isAuthenticated: false,
          allowed: true,
          error: null,
        }),
      });
    });
    await page.route('**/api/tools/pdf-unit-cutter/verify-access', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ allowed: true }),
      });
    });

    const response = await page.goto(baseUrl + '/tools/pdf-unit-cutter', { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200, 'PDF Unit Cutter route must open');
    // Respect the site's default-deny optional-cookie banner so it cannot cover
    // the test controls later in the workflow. Wait for client hydration before
    // deciding whether consent is already stored or the banner needs a choice.
    const cookieBanner = page.getByRole('region', { name: 'Cookie consent banner' });
    const rejectOptionalCookies = page.getByRole('button', { name: 'Reject Non-Essential' });
    try {
      await rejectOptionalCookies.waitFor({ state: 'visible', timeout: 10000 });
      await rejectOptionalCookies.click();
      await cookieBanner.waitFor({ state: 'hidden', timeout: 10000 });
    } catch (cause) {
      if (await cookieBanner.isVisible().catch(() => false)) {
        throw new Error(
          'Cookie-consent banner is still covering the Unit Cutter workflow after the privacy choice. ' +
          (cause instanceof Error ? cause.message : String(cause))
        );
      }
      // No banner means the browser context already has a saved consent choice.
    }
    // The project-import JSON input precedes the PDF upload input on this page.
    // Select the PDF input by its accept contract rather than taking the first file input.
    const fileInput = page.locator('input[type="file"][accept=".pdf,application/pdf"]');
    await fileInput.waitFor({ state: 'attached', timeout: 10000 });

    const pageSpecs = [
      { heading: 'UNIT 1: FOUNDATIONS', lines: ['AT THE END OF THIS UNIT', 'LEARNERS ARE EXPECTED TO', 'Identify and explain the main foundations.'] },
      { heading: 'BODY PAGE', lines: ['This page contains ordinary textbook paragraphs.', 'Learners practise the foundations introduced above.'] },
      { heading: 'PRACTICE PAGE', lines: ['This page contains review material and worked examples.'] },
      { heading: 'UNIT 2: READING', lines: ['AT THE END OF THIS UNIT', 'LEARNERS ARE EXPECTED TO', 'Read and interpret a range of short passages.'] },
      { heading: 'BODY PAGE', lines: ['This page contains ordinary reading passages.', 'Learners practise identifying the main idea.'] },
      { heading: 'PRACTICE PAGE', lines: ['This page contains comprehension practice.'] },
      { heading: 'UNIT 3: WRITING', lines: ['AT THE END OF THIS UNIT', 'LEARNERS ARE EXPECTED TO', 'Write clear paragraphs for different purposes.'] },
      { heading: 'BODY PAGE', lines: ['This page contains ordinary writing lessons.', 'Learners practise organizing ideas into paragraphs.'] },
      { heading: 'PRACTICE PAGE', lines: ['This page contains writing exercises and review material.'] },
    ];
    const scannedDoc = await PDFDocument.create();
    scannedDoc.setTitle('DocuNexa PDF Unit Cutter scanned OCR acceptance');
    scannedDoc.setAuthor('Automated browser regression');
    for (const spec of pageSpecs) {
      const pngDataUrl = await page.evaluate((value) => {
        const canvas = document.createElement('canvas');
        canvas.width = 1224;
        canvas.height = 1584;
        const context = canvas.getContext('2d');
        if (!context) throw new Error('Could not create scanned Unit Cutter fixture canvas.');
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.fillStyle = '#111111';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.font = 'bold 76px Arial';
        context.fillText(value.heading, canvas.width / 2, 310, 1120);
        context.font = 'bold 43px Arial';
        value.lines.forEach((line, index) => {
          context.fillText(line, canvas.width / 2, 475 + index * 92, 1120);
        });
        return canvas.toDataURL('image/png');
      }, spec);
      const pngBytes = Buffer.from(pngDataUrl.slice(pngDataUrl.indexOf(',') + 1), 'base64');
      const image = await scannedDoc.embedPng(pngBytes);
      const pdfPage = scannedDoc.addPage([612, 792]);
      pdfPage.drawImage(image, { x: 0, y: 0, width: 612, height: 792 });
    }
    const scannedPdfBytes = Buffer.from(await scannedDoc.save());
    await fileInput.setInputFiles({
      name: 'unit-cutter-english-scanned-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: scannedPdfBytes,
    });
    try {
      await page.getByText(/Loaded in/).waitFor({ state: 'visible', timeout: 30000 });
    } catch (cause) {
      throw new Error(
        'PDF Unit Cutter did not finish loading the generated scan. Dialogs: ' + JSON.stringify(diagnostics.dialogs) +
        '; page errors: ' + JSON.stringify(diagnostics.pageErrors) +
        '; console errors: ' + JSON.stringify(diagnostics.consoleErrors) +
        '; original error: ' + (cause instanceof Error ? cause.message : String(cause))
      );
    }
    await page.getByRole('button', { name: 'Analyze & Detect Units' }).click();

    try {
      await page.getByText(/^Elapsed /).waitFor({ state: 'visible', timeout: 30000 });
      await page.getByText(/OCR and unit detection completed in/i).waitFor({ state: 'visible', timeout: 180000 });
    } catch (cause) {
      throw new Error(
        'PDF Unit Cutter browser OCR did not complete. Dialogs: ' + JSON.stringify(diagnostics.dialogs) +
        '; page errors: ' + JSON.stringify(diagnostics.pageErrors) +
        '; console errors: ' + JSON.stringify(diagnostics.consoleErrors) +
        '; failed OCR requests: ' + JSON.stringify(diagnostics.failedRequests) +
        '; OCR responses: ' + JSON.stringify(diagnostics.ocrResponses) +
        '; original error: ' + (cause instanceof Error ? cause.message : String(cause))
      );
    }

    const detectedRows = page.locator('table tbody tr');
    await detectedRows.first().waitFor({ state: 'visible', timeout: 15000 });
    const observedParts = await detectedRows.evaluateAll((rows) => rows.map((row) => {
      const numberInputs = Array.from(row.querySelectorAll('input[type="number"]'));
      const titleInput = row.querySelector('input[type="text"]');
      return {
        start: Number(numberInputs[0]?.value),
        end: Number(numberInputs[1]?.value),
        title: titleInput?.value || '',
      };
    }));
    assert.deepEqual(
      observedParts.map((part) => [part.start, part.end]),
      [[1, 3], [4, 6], [7, 9]],
      'Real browser OCR must detect the three physical unit ranges exactly.'
    );
    assert.match(observedParts[0].title, /FOUNDATIONS/i);
    assert.match(observedParts[1].title, /READING/i);
    assert.match(observedParts[2].title, /WRITING/i);

    const confirmBoundaries = page.getByRole('button', { name: /Approve & Confirm Displayed Page Boundaries/ });
    if (await confirmBoundaries.count()) await confirmBoundaries.click();
    await page.getByRole('button', { name: 'CUT PDF' }).click();
    await page.getByRole('button', { name: /Confirm and Cut/ }).click();
    await page.getByRole('heading', { name: 'PDF Splitting Completed!' }).waitFor({ state: 'visible', timeout: 30000 });

    const firstPartDownload = page.locator('button[aria-label^="Download "]').first();
    await firstPartDownload.waitFor({ state: 'visible', timeout: 15000 });
    const [firstPartFile] = await Promise.all([
      page.waitForEvent('download', { timeout: 20000 }),
      firstPartDownload.click(),
    ]);
    const firstPartBytes = await readFile(await firstPartFile.path());
    const firstPartPdf = await PDFDocument.load(firstPartBytes);
    assert.equal(firstPartPdf.getPageCount(), 3, 'The first OCR-detected unit export must contain its three physical pages.');
    await page.close();
  }

  // PDF/A active component: a candidate that fails structural preflight
  // must never appear as a downloadable archival conversion.
  {
    const page = await runOpenBeta('pdf-to-pdfa');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'pdfa-unembedded-font-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('PDF/A preflight must reject unembedded standard fonts'),
    });
    await page.getByRole('button', { name: 'Prepare PDF/A-2b & Run Preflight' }).click();
    await page.getByText(/PDF\/A-2b preflight did not pass/i).waitFor({ timeout: 20000 });
    assert.equal(
      await page.locator('button[aria-label^="Download "]').count(),
      0,
      'A failed PDF/A preflight must not expose a candidate download.'
    );
    await page.close();
  }

  // 1. Metadata editor: download and reopen the output, then verify actual PDF properties.
  {
    const page = await runOpenBeta('pdf-metadata-editor');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'metadata-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('Metadata editor acceptance document'),
    });
    await page.getByLabel('Title').fill('Metadata Edited by DocuNexa');
    await page.getByLabel('Author').fill('Acceptance Test Author');
    await page.getByRole('button', { name: 'Save metadata to a new PDF' }).click();
    await page.getByRole('heading', { name: 'PDF metadata updated' }).waitFor({ timeout: 15000 });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('button[aria-label^="Download "]').first().click(),
    ]);
    const output = await PDFDocument.load(await readFile(await download.path()));
    assert.equal(output.getTitle(), 'Metadata Edited by DocuNexa');
    assert.equal(output.getAuthor(), 'Acceptance Test Author');
    await page.close();
  }

  // 2. PDF Forms: edit a real AcroForm radio group and verify the selected value in the downloaded PDF.
  {
    const page = await runOpenBeta('pdf-forms');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'radio-form-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('PDF Forms radio acceptance', { fillable: true, radio: true }),
    });
    await page.getByRole('radio', { name: 'Phone' }).last().check();
    await page.getByRole('button', { name: 'Export Completed PDF Form' }).click();
    try {
      await page.getByRole('heading', { name: 'Form Filled Successfully!' }).waitFor({ timeout: 20000 });
    } catch {
      const visibleState = await page.locator('body').innerText();
      throw new Error('PDF Forms export did not complete. Visible page state: ' + visibleState.slice(-1800));
    }
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('button[aria-label^="Download "]').first().click(),
    ]);
    const bytes = await readFile(await download.path());
    const output = await PDFDocument.load(bytes);
    assert.equal(output.getForm().getRadioGroup('acceptance.contact').getSelected(), 'Phone');
    await page.close();
  }

  // 3. Flatten PDF: exported output must not retain interactive AcroForm fields.
  {
    const page = await runOpenBeta('flatten-pdf');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'fillable-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('Flattening acceptance document', { fillable: true }),
    });
    await page.getByRole('button', { name: 'Flatten form fields' }).click();
    await page.getByRole('heading', { name: 'Form fields flattened' }).waitFor({ timeout: 15000 });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('button[aria-label^="Download "]').first().click(),
    ]);
    const bytes = await readFile(await download.path());
    const flattened = await PDFDocument.load(bytes);
    assert.equal(flattened.getForm().getFields().length, 0, 'Flattened PDF must not retain interactive AcroForm fields.');
    assert.equal(flattened.getPageCount(), 1);
    const flattenedText = (await extractPdfText(bytes)).join(' ');
    assert.match(flattenedText, /Flatten this sample field/, 'Flattened field appearance should remain visible in the page content.');
    await page.close();
  }

  if (hasProBrowserSession) {
  // 3. Accessibility checker: the downloaded report must classify an untagged PDF for review.
  {
    const page = await runOpenBeta('pdf-accessibility-checker');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'accessibility-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('Accessibility acceptance document'),
    });
    await page.getByRole('button', { name: 'Run accessibility checks' }).click();
    await page.getByText('Document title', { exact: true }).waitFor({ timeout: 15000 });
    await page.getByText('Tagged structure', { exact: true }).waitFor();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('link', { name: 'Download review report' }).click(),
    ]);
    const report = await readFile(await download.path(), 'utf8');
    assert.match(report, /not a PDF\/UA or WCAG conformance certification/i);
    assert.match(report, /REVIEW — Tagged structure: 0 of 1 pages exposed a structure tree/);
    await page.close();
  }

  } else {
    console.log('SKIP: PDF Accessibility Checker functional browser test requires a dedicated Pro/Admin storage state.');
  }

  // 4. Extract Images: embed a genuine raster object and inspect the resulting PNG ZIP.
  {
    const page = await runOpenBeta('extract-images-from-pdf');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'embedded-image-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('Document with an embedded image on page one', {
        pages: ['Document with an embedded image on page one.', 'The same embedded image object is also used on page two.'],
        imagePng: makeTestPng(),
      }),
    });
    await page.getByRole('button', { name: 'Extract embedded images' }).click();
    try {
      await page.getByRole('heading', { name: 'Embedded images extracted' }).waitFor({ timeout: 20000 });
    } catch {
      const visibleError = await page.getByRole('alert').allInnerTexts();
      const visibleWorkspace = await page.locator('main').innerText().catch(() => '');
      throw new Error(
        'Extract Images from PDF failed to reach a result state. Workspace alert: ' +
        (visibleError.join(' | ') || '(no role=alert message)') +
        '. Main content: ' + visibleWorkspace.slice(0, 1800)
      );
    }
    await page.getByText(/embedded raster image\(s\) extracted as PNG/).waitFor();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.locator('button[aria-label^="Download "]').first().click(),
    ]);
    const archive = await JSZip.loadAsync(await readFile(await download.path()));
    const pngNames = Object.keys(archive.files).filter((name) => name.toLowerCase().endsWith('.png'));
    assert.equal(pngNames.length, 2, 'A raster image painted on two separate pages should be exported once for each source page.');
    assert.deepEqual(pngNames.sort(), ['page-001-image-001.png', 'page-002-image-001.png']);
    for (const name of pngNames) {
      const png = await archive.file(name).async('nodebuffer');
      assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
      assert.equal(png.readUInt32BE(16), 2, 'Extracted image width should match the embedded object.');
      assert.equal(png.readUInt32BE(20), 2, 'Extracted image height should match the embedded object.');
    }
    await page.close();

    // Negative path uses a fresh workspace so it tests image detection independently of the result reset control.
    const textOnlyPage = await runOpenBeta('extract-images-from-pdf');
    await textOnlyPage.locator('input[type="file"]').setInputFiles({
      name: 'text-only-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('This PDF contains text but no embedded raster images.'),
    });
    await textOnlyPage.getByRole('button', { name: 'Extract embedded images' }).click();
    await textOnlyPage.getByText(/No embedded raster images were found in this PDF/).waitFor({ timeout: 15000 });
    await textOnlyPage.close();
  }

  if (hasProBrowserSession) {
  // 5. Search Inside PDF: find a page-two passage and reject unrelated/stopword-only queries.
  {
    const page = await runOpenBeta('chat-with-pdf');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'search-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('First page contains a hydrology overview.', {
        pages: [
          'First page contains a hydrology overview.',
          'The reference token DOCUNEXA_CHAT_REFERENCE_7821 appears on the second page.',
        ],
      }),
    });
    const query = page.getByPlaceholder('Search for a name, topic, or phrase in the PDF…');
    await query.waitFor({ timeout: 15000 });
    await query.fill('DOCUNEXA_CHAT_REFERENCE_7821');
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByText(/DOCUNEXA_CHAT_REFERENCE_7821/).waitFor({ timeout: 10000 });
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

  if (hasProBrowserSession) {
  // 6. Glossary translator: validate occurrence/page counts and the downloadable TXT result.
  {
    const page = await runOpenBeta('ai-pdf-translator');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'translation-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('The chapter summary includes a lesson and a question.', {
        pages: [
          'The chapter summary includes a lesson and a question.',
          'Astronomy and telescope observations are discussed here.',
        ],
      }),
    });
    await page.getByRole('button', { name: 'Translate to Amharic' }).click();
    await page.getByText('Glossary substitutions applied — review every page marker').waitFor({ timeout: 15000 });
    await page.getByText(/Pages with glossary replacements: 1/).waitFor();
    await page.getByText(/Matched term occurrences: 4/).waitFor();
    const output = page.locator('pre');
    await output.waitFor({ state: 'visible' });
    assert.match(await output.innerText(), /ምዕራፍ|ማጠቃለያ|ትምህርት|ጥያቄ/);
    await page.getByText(/1 inspected page\(s\) had no supported glossary replacements/).waitFor();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Download glossary review (.txt)' }).click(),
    ]);
    const translatedText = await readFile(await download.path(), 'utf8');
    assert.match(translatedText, /ምዕራፍ|ማጠቃለያ|ትምህርት|ጥያቄ/);
    await page.close();
  }

  } else {
    console.log('SKIP: English–Amharic Glossary Translator functional browser test requires a dedicated Pro/Admin storage state.');
  }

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

  if (hasProBrowserSession) {
  // 12. Generic Translate PDF: confirm terminology substitutions and untouched text are explicit.
  {
    const page = await runOpenBeta('translate-pdf');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'generic-translation-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('', {
        pages: [
          'The chapter summary includes a lesson and a question.',
          'Astronomy telescope observations remain outside the glossary.',
        ],
      }),
    });
    // The generic tool only renders its configuration once a PDF is selected.
    // Keep the strict supported-language assertion, but check it after the upload.
    const languageOptions = page.locator('select option');
    await languageOptions.first().waitFor({ state: 'attached' });
    assert.equal(await languageOptions.count(), 1, 'Only the implemented local glossary language should be selectable.');
    assert.match(await languageOptions.first().innerText(), /Amharic/);
    await page.getByRole('button', { name: 'Translate PDF →' }).click();
    await page.getByRole('heading', { name: 'Glossary-Based Text Review (amh)' }).waitFor({ timeout: 20000 });
    const output = page.locator('textarea[readonly]');
    await output.waitFor({ state: 'visible' });
    const reviewText = await output.inputValue();
    assert.match(reviewText, /NOT TRANSLATED/);
    assert.match(reviewText, /Astronomy telescope observations remain outside the glossary/);
    assert.match(reviewText, /ምዕራፍ|ማጠቃለያ|ትምህርት|ጥያቄ/);
    await page.getByText(/not full-sentence machine translation/i).waitFor();
    await page.close();
  }

  } else {
    console.log('SKIP: Translate PDF functional browser test requires a dedicated Pro/Admin storage state.');
  }

  if (hasProBrowserSession) {
  // Generic Translate PDF: a no-match result must keep the source text visible and downloadable.
  {
    const page = await runOpenBeta('translate-pdf');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'generic-translation-no-match.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('', { pages: ['Cobalt artifact phrase remains exactly as written.'] }),
    });
    await page.getByRole('button', { name: 'Translate PDF →' }).click();
    await page.getByRole('heading', { name: 'Glossary-Based Text Review (amh)' }).waitFor({ timeout: 20000 });
    const output = page.locator('textarea[readonly]');
    await output.waitFor({ state: 'visible' });
    const review = await output.inputValue();
    assert.match(review, /NOT TRANSLATED/);
    assert.match(review, /Cobalt artifact phrase remains exactly as written/);
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: /Download glossary text review for amh/ }).click(),
    ]);
    const downloadedText = await readFile(await download.path(), 'utf8');
    assert.match(downloadedText, /Cobalt artifact phrase remains exactly as written/);
    await page.close();
  }

  } else {
    console.log('SKIP: Translate PDF no-match browser test requires a dedicated Pro/Admin storage state.');
  }

  // 13. Word to PDF: run the published route and inspect the downloaded PDF text.
  {
    const page = await runOpenBeta('word-to-pdf');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'word-route-acceptance.docx',
      mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer: await makeDocxBrowser([
        'WORD_ROUTE_HEADING_SENTINEL',
        'Word conversion must preserve this paragraph in the generated PDF.',
        'WORD_ROUTE_FINAL_SENTINEL',
      ]),
    });
    await page.getByRole('button', { name: 'Word to PDF →' }).click();
    const downloadButton = page.locator('button[aria-label^="Download "]').first();
    try {
      await downloadButton.waitFor({ state: 'visible', timeout: 20000 });
    } catch (cause) {
      const alerts = await page.getByRole('alert').allInnerTexts().catch(() => []);
      const visibleWorkspace = await page.locator('main').innerText().catch(() => '');
      throw new Error(
        'Edit PDF did not reach its downloadable result state. Alerts: ' +
        JSON.stringify(alerts) + '. Workspace: ' + visibleWorkspace.slice(-2400) +
        '. Original wait: ' + (cause instanceof Error ? cause.message : String(cause))
      );
    }
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      downloadButton.click(),
    ]);
    const bytes = await readFile(await download.path());
    const extracted = (await extractPdfText(bytes)).join(' ');
    assert.match(extracted, /WORD_ROUTE_HEADING_SENTINEL/);
    assert.match(extracted, /Word conversion must preserve this paragraph/);
    assert.match(extracted, /WORD_ROUTE_FINAL_SENTINEL/);
    await page.close();
  }

  // 14. PowerPoint to PDF: download and inspect text from each presentation slide.
  {
    const page = await runOpenBeta('powerpoint-to-pdf');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'powerpoint-route-acceptance.pptx',
      mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      buffer: await makePptxBrowser([
        'PPT_ROUTE_FIRST_SLIDE_SENTINEL',
        'PPT_ROUTE_SECOND_SLIDE_SENTINEL',
      ]),
    });
    await page.getByRole('button', { name: 'PowerPoint to PDF →' }).click();
    const downloadButton = page.locator('button[aria-label^="Download "]').first();
    await downloadButton.waitFor({ state: 'visible', timeout: 20000 });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      downloadButton.click(),
    ]);
    const bytes = await readFile(await download.path());
    const extracted = await extractPdfText(bytes);
    assert.equal(extracted.length, 2);
    assert.match(extracted[0], /PPT_ROUTE_FIRST_SLIDE_SENTINEL/);
    assert.match(extracted[1], /PPT_ROUTE_SECOND_SLIDE_SENTINEL/);
    await page.close();
  }

  // PDF to PowerPoint: exercise the browser-only canvas renderer and inspect the real PPTX package.
  {
    const page = await runOpenBeta('pdf-to-powerpoint');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'pdf-to-powerpoint-browser-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('', {
        pages: [
          'PDF_TO_PPTX_PAGE_ONE_SENTINEL',
          'PDF_TO_PPTX_PAGE_TWO_SENTINEL',
        ],
      }),
    });
    await page.getByRole('button', { name: 'PDF to PowerPoint →' }).click();
    const downloadButton = page.locator('button[aria-label^="Download "]').first();
    await downloadButton.waitFor({ state: 'visible', timeout: 25000 });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      downloadButton.click(),
    ]);
    const archive = await JSZip.loadAsync(await readFile(await download.path()));
    assert.ok(archive.file('ppt/presentation.xml'), 'PPTX must contain a presentation manifest.');
    const slideFiles = Object.keys(archive.files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name))
      .sort();
    assert.equal(slideFiles.length, 2, 'One visual slide must be created for each selected PDF page.');
    assert.ok(
      Object.keys(archive.files).some((name) => /^ppt\/media\//i.test(name)),
      'PDF page artwork must be embedded in the PPTX package.'
    );
    await page.close();
  }

  // PDF to PowerPoint custom page selection: only the requested page should become a slide.
  {
    const page = await runOpenBeta('pdf-to-powerpoint');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'pdf-to-powerpoint-page-selection.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('', {
        pages: [
          'PDF_TO_PPTX_SELECTION_PAGE_ONE',
          'PDF_TO_PPTX_SELECTION_PAGE_TWO',
          'PDF_TO_PPTX_SELECTION_PAGE_THREE',
        ],
      }),
    });
    const pageSelectionInput = page.getByPlaceholder("e.g. 1, 3-5 or 'all'");
    await pageSelectionInput.fill('2');
    await page.getByText('3 pages', { exact: false }).first().waitFor({ state: 'visible', timeout: 20000 });
    await page.waitForFunction(() => {
      const button = Array.from(document.querySelectorAll('button'))
        .find((candidate) => candidate.textContent?.includes('PDF to PowerPoint'));
      return Boolean(button && !button.disabled);
    }, null, { timeout: 20000 });
    await page.getByRole('button', { name: 'PDF to PowerPoint →' }).click();
    const downloadButton = page.locator('button[aria-label^="Download "]').first();
    await downloadButton.waitFor({ state: 'visible', timeout: 25000 });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      downloadButton.click(),
    ]);
    const archive = await JSZip.loadAsync(await readFile(await download.path()));
    const slideFiles = Object.keys(archive.files)
      .filter((name) => /^ppt\/slides\/slide\d+\.xml$/i.test(name));
    assert.equal(slideFiles.length, 1, 'Selecting page 2 must produce exactly one PowerPoint slide.');
    await page.close();
  }

  // 15. Excel to PDF: verify cells beyond the first horizontal column group survive.
  {
    const page = await runOpenBeta('excel-to-pdf');
    const headers = Array.from({ length: 10 }, (_, index) => 'BROWSER_HEADER_' + (index + 1));
    const values = Array.from({ length: 10 }, (_, index) => 'BROWSER_VALUE_' + (index + 1));
    values[9] = 'BROWSER_LAST_COLUMN_SENTINEL';
    await page.locator('input[type="file"]').setInputFiles({
      name: 'excel-route-acceptance.xlsx',
      mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      buffer: await makeXlsxBrowser([headers, values]),
    });
    await page.getByRole('button', { name: 'Excel to PDF →' }).click();
    const downloadButton = page.locator('button[aria-label^="Download "]').first();
    await downloadButton.waitFor({ state: 'visible', timeout: 20000 });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      downloadButton.click(),
    ]);
    const bytes = await readFile(await download.path());
    const extracted = (await extractPdfText(bytes)).join(' ').replace(/\s+/g, '');
    for (const token of headers) assert.ok(extracted.includes(token), 'Excel output lost header ' + token);
    for (const token of values) assert.ok(extracted.includes(token), 'Excel output lost cell ' + token);
    await page.close();
  }

  // 16. Text Annotation Stamp: select page 2, stamp only that page, and inspect the download.
  {
    const page = await runOpenBeta('edit-pdf');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'edit-stamp-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('', {
        pages: [
          'EDIT_STAMP_SOURCE_PAGE_ONE',
          'EDIT_STAMP_SOURCE_PAGE_TWO',
          'EDIT_STAMP_SOURCE_PAGE_THREE',
        ],
      }),
    });
    const pageNumberInput = page.locator('input[type="number"]').first();
    await pageNumberInput.waitFor({ state: 'visible', timeout: 15000 });
    await pageNumberInput.fill('2');
    await pageNumberInput.dispatchEvent('change');
    await page.getByRole('button', { name: 'Current Page (2) Only' }).click();
    await page.getByLabel('Annotation Text').fill('EDIT_STAMP_ONLY_PAGE_TWO');
    await page.getByRole('button', { name: 'Stamp Text onto PDF' }).click();
    const downloadButton = page.locator('button[aria-label^="Download "]').first();
    await downloadButton.waitFor({ state: 'visible', timeout: 20000 });
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      downloadButton.click(),
    ]);
    const bytes = await readFile(await download.path());
    const outputPages = await extractPdfText(bytes);
    assert.equal(outputPages.length, 3);
    assert.doesNotMatch(outputPages[0], /EDIT_STAMP_ONLY_PAGE_TWO/);
    assert.match(outputPages[1], /EDIT_STAMP_ONLY_PAGE_TWO/);
    assert.doesNotMatch(outputPages[2], /EDIT_STAMP_ONLY_PAGE_TWO/);
    await page.close();
  }

  // 17. OCR PDF: exercise the published route's maximum-page guard without
  // invoking a live OCR worker or making claims about recognition accuracy.
  {
    const page = await runOpenBeta('ocr-pdf');
    const pages = Array.from({ length: 81 }, (_, index) => 'OCR_PAGE_LIMIT_FIXTURE_' + (index + 1));
    await page.locator('input[type="file"]').setInputFiles({
      name: 'ocr-page-limit-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('', { pages }),
    });
    const ocrLimitDialog = page.waitForEvent('dialog');
    await page.getByRole('button', { name: 'OCR PDF →' }).click();
    const dialog = await ocrLimitDialog;
    assert.match(dialog.message(), /up to 80 PDF pages/i);
    await dialog.accept();
    await page.close();
  }

  if (hasProBrowserSession) {
  // Daily quota indicator: actual workspace view reflects the server's allowance
  // and refreshes after an execution guard consumes one run.
  {
    const page = await browser.newPage({ storageState: proStorageStatePath });
    let used = 2;
    const quotaPayload = () => ({
      available: true,
      toolId: 'ai-humanizer',
      tier: 'free',
      workload: 'light',
      limit: 15,
      used,
      remaining: Math.max(0, 15 - used),
      resetAt: '2026-12-07T00:00:00.000Z',
    });
    await page.route('**/api/tools/ai-humanizer/access', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Cache-Control': 'no-store' },
        body: JSON.stringify({ success: true, accessMode: 'public', dailyQuota: quotaPayload() }),
      });
    });
    await page.route('**/api/tools/ai-humanizer/verify-access', async (route) => {
      used += 1;
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        headers: { 'Cache-Control': 'no-store' },
        body: JSON.stringify({ success: true, allowed: true, accessMode: 'public', dailyQuota: quotaPayload() }),
      });
    });
    const response = await page.goto(baseUrl + '/tools/ai-humanizer', { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200);
    await page.getByText('13 of 15 runs remaining for this tool', { exact: false }).waitFor({ timeout: 15000 });
    await page.getByLabel('Text to improve').fill('IN ORDER TO finish the quota acceptance task.');
    await page.getByRole('button', { name: 'Improve clarity and flow' }).click();
    await page.locator('textarea[readonly]').waitFor({ state: 'visible', timeout: 15000 });
    await page.getByText('12 of 15 runs remaining for this tool', { exact: false }).waitFor({ timeout: 15000 });
    await page.close();
  }

  } else {
    console.log('SKIP: AI Humanizer daily quota browser test requires a dedicated Pro/Admin storage state.');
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
