import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';

process.env.DOCUNEXA_TEST_ENV = 'true';
(process.env as any).NODE_ENV = 'production';
process.env.CONSENT_SIGNING_SECRET = 'test_consent_signing_secret_minimum_32_chars_ok';

import { POST } from '../src/app/api/consent/route';
import {
  MemoryConsentRevocationStore,
  VERIFIED_CONSENT_COOKIE,
  hashTokenIdentifier,
  parseConsentTokenPayload,
  setConsentRevocationStore,
} from '../src/lib/consent/serverConsent';
import { resetInMemoryRateLimits } from '../src/lib/security/rateLimit';

const BASE_URL = 'https://docunexa.pro.et/api/consent';
const ORIGIN = 'https://docunexa.pro.et';

function makeRequest(
  body: unknown,
  options: {
    origin?: string;
    ip?: string;
    cookie?: string;
  } = {},
): NextRequest {
  const headers = new Headers({
    'content-type': 'application/json',
    host: 'docunexa.pro.et',
    'x-real-ip': options.ip || '192.0.2.10',
  });
  if (options.origin !== undefined) headers.set('origin', options.origin);
  if (options.cookie) headers.set('cookie', options.cookie);
  return new NextRequest(BASE_URL, {
    method: 'POST',
    headers,
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

async function run() {
  const store = new MemoryConsentRevocationStore();
  setConsentRevocationStore(store);
  resetInMemoryRateLimits();

  try {
    // Missing Origin and Fetch Metadata must not be accepted as same-origin.
    const missingOrigin = await POST(
      makeRequest({ categories: { analytics: true } }, { origin: undefined }),
    );
    assert.equal(missingOrigin.status, 403);
    const missingOriginData = await missingOrigin.json();
    assert.equal(missingOriginData.errorCode, 'CONSENT_UNTRUSTED_ORIGIN');

    // An oversized streamed body must be rejected before JSON parsing.
    const oversized = await POST(
      makeRequest('{"data":"' + 'x'.repeat(5 * 1024) + '"}', {
        origin: ORIGIN,
        ip: '192.0.2.11',
      }),
    );
    assert.equal(oversized.status, 413);

    // Issue one real test token, then try to withdraw with the same payload
    // and a forged signature. The database record must remain active.
    const saved = await POST(
      makeRequest(
        { categories: { necessary: true, analytics: true, advertising: false } },
        { origin: ORIGIN, ip: '192.0.2.12' },
      ),
    );
    assert.equal(saved.status, 200);
    const validToken = (saved as any).cookies.get(VERIFIED_CONSENT_COOKIE)?.value as string | undefined;
    assert.ok(validToken, 'A successful save must issue its token only in the HttpOnly cookie');

    const payload = parseConsentTokenPayload(validToken!);
    assert.ok(payload?.jti);
    const forgedToken = validToken!.replace(/\.[^.]+$/, '.forged-invalid-signature');

    const forgedWithdrawal = await POST(
      makeRequest(
        { action: 'withdraw', token: forgedToken },
        {
          origin: ORIGIN,
          ip: '192.0.2.13',
          cookie: `${VERIFIED_CONSENT_COOKIE}=${encodeURIComponent(forgedToken)}`,
        },
      ),
    );
    assert.equal(forgedWithdrawal.status, 200);
    assert.equal(forgedWithdrawal.headers.get('set-cookie')?.toLowerCase().includes('max-age=0'), true);
    const afterForgery = await store.getTokenStatus(hashTokenIdentifier(payload!.jti));
    assert.equal(afterForgery.status, 'active', 'A forged signature must never revoke or tombstone a real token');

    // The same authentic HttpOnly credential can be withdrawn successfully.
    const authenticWithdrawal = await POST(
      makeRequest(
        { action: 'withdraw' },
        {
          origin: ORIGIN,
          ip: '192.0.2.14',
          cookie: `${VERIFIED_CONSENT_COOKIE}=${encodeURIComponent(validToken!)}`,
        },
      ),
    );
    assert.equal(authenticWithdrawal.status, 200);
    const afterAuthenticWithdrawal = await store.getTokenStatus(hashTokenIdentifier(payload!.jti));
    assert.equal(afterAuthenticWithdrawal.status, 'revoked');

    // The persistent limiter is required for this endpoint. Its offline test
    // adapter is deterministic: twenty requests pass, the twenty-first is 429.
    resetInMemoryRateLimits();
    const rateLimitIp = '192.0.2.15';
    for (let index = 0; index < 20; index += 1) {
      const response = await POST(
        makeRequest(
          { categories: { necessary: true, analytics: false, advertising: false } },
          { origin: ORIGIN, ip: rateLimitIp },
        ),
      );
      assert.equal(response.status, 200, `request ${index + 1} should be within the rate limit`);
    }
    const limited = await POST(
      makeRequest(
        { categories: { necessary: true, analytics: false, advertising: false } },
        { origin: ORIGIN, ip: rateLimitIp },
      ),
    );
    assert.equal(limited.status, 429);
    assert.ok(Number(limited.headers.get('retry-after')) > 0);

    console.log('✅ consent-api-abuse-hardening.test.ts PASSED');
  } finally {
    setConsentRevocationStore(null);
    resetInMemoryRateLimits();
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
