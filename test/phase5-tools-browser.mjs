import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';
import { PDFDocument } from 'pdf-lib';

const port = Number(process.env.PHASE5_BROWSER_PORT || 3218);
const baseUrl = 'http://127.0.0.1:' + port;
const nextBin = new URL('../node_modules/next/dist/bin/next', import.meta.url);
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
    'ai-pdf-translator',
    'ai-humanizer',
    'ai-writing-detector',
    'chat-with-pdf',
    'secure-pdf-redaction',
    'pdf-metadata-editor',
    'flatten-pdf',
    'pdf-accessibility-checker',
    'extract-images-from-pdf',
  ];

  const exerciseDiscovery = async (path, searchSelector) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    const response = await page.goto(baseUrl + path, { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200, path + ' should load successfully');
    if (path === '/tools') assert.match(await page.title(), /All 43 PDF Tools/);

    const grid = page.locator('[data-tool-discovery-grid="true"]');
    await grid.waitFor({ state: 'visible' });
    const availableLinks = grid.locator('[data-tool-status="available"]');
    const upcomingCards = grid.locator('[data-tool-status="coming-soon"]');
    const originalAvailableCount = await availableLinks.count();
    const originalUpcomingCount = await upcomingCards.count();
    assert.equal(originalAvailableCount, 43, 'All 43 public tools should be openable');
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
    await search.fill('AI PDF Translator');
    await assertCount(grid.locator('[data-tool-status="available"]'), 1);
    assert.equal(await grid.locator('[data-tool-status="coming-soon"]').count(), 0);
    assert.equal(await grid.locator('[data-tool-id="ai-pdf-translator"]').getAttribute('href'), '/tools/ai-pdf-translator');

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

  // Every open-beta route must expose a real input/workspace control, not a placeholder page.
  for (const id of openBetaIds) {
    const page = await browser.newPage();
    // The workspace visibility check should not depend on the live account/access API.
    // Exercise the tool itself with the documented public-workspace response.
    await page.route('**/api/tools/*/access', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ accessMode: 'public' }),
      });
    });
    const response = await page.goto(baseUrl + '/tools/' + id, { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200, id + ' route must open');
    try {
      await page.locator('[role="button"][aria-label*="Choose"], [role="button"][aria-label*="Select"], [role="button"][aria-label*="Drop"], textarea').first().waitFor({ state: 'visible', timeout: 10000 });
    } catch {
      throw new Error(id + ' did not render a visible file-picker or text input workspace control');
    }
    await page.close();
  }


  // Functional open-beta smoke tests: each route must process a representative input.
  const makePdf = async (text, options = {}) => {
    const doc = await PDFDocument.create();
    doc.setTitle(options.title || 'DocuNexa Browser Acceptance');
    doc.setAuthor('Automated Browser Test');
    const page = doc.addPage([612, 792]);
    page.drawText(text, { x: 48, y: 700, size: 14 });
    if (options.fillable) {
      const field = doc.getForm().createTextField('acceptance.testField');
      field.setText('Flatten this sample field');
      field.addToPage(page, { x: 48, y: 640, width: 250, height: 28 });
    }
    return Buffer.from(await doc.save());
  };

  const runOpenBeta = async (id) => {
    const page = await browser.newPage();
    await page.route('**/api/tools/*/access', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ accessMode: 'public' }),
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

  // 1. Metadata editor: change a real PDF title and produce a PDF result.
  {
    const page = await runOpenBeta('pdf-metadata-editor');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'metadata-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('Metadata editor acceptance document'),
    });
    await page.getByLabel('Title').fill('Metadata Edited by DocuNexa');
    await page.getByRole('button', { name: 'Save metadata to a new PDF' }).click();
    await page.getByRole('heading', { name: 'PDF metadata updated' }).waitFor({ timeout: 15000 });
    await page.close();
  }

  // 2. Flatten PDF: flatten one actual AcroForm field.
  {
    const page = await runOpenBeta('flatten-pdf');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'fillable-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('Flattening acceptance document', { fillable: true }),
    });
    await page.getByRole('button', { name: 'Flatten form fields' }).click();
    await page.getByRole('heading', { name: 'Form fields flattened' }).waitFor({ timeout: 15000 });
    await page.close();
  }

  // 3. Accessibility checker: inspect PDF metadata and produce findings.
  {
    const page = await runOpenBeta('pdf-accessibility-checker');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'accessibility-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('Accessibility acceptance document'),
    });
    await page.getByRole('button', { name: 'Run accessibility checks' }).click();
    await page.getByText('Document title', { exact: true }).waitFor({ timeout: 15000 });
    await page.getByRole('link', { name: 'Download review report' }).waitFor();
    await page.close();
  }

  // 4. Extract Images: render a real PDF page and generate its PNG ZIP.
  {
    const page = await runOpenBeta('extract-images-from-pdf');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'page-image-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('Page image export acceptance document'),
    });
    await page.getByRole('button', { name: 'Export every page as PNG' }).click();
    await page.getByRole('heading', { name: 'PDF pages exported as images' }).waitFor({ timeout: 20000 });
    await page.close();
  }

  // 5. Chat with PDF: retrieve a matching passage and its page reference.
  {
    const page = await runOpenBeta('chat-with-pdf');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'chat-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('The reference token DOCUNEXA_CHAT_REFERENCE_7821 appears in this document.'),
    });
    await page.getByPlaceholder('Ask about a topic or phrase in the PDF…').waitFor({ timeout: 15000 });
    await page.getByPlaceholder('Ask about a topic or phrase in the PDF…').fill('DOCUNEXA_CHAT_REFERENCE_7821');
    await page.getByRole('button', { name: 'Ask' }).click();
    await page.getByText('DOCUNEXA_CHAT_REFERENCE_7821').waitFor({ timeout: 10000 });
    await page.getByText(/Source page\(s\): 1/).waitFor();
    await page.close();
  }

  // 6. PDF Translator: process a synthetic PDF containing supported glossary terms.
  {
    const page = await runOpenBeta('ai-pdf-translator');
    await page.locator('input[type="file"]').setInputFiles({
      name: 'translation-acceptance.pdf',
      mimeType: 'application/pdf',
      buffer: await makePdf('The chapter summary includes a lesson and a question.'),
    });
    await page.getByRole('button', { name: 'Translate to Amharic' }).click();
    await page.getByText('Local glossary translation result').waitFor({ timeout: 15000 });
    const output = page.locator('pre');
    await output.waitFor({ state: 'visible' });
    assert.match(await output.innerText(), /ምዕራፍ|ማጠቃለያ|ትምህርት|ጥያቄ/);
    await page.close();
  }

  // 7. Humanizer: run a deterministic local edit and inspect its output.
  {
    const page = await runOpenBeta('ai-humanizer');
    await page.getByLabel('Text to improve').fill('I am doing this in order to finish the task.');
    await page.getByRole('button', { name: 'Improve clarity and flow' }).click();
    const output = page.locator('textarea[readonly]');
    await output.waitFor({ state: 'visible' });
    assert.match(await output.inputValue(), /to finish the task/);
    assert.doesNotMatch(await output.inputValue(), /in order to/);
    await page.close();
  }

  // 8. Writing detector: run the descriptive statistics workflow.
  {
    const page = await runOpenBeta('ai-writing-detector');
    const sampleText = Array.from({ length: 48 }, (_, index) => 'Document analysis sample word ' + index + ' explains the process clearly.').join(' ');
    await page.getByLabel('Text to review').fill(sampleText);
    await page.getByRole('button', { name: 'Analyze writing patterns' }).click();
    await page.getByText(/Word count:/).waitFor({ timeout: 10000 });
    await page.close();
  }

  // 9. Secure redaction: rasterize and redact a real synthetic footer area, then verify the downloaded PDF.
  {
    const page = await runOpenBeta('secure-pdf-redaction');
    const fixture = await PDFDocument.create();
    const fixturePage = fixture.addPage([612, 792]);
    fixturePage.drawText('DOCUNEXA_REDACTED_CONTENT_7821', { x: 48, y: 45, size: 14 });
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
    const downloadPath = await download.path();
    assert.ok(downloadPath, 'Secure redaction must produce a downloadable PDF.');
    const downloadedBytes = await readFile(downloadPath);
    const verifiedPdf = await PDFDocument.load(downloadedBytes);
    assert.equal(verifiedPdf.getPageCount(), 1, 'Downloaded redacted PDF must remain structurally readable.');
    await page.close();
  }

  console.log('PASS: homepage and tools directory, 43 open tools, all 9 open-beta routes, nine functional workspace flows, search/filter, mobile layout, and all published routes.'); 
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
