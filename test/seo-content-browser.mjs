import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';
import process from 'node:process';
import { chromium } from 'playwright';

async function freePort() {
  const server = createServer();
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Unable to allocate a browser-test port');
  const port = address.port;
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function waitForServer(url, child) {
  let lastStatus = 'not started';
  for (let attempt = 0; attempt < 90; attempt += 1) {
    if (child.exitCode !== null) throw new Error('Next.js server exited early with code ' + child.exitCode);
    try {
      const response = await fetch(url);
      lastStatus = 'HTTP ' + response.status;
      if (response.status === 200) return;
    } catch (error) {
      lastStatus = String(error);
    }
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error('Production server did not become ready: ' + lastStatus);
}

const port = await freePort();
const baseUrl = 'http://127.0.0.1:' + port;
const nextBin = path.resolve(process.cwd(), 'node_modules/next/dist/bin/next');
const child = spawn(process.execPath, [nextBin, 'start', '-p', String(port)], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    NODE_ENV: 'production',
    DOCUNEXA_TEST_ENV: 'true',
    NEXT_TELEMETRY_DISABLED: '1',
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://geohojaknkovgecxgroa.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'seo-browser-smoke-anon-placeholder',
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY || 'seo-browser-smoke-service-placeholder',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverOutput = '';
child.stdout.on('data', (chunk) => { serverOutput += chunk.toString(); });
child.stderr.on('data', (chunk) => { serverOutput += chunk.toString(); });

let browser;
try {
  await waitForServer(baseUrl, child);
  browser = await chromium.launch({ headless: true });

  const routes = [
    {
      path: '/faq',
      title: /Frequently Asked Questions.*DocuNexa|DocuNexa.*Frequently Asked Questions/i,
      heading: 'Frequently Asked Questions',
    },
    {
      path: '/manual',
      title: /User Manual.*DocuNexa|DocuNexa.*User Manual/i,
      heading: 'DocuNexa User Manual',
    },
    {
      path: '/guides/split-textbook-pdf-into-chapters',
      title: /Split a Textbook PDF into Chapters.*DocuNexa|DocuNexa.*Textbook/i,
      heading: /split.*textbook|textbook.*chapter/i,
    },
    {
      path: '/tools/pdf-unit-cutter',
      title: /PDF Unit Cutter.*DocuNexa|DocuNexa.*PDF Unit Cutter/i,
      heading: /PDF Unit Cutter/i,
    },
  ];

  const checkNoHorizontalOverflow = async (page, label) => {
    const bounds = await page.evaluate(() => ({
      viewport: document.documentElement.clientWidth,
      document: document.documentElement.scrollWidth,
      body: document.body.scrollWidth,
    }));
    assert.ok(
      bounds.document <= bounds.viewport + 1 && bounds.body <= bounds.viewport + 1,
      label + ' must not overflow horizontally: ' + JSON.stringify(bounds)
    );
  };

  const context = await browser.newContext({
    viewport: { width: 1440, height: 1000 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  for (const route of routes) {
    const response = await page.goto(baseUrl + route.path, { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200, route.path + ' must return HTTP 200 on desktop');
    await page.getByRole('heading', { level: 1 }).first().waitFor({ state: 'visible' });
    const title = await page.title();
    assert.match(title, route.title, route.path + ' must have a meaningful page title');
    const heading = await page.getByRole('heading', { level: 1 }).first().innerText();
    if (typeof route.heading === 'string') assert.equal(heading.trim(), route.heading);
    else assert.match(heading, route.heading);
    const canonical = await page.locator('link[rel="canonical"]').getAttribute('href');
    assert.equal(canonical, 'https://docunexa.pro.et' + route.path, route.path + ' must expose the canonical public URL');
    await checkNoHorizontalOverflow(page, route.path + ' desktop');
  }

  // FAQPage structured data and visible questions must agree with the public page.
  await page.goto(baseUrl + '/faq', { waitUntil: 'domcontentloaded' });
  const faqData = await page.locator('script[type="application/ld+json"]').evaluateAll((elements) =>
    elements.map((element) => JSON.parse(element.textContent || '{}')).find((item) => item['@type'] === 'FAQPage')
  );
  assert.ok(faqData, 'FAQ page must expose FAQPage JSON-LD even when global organization data is also present');
  assert.ok(Array.isArray(faqData.mainEntity) && faqData.mainEntity.length >= 8, 'FAQ JSON-LD must contain the published FAQs');
  assert.equal(await page.locator('main h2').count(), faqData.mainEntity.length, 'Visible FAQ questions must match FAQ structured data');
  assert.ok(await page.getByRole('link', { name: 'Browse All Tools' }).count() === 1, 'FAQ must link to the public tools directory');

  // Manual JSON-LD, public catalogue count, in-page search, and offline download.
  await page.goto(baseUrl + '/manual', { waitUntil: 'domcontentloaded' });
  const manualJsonLd = await page.locator('script[type="application/ld+json"]').evaluateAll((elements) =>
    elements.map((element) => JSON.parse(element.textContent || '{}')).find((item) =>
      Array.isArray(item['@graph']) && item['@graph'].some((entry) => entry['@type'] === 'TechArticle')
    )
  );
  assert.ok(manualJsonLd, 'Manual must expose its own structured-data graph alongside site-wide schemas');
  assert.equal(manualJsonLd['@context'], 'https://schema.org');
  const manualGraph = manualJsonLd['@graph'];
  assert.ok(Array.isArray(manualGraph), 'Manual must expose a JSON-LD graph');
  const article = manualGraph.find((item) => item['@type'] === 'TechArticle');
  const howTo = manualGraph.find((item) => item['@type'] === 'HowTo');
  const catalogue = manualGraph.find((item) => item['@type'] === 'ItemList');
  const manualFaq = manualGraph.find((item) => item['@type'] === 'FAQPage');
  assert.ok(article && howTo && catalogue && manualFaq, 'Manual must expose article, HowTo, public tool ItemList and FAQ structured data');
  assert.equal(article.dateModified, '2026-12-31', 'Manual structured data must use the current verified revision');
  assert.equal(catalogue.numberOfItems, 41, 'Manual structured data must list 41 validated public tools');
  assert.equal(catalogue.itemListElement.length, 41, 'Manual ItemList must contain 41 public tool entries');
  assert.ok(howTo.step.some((step) => /Analyze & Detect Units/.test(step.text) && /automatically/.test(step.text)) && howTo.step.some((step) => /Run OCR Recognition/.test(step.text)), 'Manual HowTo must explain automatic scanned-PDF OCR and the explicit retry action');
  assert.ok(manualFaq.mainEntity.length >= 7, 'Manual FAQ structured data must contain all currently published questions; the hidden Translate PDF FAQ is omitted');
  assert.match(await page.locator('body').innerText(), /Revision 2026-12-31/);
  assert.match(await page.locator('body').innerText(), /41 public tools/);

  const search = page.getByRole('searchbox', { name: 'Search the public tool catalogue' });
  await search.fill('PDF Unit Cutter');
  await page.waitForFunction(() => {
    const catalogue = document.querySelector('#tool-catalogue');
    return Boolean(catalogue && catalogue.innerText.includes('1 of 41 tools'));
  });
  assert.ok(await page.locator('#tool-catalogue').getByText('PDF Unit Cutter', { exact: true }).count() >= 1, 'Manual catalogue search must find PDF Unit Cutter');
  await search.fill('term-that-matches-no-docunexa-tool');
  await page.waitForFunction(() => document.querySelector('#tool-catalogue')?.innerText.includes('0 of 41 tools'));
  await search.fill('');

  const downloadResponse = await page.request.get(baseUrl + '/manual/download');
  assert.equal(downloadResponse.status(), 200, 'Offline manual download must return HTTP 200');
  assert.match(downloadResponse.headers()['content-type'] || '', /text\/html/i, 'Offline manual download must be HTML');
  assert.match(downloadResponse.headers()['content-disposition'] || '', /DocuNexa-User-Manual\.html/i, 'Offline manual download must have a descriptive filename');

  // The guide must communicate automatic OCR handoff, the retry action, and language constraints.
  await page.goto(baseUrl + '/guides/split-textbook-pdf-into-chapters', { waitUntil: 'domcontentloaded' });
  const guideText = await page.locator('main').innerText();
  assert.match(guideText, /Run OCR Recognition/, 'Textbook guide must show the user-triggered OCR action');
  assert.match(guideText, /OCR starts automatically as part of Analyze & Detect Units/i, 'Visible textbook guide must explain that analysis routes scanned PDFs through OCR automatically');
  const scannedFaq = page.locator('details').filter({ hasText: 'Does PDF Unit Cutter split every scanned textbook automatically?' });
  assert.equal(await scannedFaq.count(), 1, 'Textbook guide must expose the scanned-PDF automation FAQ');
  await scannedFaq.locator('summary').click();
  assert.match(await scannedFaq.innerText(), /automatically routes a scanned or low-text PDF through browser OCR/i, 'Expanded textbook FAQ must distinguish automatic OCR from guaranteed chapter detection');
  assert.match(guideText, /Afaan Oromo has no official Tesseract OCR model/i, 'Textbook guide must not overstate language support');

  // SEO discovery endpoints must expose the public docs and keep held routes private.
  const sitemapResponse = await page.request.get(baseUrl + '/sitemap.xml');
  assert.equal(sitemapResponse.status(), 200);
  const sitemapText = await sitemapResponse.text();
  assert.ok(sitemapText.includes('https://docunexa.pro.et/faq'));
  assert.ok(sitemapText.includes('https://docunexa.pro.et/manual'));
  assert.ok(sitemapText.includes('https://docunexa.pro.et/tools/pdf-unit-cutter'));
  assert.ok(!sitemapText.includes('/tools/translate-pdf'), 'Hidden legacy translator must not appear in sitemap');
  assert.ok(!sitemapText.includes('/tools/ai-pdf-translator'), 'Unvalidated AI translator must not appear in sitemap');

  const llmsResponse = await page.request.get(baseUrl + '/llms.txt');
  assert.equal(llmsResponse.status(), 200);
  const llmsText = await llmsResponse.text();
  assert.ok(llmsText.includes('/faq') && llmsText.includes('/manual'), 'Short AI index must link the FAQ and manual');
  assert.ok(!llmsText.includes('/tools/translate-pdf') && !llmsText.includes('/tools/ai-pdf-translator'), 'Short AI index must omit held translation routes');

  const fullIndexResponse = await page.request.get(baseUrl + '/llms-full.txt');
  assert.equal(fullIndexResponse.status(), 200);
  const fullIndexText = await fullIndexResponse.text();
  assert.ok(fullIndexText.includes('/faq') && fullIndexText.includes('/manual'), 'Full AI index must link the FAQ and manual');
  assert.ok(!fullIndexText.includes('/tools/translate-pdf') && !fullIndexText.includes('/tools/ai-pdf-translator'), 'Full AI index must omit held translation routes');

  // Repeat every page on a narrow mobile viewport to catch content overflow/layout regressions.
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of routes) {
    const response = await page.goto(baseUrl + route.path, { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200, route.path + ' must return HTTP 200 on mobile');
    await page.getByRole('heading', { level: 1 }).first().waitFor({ state: 'visible' });
    await checkNoHorizontalOverflow(page, route.path + ' mobile');
  }

  assert.deepEqual(pageErrors, [], 'No uncaught browser errors should occur on the tested SEO pages: ' + pageErrors.join('; '));
  console.log('PASS: desktop/mobile FAQ, manual, textbook guide and PDF Unit Cutter pages; FAQ/HowTo/TechArticle/ItemList JSON-LD; manual search and download; sitemap and AI discovery indexes.');
} catch (error) {
  console.error('SEO content browser acceptance failed:', error);
  console.error(serverOutput);
  process.exitCode = 1;
} finally {
  if (browser) await browser.close();
  child.kill('SIGTERM');
}
