import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { POST } from '../src/app/api/consent/route';

async function run() {
  const origSecret = process.env.CONSENT_SIGNING_SECRET;
  const origNodeEnv = process.env.NODE_ENV;
  try {
    delete process.env.CONSENT_SIGNING_SECRET;
    (process.env as any).NODE_ENV = 'production';

    const req = new NextRequest('https://docunexa.pro.et/api/consent', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        host: 'docunexa.pro.et',
        origin: 'https://docunexa.pro.et',
      },
      body: JSON.stringify({ categories: { analytics: true, advertising: false } }),
    });

    const res = await POST(req);
    assert.equal(res.status, 503);
    const reqIdHeader = res.headers.get('x-request-id');
    assert.ok(reqIdHeader && reqIdHeader.length > 10, 'Response must include X-Request-Id header');
    const data = await res.json();
    assert.equal(data.error, 'Consent service is temporarily unavailable.');
    assert.equal(data.errorCode, 'CONSENT_SIGNING_UNAVAILABLE');
    assert.equal(data.requestId, reqIdHeader);
    assert.equal(JSON.stringify(data).includes('CONSENT_SIGNING_SECRET'), false);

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
