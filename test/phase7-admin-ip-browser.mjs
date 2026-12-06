import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

const port = Number(process.env.PHASE7_BROWSER_PORT || 3247);
const baseUrl = 'http://127.0.0.1:' + port;
const nextBin = new URL('../node_modules/next/dist/bin/next', import.meta.url);
const server = spawn(process.execPath, [nextBin.pathname, 'start', '-p', String(port)], {
  cwd: process.cwd(),
  env: {
    ...process.env,
    NODE_ENV: 'production',
    DOCUNEXA_TEST_ENV: 'true',
    DOCUNEXA_TRUSTED_PROXY: '',
    DOCUNEXA_IP_ACCESS_ENFORCEMENT_APPROVED: 'false',
    NEXT_TELEMETRY_DISABLED: '1',
    NEXT_PUBLIC_SUPABASE_URL: 'https://geohojaknkovgecxgroa.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'phase7-browser-smoke-anon-placeholder',
    SUPABASE_SERVICE_ROLE_KEY: 'phase7-browser-smoke-service-placeholder',
    CRON_SECRET: '',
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
  assert.ok(ready, 'Next.js server did not become ready: ' + String(lastError));

  const apiResponse = await fetch(baseUrl + '/api/admin/security/ip-access');
  assert.ok([401, 403, 503].includes(apiResponse.status),
    'Anonymous admin API access must be denied or unavailable; got HTTP ' + apiResponse.status);
  const apiBody = await apiResponse.text();
  assert.equal(apiBody.includes('"rules"'), false, 'Anonymous caller must not receive IP rules');
  assert.equal(apiBody.includes('"observationsToday"'), false, 'Anonymous caller must not receive observation totals');

  const cronResponse = await fetch(baseUrl + '/api/cron/ip-access-retention');
  assert.ok([401, 500].includes(cronResponse.status),
    'Retention endpoint must reject requests without CRON_SECRET; got HTTP ' + cronResponse.status);
  const cronBody = await cronResponse.text();
  assert.equal(cronBody.includes('"deleted"'), false, 'Unauthorized caller must not receive retention results');

  browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    reducedMotion: 'reduce',
  });

  const adminPage = await context.newPage();
  const adminResponse = await adminPage.goto(baseUrl + '/admin/security', { waitUntil: 'domcontentloaded' });
  const finalUrl = adminPage.url();
  const adminText = await adminPage.locator('body').innerText();
  assert.ok(
    finalUrl.includes('/login') || adminResponse?.status() === 401 ||
      adminResponse?.status() === 403 || adminText.includes('403 — Access Forbidden'),
    'Admin security page must redirect or deny anonymous access; final URL: ' + finalUrl,
  );

  const publicPage = await context.newPage();
  const publicResponse = await publicPage.goto(baseUrl, { waitUntil: 'domcontentloaded' });
  assert.equal(publicResponse?.status(), 200);
  assert.equal(await publicPage.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches), true);

  const mobile = await publicPage.evaluate(() => {
    const surface = document.createElement('div');
    surface.className = 'admin-glass-surface';
    surface.style.width = 'min(100%, 320px)';
    document.body.appendChild(surface);
    const style = getComputedStyle(surface);
    const result = {
      background: style.backgroundColor,
      border: style.borderTopWidth,
      blur: style.backdropFilter,
      width: surface.getBoundingClientRect().width,
    };
    surface.remove();
    return result;
  });
  assert.ok(mobile.background !== 'rgba(0, 0, 0, 0)');
  assert.ok(Number.parseFloat(mobile.border) >= 1);
  assert.ok(mobile.width <= 320);

  const dark = await publicPage.evaluate(() => {
    document.documentElement.classList.add('dark');
    const surface = document.createElement('div');
    surface.className = 'admin-glass-surface';
    document.body.appendChild(surface);
    const style = getComputedStyle(surface);
    const result = {
      background: style.backgroundColor,
      surface: getComputedStyle(document.documentElement).getPropertyValue('--surface').trim(),
      ink: getComputedStyle(document.documentElement).getPropertyValue('--ink').trim(),
    };
    surface.remove();
    document.documentElement.classList.remove('dark');
    return result;
  });
  assert.ok(dark.background !== 'rgba(0, 0, 0, 0)');
  assert.notEqual(dark.surface, '');
  assert.notEqual(dark.ink, '');

  await publicPage.setViewportSize({ width: 1440, height: 900 });
  const desktopWidth = await publicPage.evaluate(() => document.documentElement.scrollWidth);
  assert.ok(desktopWidth <= 1440, 'Public layout must not overflow the desktop viewport');

  const pageErrors = [];
  publicPage.on('pageerror', (error) => pageErrors.push(error.message));
  await publicPage.reload({ waitUntil: 'domcontentloaded' });
  assert.deepEqual(pageErrors, []);

  console.log('PASS: anonymous admin API/page denied, cron unauthorized, public homepage HTTP 200, reduced motion active, admin glass fallbacks compute in light/dark, and mobile/desktop widths fit.');
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
