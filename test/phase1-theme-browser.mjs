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
  if (!address || typeof address === 'string') throw new Error('Unable to allocate browser test port');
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
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'phase1-browser-smoke-anon-placeholder',
    SUPABASE_SERVICE_ROLE_KEY: 'phase1-browser-smoke-service-placeholder',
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
    colorScheme: 'light',
    reducedMotion: 'reduce',
  });
  await context.addInitScript(() => localStorage.setItem('theme', 'light'));
  const page = await context.newPage();
  const homeResponse = await page.goto(baseUrl + '/', { waitUntil: 'domcontentloaded' });
  assert.equal(homeResponse?.status(), 200, 'Homepage must load on desktop');

  const readTheme = () => page.evaluate(() => ({
    dark: document.documentElement.classList.contains('dark'),
    paper: getComputedStyle(document.documentElement).getPropertyValue('--paper').trim(),
    surface: getComputedStyle(document.documentElement).getPropertyValue('--surface').trim(),
    ink: getComputedStyle(document.documentElement).getPropertyValue('--ink').trim(),
    muted: getComputedStyle(document.documentElement).getPropertyValue('--muted').trim(),
    brand: getComputedStyle(document.documentElement).getPropertyValue('--brand').trim(),
    accent: getComputedStyle(document.documentElement).getPropertyValue('--accent').trim(),
    scrollBehavior: getComputedStyle(document.documentElement).scrollBehavior,
    reducedMotion: matchMedia('(prefers-reduced-motion: reduce)').matches,
    width: document.documentElement.scrollWidth,
  }));

  const light = await readTheme();
  assert.equal(light.dark, false, 'Light theme should be active at first render');
  assert.equal(light.paper, '247 242 232', 'Light canvas should use the verified cream token');
  assert.equal(light.brand, '22 50 79', 'Light brand should use the verified navy token');
  assert.equal(light.accent, '196 75 68', 'Light accent should use the verified coral token');
  assert.equal(light.reducedMotion, true, 'Reduced-motion preference should be honored');
  assert.equal(light.scrollBehavior, 'auto', 'Reduced motion must disable smooth page scrolling');
  assert.ok(light.width <= 1440, 'Desktop layout must not overflow');

  const themeToggle = page.getByRole('button', { name: 'Switch to dark mode (navy night)' });
  await themeToggle.waitFor({ state: 'visible' });
  await themeToggle.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.documentElement.classList.contains('dark'));
  const dark = await readTheme();
  assert.equal(dark.paper, '16 31 48', 'Dark canvas should use the verified navy-night token');
  assert.equal(dark.ink, '247 242 232', 'Dark text should use warm cream');
  assert.equal(dark.accent, '255 131 121', 'Dark accent should use the accessible coral highlight');
  assert.ok(dark.width <= 1440, 'Dark desktop layout must not overflow');

  // Toggle back on the already-hydrated homepage before navigating away.
  const finalToggle = page.getByRole('button', { name: 'Switch to light mode (cream)' });
  await finalToggle.waitFor({ state: 'visible' });
  await finalToggle.focus();
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => !document.documentElement.classList.contains('dark'));

  await page.setViewportSize({ width: 390, height: 844 });
  const mobileBounds = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
  }));
  assert.ok(mobileBounds.width <= mobileBounds.viewport, 'Mobile homepage must not overflow horizontally');

  const toolsResponse = await page.goto(baseUrl + '/tools', { waitUntil: 'domcontentloaded' });
  assert.equal(toolsResponse?.status(), 200, 'Tools directory must load on mobile');
  const mobileTools = await page.evaluate(() => ({
    width: document.documentElement.scrollWidth,
    viewport: window.innerWidth,
  }));
  assert.ok(mobileTools.width <= mobileTools.viewport, 'Mobile tools directory must not overflow horizontally');

  console.log('PASS: desktop/mobile theme surfaces, keyboard theme toggle, light/dark tokens, reduced motion and horizontal overflow acceptance.');
} catch (error) {
  console.error('Phase 1 browser acceptance failed:', error);
  console.error(serverOutput);
  process.exitCode = 1;
} finally {
  if (browserInstance) await browserInstance.close();
  child.kill('SIGTERM');
}
