/**
 * DocuNexa 2.0 — Phase 8 Group 6: Reusable Playwright Browser Acceptance Test
 *
 * Exercises the real Next.js application (http://localhost:3000) against
 * Supabase staging (geohojaknkovgecxgroa) using Playwright's bundled Chromium
 * with isolated browser contexts for Customer A, Customer B, and Anonymous.
 *
 * Zero production access, zero real payments, zero real emails.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';
import { createClient } from '@supabase/supabase-js';
import { generateEphemeralEd25519KeyPair } from '../src/lib/receipts/recordSigner';
import { generateEphemeralTestP12, verifyReceiptPdfSignature } from '../src/lib/receipts/pdfSigner';
import { SupabasePrivateReceiptStorageAdapter } from '../src/lib/receipts/storage';
import { createSupabaseReceiptRepository } from '../src/lib/receipts/serverIntegration';
import { issueReceiptForConfirmedOrder } from '../src/lib/receipts/receiptService';

function loadStagingEnv(): Record<string, string> {
  const envPath = path.resolve(process.cwd(), '.env.staging.local');
  if (!fs.existsSync(envPath)) {
    throw new Error('Missing .env.staging.local for staging browser acceptance');
  }
  const env: Record<string, string> = {};
  for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m) env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return env;
}

async function signInContextViaApi(
  ctx: import('playwright').BrowserContext,
  baseUrl: string,
  supabaseUrl: string,
  anonKey: string,
  projectRef: string,
  email: string,
  password: string
) {
  const client = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.session) throw new Error(`signInWithPassword failed for ${email}: ${error?.message}`);
  const cookieName = `sb-${projectRef}-auth-token`;
  const cookieValue = `base64-${Buffer.from(JSON.stringify(data.session)).toString('base64url')}`;
  await ctx.addCookies([
    {
      name: cookieName,
      value: cookieValue,
      domain: 'localhost',
      path: '/',
      httpOnly: false,
      sameSite: 'Lax',
    },
  ]);
  const page = await ctx.newPage();
  await page.goto(`${baseUrl}/`, { waitUntil: 'commit' });
  const authCheck = await page.evaluate(async () => {
    const r = await fetch('/api/account/receipts');
    const j = await r.json().catch(() => null);
    return { status: r.status, count: Array.isArray(j?.receipts) ? j.receipts.length : null, firstRef: j?.receipts?.[0]?.receipt_number || null };
  });
  if (authCheck.status !== 200) throw new Error(`Expected 200 from /api/account/receipts after session load, got ${authCheck.status}`);
  console.log(`✓ Authenticated /api/account/receipts check for ${email.split('@')[0]}: status=${authCheck.status}, count=${authCheck.count}, firstRef=${authCheck.firstRef}`);
  return page;
}

(async () => {
  console.log('--- RUNNING PHASE 8 GROUP 6: PLAYWRIGHT BROWSER ACCEPTANCE ---');
  const env = loadStagingEnv();
  const url = env.NEXT_PUBLIC_SUPABASE_URL || '';
  if (!url.includes('geohojaknkovgecxgroa') || url.includes('sztdcptdaxsqbazfbvhh')) {
    throw new Error('ABORTED: Target URL is not staging geohojaknkovgecxgroa');
  }
  console.log('✓ Verified staging target ref: geohojaknkovgecxgroa');

  process.env.DOCUNEXA_RECEIPT_ELIGIBLE_METHODS = 'polygon_usdt';
  const baseUrl = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000';

  // Verify prebuilt server is reachable
  const preCheck = await fetch(`${baseUrl}/verify-receipt?id=DNX-RCP-SMOKE&token=invalid`, {
    signal: AbortSignal.timeout(15000),
  });
  assert.equal(preCheck.status, 200, '/verify-receipt must return HTTP 200');
  console.log(`✓ Verified local server ${baseUrl} is ready (HTTP 200).`);

  const admin = createClient(url, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  const ts = Date.now();
  const emailA = `g6-pw-a-${ts}@example.invalid`;
  const emailB = `g6-pw-b-${ts}@example.invalid`;
  const pass = `PwStg!${ts}Aa`;
  const orderId = `ORD-G6-PW-${ts}`;

  let userAId: string | null = null;
  let userBId: string | null = null;
  let receiptId: string | null = null;
  let pdfPath: string | null = null;

  const browser = await chromium.launch({ headless: true });
  const consoleErrors: string[] = [];
  const failedRequests: string[] = [];

  try {
    // 1. Create synthetic staging users & confirmed eligible order
    const resA = await admin.auth.admin.createUser({ email: emailA, password: pass, email_confirm: true });
    const resB = await admin.auth.admin.createUser({ email: emailB, password: pass, email_confirm: true });
    if (resA.error || !resA.data.user || resB.error || !resB.data.user) {
      throw new Error(`Create synthetic users failed: ${resA.error?.message || resB.error?.message}`);
    }
    userAId = resA.data.user.id;
    userBId = resB.data.user.id;
    await admin.from('profiles').upsert([
      { id: userAId, email: emailA, plan: 'free' },
      { id: userBId, email: emailB, plan: 'free' },
    ]);

    await admin.from('payment_orders').insert({
      user_id: userAId,
      order_id: orderId,
      product: 'monthly',
      plan_id: 'monthly',
      payment_amount_usdt: 3.0042,
      currency: 'USDT',
      network: 'Polygon',
      destination_address: '0x1111111111111111111111111111111111111111',
      status: 'pending',
      expires_at: new Date(Date.now() + 1200_000).toISOString(),
    });

    const { data: confData, error: confErr } = await admin.rpc('confirm_payment_order', {
      p_order_id: orderId,
      p_bybit_deposit_id: `dep-pw-${ts}`,
      p_tx_id: `0xpw${ts}`,
      p_block_hash: `0xblkpw${ts}`,
      p_confirmations: 32,
      p_received_amount: 3.0042,
    });
    if (confErr || !confData?.success) {
      throw new Error(`confirm_payment_order failed: ${confErr?.message || confData?.error}`);
    }

    const stgKeyId = env.DOCUNEXA_RECEIPT_RECORD_SIGNING_KEY_ID || process.env.DOCUNEXA_RECEIPT_RECORD_SIGNING_KEY_ID;
    const stgPrivPem = (env.DOCUNEXA_RECEIPT_RECORD_SIGNING_PRIVATE_KEY_PEM || process.env.DOCUNEXA_RECEIPT_RECORD_SIGNING_PRIVATE_KEY_PEM || '').replace(/\\n/g, '\n');
    const stgPubKeys = JSON.parse(env.DOCUNEXA_RECEIPT_PUBLIC_KEYS_JSON || process.env.DOCUNEXA_RECEIPT_PUBLIC_KEYS_JSON || '{}');
    const kp = (stgKeyId && stgPrivPem && stgPubKeys[stgKeyId])
      ? { keyId: stgKeyId, privateKeyPem: stgPrivPem, publicKeyPem: stgPubKeys[stgKeyId] }
      : generateEphemeralEd25519KeyPair('pw-stg-k1');
    const testCert = generateEphemeralTestP12();
    const repo = createSupabaseReceiptRepository(admin);
    const storage = new SupabasePrivateReceiptStorageAdapter(admin);

    const issued = await issueReceiptForConfirmedOrder(
      {
        orderId,
        userId: userAId,
        customerEmail: emailA,
        status: 'confirmed',
        paymentMethod: 'polygon_usdt',
        network: 'Polygon',
        currency: 'USDT',
        amountExact: '3.0042',
        planId: 'monthly',
        txId: `0xpw${ts}`,
        createdAt: new Date().toISOString(),
        confirmedAt: new Date().toISOString(),
      },
      {
        repo,
        storage,
        recordKeyRing: {
          activeKeyId: kp.keyId,
          privateKeyPem: kp.privateKeyPem,
          publicKeysById: { [kp.keyId]: kp.publicKeyPem },
        },
        pdfCert: testCert,
        bypassFeatureFlagForTest: true,
      }
    );
    receiptId = issued.receipt.id;
    pdfPath = issued.receipt.pdf_storage_path;
    console.log(`✓ Issued synthetic staging receipt ${issued.receipt.receipt_number} (id=${receiptId}, ownerMatch=${issued.receipt.user_id === userAId}).`);

    // 2. Customer A — Desktop & Mobile Browser Journey (authenticated via official Supabase Auth API)
    const ctxA = await browser.newContext({ viewport: { width: 1280, height: 800 }, acceptDownloads: true });
    const pageA = await signInContextViaApi(ctxA, baseUrl, env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, 'geohojaknkovgecxgroa', emailA, pass);
    pageA.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`[A] ${m.text()}`); });
    pageA.on('requestfailed', (req) => failedRequests.push(`[A] ${req.url()} ${req.failure()?.errorText}`));
    const receiptApiResponses: Array<{ status: number; count: number | null; bodySnippet: string }> = [];
    pageA.on('response', async (res) => {
      if (res.url().includes('/api/account/receipts') && !res.url().includes('/download')) {
        try {
          const text = await res.text();
          let count: number | null = null;
          try { const j = JSON.parse(text); if (Array.isArray(j?.receipts)) count = j.receipts.length; } catch {}
          receiptApiResponses.push({ status: res.status(), count, bodySnippet: text.slice(0, 120) });
        } catch {}
      }
    });

    await pageA.goto(`${baseUrl}/account`, { waitUntil: 'commit' });
    await Promise.race([
      pageA.getByRole('heading', { name: /Official Payment Receipts/i }).waitFor({ timeout: 15000 }),
      pageA.getByText(/Updated Legal Agreements/i).waitFor({ timeout: 15000 }),
    ]);
    if (pageA.url().includes('/accept-terms')) {
      await pageA.waitForLoadState('networkidle');
      await pageA.locator('#terms-checkbox').check();
      await pageA.locator('#privacy-checkbox').check();
      await pageA.waitForFunction(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => /Accept and Continue/i.test(b.textContent || ''));
        return btn && !btn.disabled;
      }, { timeout: 10000 });
      await pageA.getByRole('button', { name: /Accept and Continue/i }).click();
      await pageA.getByRole('heading', { name: /Official Payment Receipts/i }).waitFor({ timeout: 15000 });
    }
    const receiptCell = pageA.getByText(issued.receipt.receipt_number);
    try {
      await receiptCell.waitFor({ timeout: 15000 });
    } catch (e) {
      console.error('Receipt API responses observed on pageA:', JSON.stringify(receiptApiResponses));
      console.error('Account page URL at timeout:', pageA.url());
      console.error('Console errors:', consoleErrors);
      console.error('Failed requests:', failedRequests);
      throw e;
    }
    console.log('✓ /api/account/receipts responses observed:', JSON.stringify(receiptApiResponses));

    const bodyA = await pageA.locator('body').innerText();
    assert.ok(bodyA.includes('3.0042 USDT'), 'AccountView must display exact amount');
    assert.ok(bodyA.includes('ISSUED'), 'AccountView must display ISSUED status');

    // Mobile viewport check
    await pageA.setViewportSize({ width: 390, height: 844 });
    await receiptCell.waitFor({ state: 'visible', timeout: 5000 });
    await pageA.setViewportSize({ width: 1280, height: 800 });

    // Download PDF via actual click
    const downloadLink = pageA.locator(`a[aria-label="Download PDF receipt ${issued.receipt.receipt_number}"]`);
    const hrefAttr = await downloadLink.getAttribute('href');
    assert.ok(hrefAttr && hrefAttr.startsWith('/api/account/receipts/'), 'Download href must use authenticated API');

    const [download] = await Promise.all([
      pageA.waitForEvent('download', { timeout: 15000 }),
      downloadLink.click(),
    ]);
    const dlPath = await download.path();
    assert.ok(dlPath, 'Downloaded file path must exist');
    const dlBytes = fs.readFileSync(dlPath!);
    assert.ok(dlBytes.subarray(0, 5).toString('latin1').startsWith('%PDF-'), 'Downloaded file must be a valid PDF');
    const dlSha256 = crypto.createHash('sha256').update(dlBytes).digest('hex');
    assert.equal(dlSha256, issued.receipt.pdf_sha256, 'Downloaded PDF SHA-256 must match authoritative receipt');
    const pdfSig = verifyReceiptPdfSignature(dlBytes);
    assert.equal(pdfSig.valid, true, 'Downloaded PDF PKCS#7 signature must verify');
    assert.equal(pdfSig.isSelfSigned, true, 'Test cert must remain explicitly self-signed (untrusted)');

    // Open verification link from AccountView
    const verifyLink = pageA.locator(`a[aria-label="Open public verification for receipt ${issued.receipt.receipt_number}"]`);
    const [verifyPopup] = await Promise.all([
      ctxA.waitForEvent('page', { timeout: 15000 }),
      verifyLink.click(),
    ]);
    await verifyPopup.waitForLoadState('domcontentloaded');
    await verifyPopup.getByText('Payment Receipt Verification').waitFor({ timeout: 15000 });
    const verifyText = await verifyPopup.locator('body').innerText();
    assert.ok(verifyText.includes('Payment Receipt Verification'), 'Verify page must render heading');
    assert.ok(verifyText.includes('Verification Reference Required'), 'ID-only AccountView verify link must safely prompt for QR token');
    assert.ok(!verifyText.includes(emailA) && !verifyText.includes(userAId!), 'Verify page must expose zero PII');
    await ctxA.close();
    console.log('✓ Customer A desktop/mobile /account, PDF download SHA-256/signature, & verify link passed.');

    // 3. Customer B — Isolation (authenticated via official Supabase Auth API)
    const ctxB = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pageB = await signInContextViaApi(ctxB, baseUrl, env.NEXT_PUBLIC_SUPABASE_URL, env.NEXT_PUBLIC_SUPABASE_ANON_KEY, 'geohojaknkovgecxgroa', emailB, pass);

    await pageB.goto(`${baseUrl}/account`, { waitUntil: 'commit' });
    await Promise.race([
      pageB.getByText('No official payment receipts issued yet.').waitFor({ timeout: 15000 }),
      pageB.getByText(/Updated Legal Agreements/i).waitFor({ timeout: 15000 }),
    ]);
    if (pageB.url().includes('/accept-terms')) {
      await pageB.waitForLoadState('networkidle');
      await pageB.locator('#terms-checkbox').check();
      await pageB.locator('#privacy-checkbox').check();
      await pageB.waitForFunction(() => {
        const btn = Array.from(document.querySelectorAll('button')).find((b) => /Accept and Continue/i.test(b.textContent || ''));
        return btn && !btn.disabled;
      }, { timeout: 10000 });
      await pageB.getByRole('button', { name: /Accept and Continue/i }).click();
      await pageB.getByText('No official payment receipts issued yet.').waitFor({ timeout: 15000 });
    }
    const bodyB = await pageB.locator('body').innerText();
    assert.ok(!bodyB.includes(issued.receipt.receipt_number), 'Customer B must never see Customer A receipt');

    const dlStatusB = await pageB.evaluate(
      (id) => fetch(`/api/account/receipts/${id}/download`).then((r) => r.status),
      receiptId
    );
    assert.equal(dlStatusB, 404, 'Customer B direct download must return 404');
    await ctxB.close();
    console.log('✓ Customer B isolation & cross-account download denial (404) passed.');

    // 4. Anonymous Visitor
    const ctxAnon = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    const pageAnon = await ctxAnon.newPage();
    await pageAnon.goto(
      `${baseUrl}/verify-receipt?id=${encodeURIComponent(issued.receipt.receipt_number)}&token=${encodeURIComponent(issued.verificationToken!)}`,
      { waitUntil: 'domcontentloaded' }
    );
    await pageAnon.getByText(issued.receipt.receipt_number).waitFor({ timeout: 15000 });
    const anonVerifyText = await pageAnon.locator('body').innerText();
    assert.ok(anonVerifyText.includes(issued.receipt.receipt_number), 'Public /verify-receipt must identify receipt');
    assert.ok(/authentic/i.test(anonVerifyText) && /confirmed/i.test(anonVerifyText), 'Public /verify-receipt with valid token must display authentic & confirmed');
    assert.ok(!anonVerifyText.includes(emailA) && !anonVerifyText.includes(userAId!), 'Public /verify-receipt must not expose customer PII');

    // Invalid token check
    await pageAnon.goto(
      `${baseUrl}/verify-receipt?id=${encodeURIComponent(issued.receipt.receipt_number)}&token=invalid-token-000`,
      { waitUntil: 'domcontentloaded' }
    );
    await pageAnon.getByText('Invalid or Not Found').waitFor({ timeout: 15000 });
    const invalidVerifyText = await pageAnon.locator('body').innerText();
    assert.ok(!invalidVerifyText.includes(emailA), 'Invalid /verify-receipt must not expose customer email');

    const anonStatuses = await pageAnon.evaluate(async (id) => {
      const l = await fetch('/api/account/receipts').then((r) => r.status);
      const d = await fetch(`/api/account/receipts/${id}/download`).then((r) => r.status);
      return { l, d };
    }, receiptId);
    assert.equal(anonStatuses.l, 401, 'Anonymous /api/account/receipts must return 401');
    assert.equal(anonStatuses.d, 401, 'Anonymous PDF download must return 401');
    await ctxAnon.close();
    console.log('✓ Anonymous visitor denial (401) & public /verify-receipt zero-PII passed.');

    console.log(`Console errors: ${consoleErrors.length}, Failed requests: ${failedRequests.length}`);
    console.log('--- ALL GROUP 6 PLAYWRIGHT BROWSER ACCEPTANCE TESTS PASSED ---');
  } finally {
    await browser.close();
    if (pdfPath) await admin.storage.from('payment-receipts').remove([pdfPath]);
    if (receiptId) {
      await admin.from('payment_receipt_events').delete().eq('receipt_id', receiptId);
      await admin.from('payment_receipts').delete().eq('id', receiptId);
    }
    await admin.from('receipt_issuance_jobs').delete().eq('order_id', orderId);
    await admin.from('payment_orders').delete().eq('order_id', orderId);
    if (userAId) {
      await admin.from('profiles').delete().eq('id', userAId);
      await admin.auth.admin.deleteUser(userAId);
    }
    if (userBId) {
      await admin.from('profiles').delete().eq('id', userBId);
      await admin.auth.admin.deleteUser(userBId);
    }
    console.log(`✓ Cleaned up all disposable Playwright synthetic fixtures (ts=${ts}).`);
  }
})();

