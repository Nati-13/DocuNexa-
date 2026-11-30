import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST } from '../src/app/api/consent/route';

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

    // 4. Token storage failure (offline test env with secret set) -> sanitized 503 with X-Request-Id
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

    console.log('✅ consent-api-redaction.test.ts PASSED');
  } finally {
    if (origSecret !== undefined) process.env.CONSENT_SIGNING_SECRET = origSecret;
    else delete process.env.CONSENT_SIGNING_SECRET;
    (process.env as any).NODE_ENV = origNodeEnv;
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
