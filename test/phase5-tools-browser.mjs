import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const port = Number(process.env.PHASE5_BROWSER_PORT || 3218);
const baseUrl = `http://127.0.0.1:${port}`;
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
    if (server.exitCode !== null) throw new Error(`Next.js server exited early with code ${server.exitCode}`);
    try {
      const response = await fetch(baseUrl);
      if (response.ok) {
        ready = true;
        break;
      }
      lastError = new Error(`HTTP ${response.status}`);
    } catch (error) {
      lastError = error;
    }
    await delay(1000);
  }
  assert.ok(ready, `Production server did not become ready: ${String(lastError)}`);

  browser = await chromium.launch();

  const assertCount = async (locator, expected) => {
    for (let attempt = 0; attempt < 30; attempt++) {
      if (await locator.count() === expected) return;
      await delay(100);
    }
    assert.equal(await locator.count(), expected);
  };

  const exerciseDiscovery = async (path, searchSelector) => {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 1000 },
      reducedMotion: 'reduce',
    });
    const page = await context.newPage();
    const response = await page.goto(`${baseUrl}${path}`, { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200, `${path} should load successfully`);

    const grid = page.locator('[data-tool-discovery-grid="true"]');
    await grid.waitFor({ state: 'visible' });
    const availableLinks = grid.locator('[data-tool-status="available"]');
    const upcomingCards = grid.locator('[data-tool-status="coming-soon"]');
    const originalAvailableCount = await availableLinks.count();
    const originalUpcomingCount = await upcomingCards.count();
    assert.ok(originalAvailableCount >= 30);
    assert.equal(originalUpcomingCount, 9);

    const liveHrefs = await availableLinks.evaluateAll((elements) =>
      elements.map((element) => element.getAttribute('href')).filter(Boolean).sort()
    );
    assert.equal(new Set(liveHrefs).size, liveHrefs.length);

    const expectedUpcomingIds = [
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
    for (const id of expectedUpcomingIds) {
      const card = grid.locator(`[data-tool-id="${id}"]`);
      assert.equal(await card.count(), 1, `Upcoming card ${id} should be present`);
      assert.equal(await card.locator('a,button').count(), 0, `Upcoming card ${id} must not expose an action`);
    }

    const batchTool = grid.locator('[data-tool-id="batch-pdf-processing"]');
    assert.equal(await batchTool.count(), 1, 'Batch PDF Processing should be a live tool');
    assert.equal(await batchTool.getAttribute('href'), '/tools/batch-pdf-processing');

    const translator = grid.locator('[data-tool-id="ai-pdf-translator"]');
    assert.match(await translator.innerText(), /Coming Soon|Not available yet/);

    const search = page.locator(searchSelector);
    await search.fill('AI PDF Translator');
    await assertCount(grid.locator('[data-tool-status="coming-soon"]'), 1);
    assert.equal(await grid.locator('[data-tool-status="available"]').count(), 0);

    await search.fill('Compare PDF');
    const compare = grid.locator('[data-tool-status="available"]').filter({ hasText: 'Compare PDF' });
    assert.equal(await compare.count(), 1);
    assert.equal(await grid.locator('[data-tool-status="coming-soon"]').count(), 0);
    assert.match(await compare.getAttribute('href'), /^\/tools\//);

    await search.fill('');
    await page.getByRole('button', { name: 'PDF Security' }).click();
    assert.equal(await grid.locator('[data-tool-id="secure-pdf-redaction"]').count(), 1);
    assert.equal(await grid.locator('[data-tool-id="ai-pdf-translator"]').count(), 0);

    await search.fill('no-such-docunexa-tool-123');
    const empty = grid.locator('[data-tool-discovery-empty="true"]');
    await empty.waitFor({ state: 'visible' });
    await empty.getByRole('button', { name: 'Reset filters' }).click();
    assert.equal(await grid.locator('[data-tool-discovery-empty="true"]').count(), 0);
    assert.equal(await grid.locator('[data-tool-status="available"]').count(), originalAvailableCount);
    assert.equal(await grid.locator('[data-tool-status="coming-soon"]').count(), originalUpcomingCount);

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
    const response = await page.goto(`${baseUrl}${path}`, { waitUntil: 'domcontentloaded' });
    assert.equal(response?.status(), 200);
    const grid = page.locator('[data-tool-discovery-grid="true"]');
    await grid.waitFor({ state: 'visible' });
    const dimensions = await grid.evaluate((element) => ({
      clientWidth: element.clientWidth,
      scrollWidth: element.scrollWidth,
    }));
    assert.ok(dimensions.scrollWidth <= dimensions.clientWidth + 1, `${path} cards must not overflow horizontally on mobile`);
    assert.ok(await page.locator(searchSelector).isVisible());
    await page.close();
  }
  await mobileContext.close();

  const routeUrls = [...new Set(homeHrefs)];
  const failedRoutes = [];
  for (const href of routeUrls) {
    const response = await fetch(`${baseUrl}${href}`);
    if (!response.ok) failedRoutes.push({ href, status: response.status });
  }
  assert.deepEqual(failedRoutes, [], 'Every published live-tool route must return HTTP 200');

  console.log(`PASS: unified homepage and /tools discovery, ten upcoming cards, search/filter/empty states, mobile layout, and ${routeUrls.length} live tool routes.`);
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
