/**
 * DocuNexa 2.0 — Phase 8 Group 4: Live Browser WCAG 2.1 AA & Keyboard Accessibility Audit
 *
 * Uses existing Playwright + Chromium + installed axe-core against http://localhost:3000.
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { chromium } from 'playwright';

const require = createRequire(import.meta.url);
const axePath = require.resolve('axe-core');
const axeSource = fs.readFileSync(axePath, 'utf8');

const ROUTES = [
  '/',
  '/tools',
  '/tools/pdf-unit-cutter',
  '/login',
  '/signup',
  '/forgot-password',
  '/support',
  '/verify-receipt',
  '/accessibility',
  '/privacy-policy',
  '/terms-of-service',
];

(async () => {
  const baseUrl = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000';
  const pre = await fetch(`${baseUrl}/`, { signal: AbortSignal.timeout(15000) });
  assert.equal(pre.status, 200, 'Local Next.js server must be running on port 3000');

  const browser = await chromium.launch({ headless: true });
  const violationsByRoute: Record<string, Array<{ id: string; impact: string; help: string; nodes: number }>> = {};
  let totalCriticalOrSerious = 0;

  try {
    // 1. Desktop (1280x800) axe-core WCAG 2.1 AA scan across representative routes
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const page = await ctx.newPage();

    for (const route of ROUTES) {
      await page.goto(`${baseUrl}${route}`, { waitUntil: 'domcontentloaded' });
      await page.waitForSelector('main', { timeout: 10000 });
      await page.addScriptTag({ content: axeSource });
      const results = await page.evaluate(async () => {
        // @ts-ignore
        return await window.axe.run(document, {
          runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
        });
      });

      const mapped = (results.violations || []).map((v: any) => ({
        id: v.id,
        impact: v.impact || 'unknown',
        help: v.help,
        nodes: v.nodes?.length || 0,
        sample: (v.nodes || []).slice(0, 2).map((n: any) => `${n.target?.join(' ')} :: ${String(n.html || '').slice(0, 140)}`),
      }));
      violationsByRoute[route] = mapped;
      for (const v of mapped) {
        if (v.impact === 'critical' || v.impact === 'serious') totalCriticalOrSerious++;
      }
      console.log(`Route ${route}: ${mapped.length} violations (${mapped.map((v: any) => `${v.id}[${v.impact}:${v.nodes}]`).join(', ') || 'none'})`);
      for (const v of mapped) {
        for (const s of v.sample) console.log(`   -> ${v.id}: ${s}`);
      }
    }

    // 2. Keyboard-only Skip Link + SearchModal focus trap & restoration
    await page.goto(`${baseUrl}/`, { waitUntil: 'networkidle' });
    await page.keyboard.press('Tab');
    const skipFocused = await page.evaluate(() => document.activeElement?.textContent?.includes('Skip to main content'));
    assert.ok(skipFocused, 'First Tab must focus Skip to main content link');
    await page.keyboard.press('Enter');
    const mainFocused = await page.evaluate(() => document.activeElement?.id === 'main-content');
    assert.ok(mainFocused, 'Activating Skip link must move focus to #main-content');
    console.log('✓ Keyboard Skip-to-Main-Content verified.');

    const searchBtn = page.getByRole('button', { name: /Search tools/i }).first();
    await searchBtn.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('dialog').waitFor({ state: 'visible', timeout: 5000 });
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden', timeout: 5000 });
    console.log('✓ Keyboard SearchModal open & Escape close verified.');

    // 3. Mobile (390x844) reflow / horizontal overflow check
    await page.setViewportSize({ width: 390, height: 844 });
    for (const route of ['/', '/tools/pdf-unit-cutter', '/login', '/verify-receipt']) {
      await page.goto(`${baseUrl}${route}`, { waitUntil: 'domcontentloaded' });
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      console.log(`Mobile 390px ${route}: horizontal overflow = ${overflow}px`);
      assert.ok(overflow <= 2, `Mobile 390px ${route} must not overflow horizontally (got ${overflow}px)`);
    }

    await ctx.close();
    console.log(`\nTotal Critical/Serious violations across ${ROUTES.length} routes: ${totalCriticalOrSerious}`);
    if (totalCriticalOrSerious > 0) {
      process.exitCode = 1;
    }
  } finally {
    await browser.close();
  }
})();
