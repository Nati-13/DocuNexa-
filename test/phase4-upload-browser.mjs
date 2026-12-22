import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { chromium } from 'playwright';

const port = Number(process.env.PHASE4_BROWSER_PORT || 3217);
const baseUrl = `http://127.0.0.1:${port}`;
const nextBin = new URL('../node_modules/next/dist/bin/next', import.meta.url);
const server = spawn(process.execPath, [nextBin.pathname, 'start', '-p', String(port)], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    NODE_ENV: 'production',
    NEXT_TELEMETRY_DISABLED: '1',
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://geohojaknkovgecxgroa.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'phase4-browser-smoke-anon-placeholder',
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY || 'phase4-browser-smoke-service-placeholder',
  },
  stdio: 'ignore',
});

let browser;
try {
  let ready = false;
  let lastError = null;
  for (let attempt = 0; attempt < 45; attempt++) {
    if (server.exitCode !== null) {
      throw new Error(`Next.js server exited early with code ${server.exitCode}`);
    }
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

  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });

  const fixtureDoc = await PDFDocument.create();
  const page = fixtureDoc.addPage([612, 792]);
  const font = await fixtureDoc.embedFont(StandardFonts.Helvetica);
  page.drawText('DocuNexa Phase 4 browser acceptance fixture', { x: 50, y: 720, size: 14, font });
  const fixtureBytes = Buffer.from(await fixtureDoc.save());

  // Homepage quick upload: invalid, empty and valid files must produce honest states.
  const home = await context.newPage();
  const homeResponse = await home.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  assert.equal(homeResponse?.status(), 200, 'Homepage should load');
  const heroInput = home.locator('#hero-file-picker');
  await heroInput.setInputFiles({
    name: 'unsupported.exe',
    mimeType: 'application/octet-stream',
    buffer: Buffer.from('not a supported document'),
  });
  const unsupportedAlert = home.locator('[role="alert"]').filter({ hasText: /Unsupported file type/i });
  await unsupportedAlert.waitFor({ state: 'visible' });
  assert.match(await unsupportedAlert.innerText(), /Unsupported file type/);

  await home.evaluate(() => {
    const input = document.querySelector('#hero-file-picker');
    if (!(input instanceof HTMLInputElement)) {
      throw new Error('Homepage quick-upload file input was not found.');
    }
    const transfer = new DataTransfer();
    transfer.items.add(new File([], 'empty.pdf', { type: 'application/pdf' }));
    input.files = transfer.files;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const emptyAlert = home.locator('[role="alert"]').filter({ hasText: /selected file is empty/i });
  await emptyAlert.waitFor({ state: 'visible' });
  assert.match(await emptyAlert.innerText(), /empty/);

  await heroInput.setInputFiles({
    name: 'browser-fixture.pdf',
    mimeType: 'application/pdf',
    buffer: fixtureBytes,
  });
  const readyStatus = home.getByRole('status').filter({ hasText: 'Ready to process' });
  await readyStatus.waitFor({ state: 'visible' });
  assert.ok(await home.getByText('browser-fixture.pdf', { exact: true }).isVisible());

  await home.getByRole('button', { name: 'Change Document' }).click();
  await heroInput.setInputFiles({
    name: 'browser-fixture.pdf',
    mimeType: 'application/pdf',
    buffer: fixtureBytes,
  });
  await home.getByRole('status').filter({ hasText: 'Ready to process' }).waitFor({ state: 'visible' });

  // Tool dropzone: keyboard activation and a genuine PDF.js parse must complete.
  const tool = await context.newPage();
  // This offline browser test uses placeholder Supabase credentials. Keep this
  // upload-workspace test isolated from database availability while preserving
  // the application's fail-closed production access-policy behavior.
  await tool.route('**/api/tools/rotate-pdf/access', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ accessMode: 'public' }),
    });
  });
  const toolResponse = await tool.goto(`${baseUrl}/tools/rotate-pdf`, { waitUntil: 'domcontentloaded' });
  assert.equal(toolResponse?.status(), 200, 'Rotate PDF tool should load');

  const fileInput = tool.locator('[data-testid="file-input"]');
  // The dropzone's accessible name changes after validation errors, so anchor
  // the keyboard target to its stable wrapper containing the native file input.
  const dropzone = tool.locator('[role="button"]').filter({ has: fileInput });
  await dropzone.waitFor({ state: 'visible' });

  await fileInput.setInputFiles({
    name: 'wrong-type.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('not a pdf'),
  });
  const toolAlert = tool.locator('[role="alert"]').filter({ hasText: /not a supported file type/i });
  await toolAlert.waitFor({ state: 'visible' });
  assert.match(await toolAlert.innerText(), /not a supported file type/i);

  const fileChooserPromise = tool.waitForEvent('filechooser');
  await dropzone.focus();
  await dropzone.press('Enter');
  const chooser = await fileChooserPromise;
  await chooser.setFiles({
    name: 'browser-fixture.pdf',
    mimeType: 'application/pdf',
    buffer: fixtureBytes,
  });

  await tool.getByRole('button', { name: 'Change Document' }).waitFor({ state: 'visible', timeout: 30000 });
  assert.ok(await tool.getByText('browser-fixture.pdf', { exact: true }).isVisible());

  const reduceMotion = await home.evaluate(() =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  assert.equal(reduceMotion, true, 'Browser context should exercise reduced-motion preference');

  console.log('PASS: homepage rejects invalid/empty files, retries valid files, and keyboard-selects a PDF into a real tool workspace.');
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
