import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const port = Number(process.env.PHASE6_BROWSER_PORT || 3220);
const baseUrl = `http://127.0.0.1:${port}`;
const nextBin = new URL('../node_modules/next/dist/bin/next', import.meta.url);
const server = spawn(process.execPath, [nextBin.pathname, 'start', '-p', String(port)], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    NODE_ENV: 'production',
    // This isolated unauthenticated smoke-test server is not a live deployment.
    // Enable offline rate limiting so absent staging credentials cannot turn the
    // expected 401 response into a rate-limit infrastructure 503.
    DOCUNEXA_TEST_ENV: 'true',
    NEXT_TELEMETRY_DISABLED: '1',
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://geohojaknkovgecxgroa.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'phase6-browser-smoke-anon-placeholder',
    SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY || 'phase6-browser-smoke-service-placeholder',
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
  assert.ok(ready, `Next.js server did not become ready: ${String(lastError)}`);

  const apiResponse = await fetch(`${baseUrl}/api/admin/analytics?range=30d`);
  assert.ok(
    apiResponse.status === 401 || apiResponse.status === 403,
    `Unauthenticated analytics API request must be denied; received HTTP ${apiResponse.status}`,
  );
  const apiBody = await apiResponse.text();
  for (const privateField of ['totalPageViews', 'uniqueVisitors', 'popularPages', 'countryCode']) {
    assert.equal(apiBody.includes(privateField), false);
  }

  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });
  const adminPage = await context.newPage();
  const adminResponse = await adminPage.goto(`${baseUrl}/admin/analytics`, { waitUntil: 'domcontentloaded' });
  const finalUrl = adminPage.url();
  const adminText = await adminPage.locator('body').innerText();
  assert.ok(
    finalUrl.includes('/login') ||
      adminResponse?.status() === 401 ||
      adminResponse?.status() === 403 ||
      adminText.includes('403 — Access Forbidden'),
    `Admin analytics page should redirect or deny anonymous access; final URL: ${finalUrl}`,
  );
  assert.equal(/Country-Level Analytics & Traffic|Global Visitor Activity/.test(adminText), false);

  const publicPage = await context.newPage();
  const publicResponse = await publicPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  assert.equal(publicResponse?.status(), 200);
  assert.equal(await publicPage.locator('[data-testid="analytics-globe"]').count(), 0);
  assert.equal(
    await publicPage.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches),
    true,
  );

  console.log('PASS: anonymous analytics API and admin page are denied; public site remains separate; mobile/reduced-motion browser context works.');
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
