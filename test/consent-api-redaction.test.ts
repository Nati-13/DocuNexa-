import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST } from '../src/app/api/consent/route';
import {
  MemoryConsentRevocationStore,
  createSignedConsentToken,
  hashTokenIdentifier,
  parseConsentTokenPayload,
  setConsentRevocationStore,
  VERIFIED_CONSENT_COOKIE,
} from '../src/lib/consent/serverConsent';

async function run() {
  const origSecret = process.env.CONSENT_SIGNING_SECRET;
  const origNodeEnv = process.env.NODE_ENV;
  try {
    (process.env as any).NODE_ENV = 'production';

    // 1. Untrusted origin -> 403 with X-Request-Id
    const badOriginReq = new NextRequest('https://docunexa.pro.et/api/consent', {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'docunexa.pro.et', origin: 'https://evil.example' },
      body: JSON.stringify({ categories: { analytics: true } }),
    });
    const badOriginRes = await POST(badOriginReq);
    assert.equal(badOriginRes.status, 403);
    assert.ok(badOriginRes.headers.get('x-request-id'));
    const badOriginData = await badOriginRes.json();
    assert.equal(badOriginData.errorCode, 'CONSENT_UNTRUSTED_ORIGIN');
    assert.equal(badOriginData.requestId, badOriginRes.headers.get('x-request-id'));

    // 2. Invalid JSON -> 400 with X-Request-Id
    const badJsonReq = new NextRequest('https://docunexa.pro.et/api/consent', {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'docunexa.pro.et', origin: 'https://docunexa.pro.et' },
      body: '{invalid-json',
    });
    const badJsonRes = await POST(badJsonReq);
    assert.equal(badJsonRes.status, 400);
    assert.ok(badJsonRes.headers.get('x-request-id'));
    const badJsonData = await badJsonRes.json();
    assert.equal(badJsonData.errorCode, 'CONSENT_INVALID_JSON');
    assert.equal(badJsonData.requestId, badJsonRes.headers.get('x-request-id'));

    // 3. Missing CONSENT_SIGNING_SECRET -> sanitized 503 with X-Request-Id
    delete process.env.CONSENT_SIGNING_SECRET;
    const req = new NextRequest('https://docunexa.pro.et/api/consent', {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'docunexa.pro.et', origin: 'https://docunexa.pro.et' },
      body: JSON.stringify({ categories: { analytics: true, advertising: false } }),
    });
    const res = await POST(req);
    assert.equal(res.status, 503);
    const reqIdHeader = res.headers.get('x-request-id');
    assert.ok(reqIdHeader && reqIdHeader.length > 10);
    const data = await res.json();
    assert.equal(data.error, 'Consent service is temporarily unavailable.');
    assert.equal(data.errorCode, 'CONSENT_SIGNING_UNAVAILABLE');
    assert.equal(data.requestId, reqIdHeader);
    assert.equal(JSON.stringify(data).includes('CONSENT_SIGNING_SECRET'), false);

    // 4. Token storage failure -> sanitized 503 with X-Request-Id
    process.env.CONSENT_SIGNING_SECRET = 'test_consent_signing_secret_minimum_32_chars_ok';
    const storageFailReq = new NextRequest('https://docunexa.pro.et/api/consent', {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'docunexa.pro.et', origin: 'https://docunexa.pro.et' },
      body: JSON.stringify({ categories: { analytics: true, advertising: false } }),
    });
    const storageFailRes = await POST(storageFailReq);
    assert.equal(storageFailRes.status, 503);
    assert.ok(storageFailRes.headers.get('x-request-id'));
    const storageFailData = await storageFailRes.json();
    assert.equal(storageFailData.error, 'Consent service is temporarily unavailable.');
    assert.equal(storageFailData.errorCode, 'CONSENT_SERVICE_UNAVAILABLE');
    assert.equal(storageFailData.requestId, storageFailRes.headers.get('x-request-id'));

    // 5. Successful save -> HttpOnly, Secure, SameSite=Lax cookie; never print or assert its value.
    const successStore = new MemoryConsentRevocationStore();
    setConsentRevocationStore(successStore);
    const successReq = new NextRequest('https://docunexa.pro.et/api/consent', {
      method: 'POST',
      headers: { 'content-type': 'application/json', host: 'docunexa.pro.et', origin: 'https://docunexa.pro.et' },
      body: JSON.stringify({ categories: { analytics: false, advertising: false } }),
    });
    const successRes = await POST(successReq);
    assert.equal(successRes.status, 200);
    assert.ok(successRes.headers.get('x-request-id'));
    const successData = await successRes.json();
    assert.equal(successData.success, true);
    assert.equal(successData.requestId, successRes.headers.get('x-request-id'));
    // The signed credential must be delivered only via the HttpOnly cookie, never JSON.
    assert.equal(Object.hasOwn(successData, 'token'), false);
    const setCookie = successRes.headers.get('set-cookie') || '';
    assert.match(setCookie, new RegExp(VERIFIED_CONSENT_COOKIE + '='));
    assert.match(setCookie, /HttpOnly/i);
    assert.match(setCookie, /Secure/i);
    assert.match(setCookie, /SameSite=Lax/i);

    // 6. A stale preference update -> sanitized 409 conflict with matching request ID.
    const conflictStore = new MemoryConsentRevocationStore();
    const currentToken = createSignedConsentToken(
      { necessary: true, analytics: true, advertising: false },
      process.env.CONSENT_SIGNING_SECRET
    );
    const currentPayload = parseConsentTokenPayload(currentToken);
    assert.ok(currentPayload?.jti);
    await conflictStore.replaceTokenAtomically({
      newTokenHash: hashTokenIdentifier(currentPayload!.jti),
      categories: currentPayload!.cat,
      expiresAtSec: currentPayload!.exp,
      preferenceSequenceMs: Date.now() + 30_000,
    });
    setConsentRevocationStore(conflictStore);
    const conflictReq = new NextRequest('https://docunexa.pro.et/api/consent', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        host: 'docunexa.pro.et',
        origin: 'https://docunexa.pro.et',
        cookie: `${VERIFIED_CONSENT_COOKIE}=${encodeURIComponent(currentToken)}`,
      },
      body: JSON.stringify({
        categories: { analytics: false, advertising: false },
        clientUpdatedAt: Date.now() - 30_000,
      }),
    });
    const conflictRes = await POST(conflictReq);
    assert.equal(conflictRes.status, 409);
    assert.ok(conflictRes.headers.get('x-request-id'));
    const conflictData = await conflictRes.json();
    assert.equal(conflictData.errorCode, 'CONSENT_PREFERENCE_CONFLICT');
    assert.equal(conflictData.conflict, true);
    assert.equal(conflictData.requestId, conflictRes.headers.get('x-request-id'));
    assert.equal(JSON.stringify(conflictData).includes(currentToken), false);

    // 7. Withdrawal revocation exception -> sanitized 503; no cookie-clearing success response.
    const withdrawalToken = createSignedConsentToken(
      { necessary: true, analytics: true, advertising: false },
      process.env.CONSENT_SIGNING_SECRET
    );
    setConsentRevocationStore({
      recordActiveToken: async () => undefined,
      revokeToken: async () => { throw new Error('synthetic internal database failure detail'); },
      getTokenStatus: async () => ({ status: 'not_found' }),
    });
    const withdrawalReq = new NextRequest('https://docunexa.pro.et/api/consent', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        host: 'docunexa.pro.et',
        origin: 'https://docunexa.pro.et',
        cookie: `${VERIFIED_CONSENT_COOKIE}=${encodeURIComponent(withdrawalToken)}`,
      },
      body: JSON.stringify({ action: 'withdraw' }),
    });
    const withdrawalRes = await POST(withdrawalReq);
    assert.equal(withdrawalRes.status, 503);
    assert.ok(withdrawalRes.headers.get('x-request-id'));
    const withdrawalData = await withdrawalRes.json();
    assert.equal(withdrawalData.errorCode, 'CONSENT_REVOKE_UNAVAILABLE');
    assert.equal(withdrawalData.error, 'Consent service is temporarily unavailable.');
    assert.equal(withdrawalData.requestId, withdrawalRes.headers.get('x-request-id'));
    assert.equal(JSON.stringify(withdrawalData).includes('synthetic internal database failure detail'), false);

    console.log('✅ consent-api-redaction.test.ts PASSED');
  } finally {
    setConsentRevocationStore(null);
    if (origSecret !== undefined) process.env.CONSENT_SIGNING_SECRET = origSecret;
    else delete process.env.CONSENT_SIGNING_SECRET;
    (process.env as any).NODE_ENV = origNodeEnv;
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
