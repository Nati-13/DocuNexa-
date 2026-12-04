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
  if (!address || typeof address === 'string') throw new Error('Unable to allocate a test port');
  const port = address.port;
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  return port;
}

async function waitForServer(url, child) {
  for (let attempt = 0; attempt < 60; attempt += 1) {
    if (child.exitCode !== null) throw new Error('Next.js server exited before becoming ready');
    try {
      const response = await fetch(url);
      if (response.status === 200) return;
    } catch {}
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error('Next.js server did not become ready');
}

const port = await freePort();
const baseUrl = 'http://127.0.0.1:' + port;
const nextBin = path.resolve(process.cwd(), 'node_modules/next/dist/bin/next');
const child = spawn(process.execPath, [nextBin, 'start', '-p', String(port)], {
  cwd: process.cwd(),
  env: {
    PATH: process.env.PATH || '',
    SYSTEMROOT: process.env.SYSTEMROOT || '',
    TEMP: process.env.TEMP || '',
    TMP: process.env.TMP || '',
    HOME: process.env.HOME || '',
    NODE_ENV: 'production',
    DOCUNEXA_TEST_ENV: 'true',
    NEXT_TELEMETRY_DISABLED: '1',
    NEXT_PUBLIC_SUPABASE_URL: 'https://geohojaknkovgecxgroa.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'phase2-browser-smoke-anon-placeholder',
    SUPABASE_SERVICE_ROLE_KEY: 'phase2-browser-smoke-service-placeholder',
  },
  stdio: ['ignore', 'pipe', 'pipe'],
});
let serverOutput = '';
child.stdout.on('data', (chunk) => { serverOutput += chunk.toString(); });
child.stderr.on('data', (chunk) => { serverOutput += chunk.toString(); });

let browserInstance;
try {
  await waitForServer(baseUrl, child);
  browserInstance = await chromium.launch({ headless: true });
  const context = await browserInstance.newContext({
    viewport: { width: 1440, height: 900 },
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  const pageErrors = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));

  const response = await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
  assert.equal(response?.status(), 200, 'Homepage must load on desktop');
  const logo = page.locator('.dnx-logo-mark').first();
  await logo.waitFor({ state: 'visible' });
  const card = page.locator('.dnx-tool-card').first();
  await card.scrollIntoViewIfNeeded();
  await card.waitFor({ state: 'visible' });

  const desktop = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    bodyAnimation: getComputedStyle(document.body, '::before').animationName,
    bodyTransform: getComputedStyle(document.body, '::before').transform,
    logoAnimation: getComputedStyle(document.querySelector('.dnx-logo-mark'), '::before').animationName,
  }));
  assert.ok(desktop.width <= desktop.viewport, 'Desktop homepage must not overflow');
  assert.equal(desktop.reducedMotion, true);
  assert.equal(desktop.bodyAnimation, 'none', 'Ambient background animation must be disabled under reduced motion');
  assert.equal(desktop.bodyTransform, 'none', 'Ambient background transform must be disabled under reduced motion');
  assert.equal(desktop.logoAnimation, 'none', 'Logo shader animation must be disabled under reduced motion');

  await card.hover();
  const reducedHoverTransform = await card.evaluate((element) => getComputedStyle(element).transform);
  assert.equal(reducedHoverTransform, 'none', 'Tool card lift must be disabled under reduced motion');

  await page.setViewportSize({ width: 390, height: 844 });
  await page.reload({ waitUntil: 'domcontentloaded' });
  const mobile = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
    bodyAnimation: getComputedStyle(document.body, '::before').animationName,
  }));
  assert.ok(mobile.width <= mobile.viewport, 'Mobile homepage must not overflow at 390px');
  assert.equal(mobile.bodyAnimation, 'none');

  const toolsResponse = await page.goto(baseUrl + '/tools', { waitUntil: 'domcontentloaded' });
  assert.equal(toolsResponse?.status(), 200, 'Tools directory must load on mobile');
  const toolsWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(toolsWidth <= 390, 'Mobile tools directory must not overflow');

  assert.deepEqual(pageErrors, [], 'No hydration/runtime page errors should occur during the motion preview');
  console.log('PASS: desktop/mobile atmosphere, logo shader, tool-card motion, reduced-motion behavior and no page errors.');
} catch (error) {
  console.error('Phase 2 browser acceptance failed:', error);
  console.error(serverOutput);
  process.exitCode = 1;
} finally {
  if (browserInstance) await browserInstance.close();
  child.kill('SIGTERM');
}
