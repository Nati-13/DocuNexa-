import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  CONSENT_STORAGE_KEY,
  SERVER_CONSENT_COOKIE_NAME,
  CURRENT_LEGAL_POLICY_VERSION,
  CURRENT_CONSENT_VERSION,
  DEFAULT_PREFERENCES,
  CookiePreferences,
  StoredConsent,
  getStoredConsent,
  saveConsent,
  acceptAllCookies,
  rejectNonEssentialCookies,
  withdrawConsent,
  hasConsentFor,
  onConsentChange,
  getClientConsentToken,
  syncVerifiedConsentWithServer,
} from '../src/lib/consent/cookieConsent';
import { isMonetagServiceWorker } from '../src/components/ads/MonetagController';
import { NextRequest } from 'next/server';
import {
  createSignedConsentToken,
  verifySignedConsentToken,
  verifyServerConsent,
  recordConsentTokenIssuance,
  revokeConsentToken,
  replaceConsentToken,
  parseConsentTokenPayload,
  hasServerVerifiedAnalyticsConsent,
  isAllowedConsentOrigin,
  ConsentPreferenceConflictError,
  VERIFIED_CONSENT_COOKIE,
  getConsentSigningSecret,
  setConsentRevocationStore,
  MemoryConsentRevocationStore,
  hashTokenIdentifier,
  revokeConsentTokenAtomically,
} from '../src/lib/consent/serverConsent';
import { POST as consentPOST } from '../src/app/api/consent/route';
import { POST as analyticsTrackPOST } from '../src/app/api/analytics/track/route';

function getConsentTokenFromHttpOnlyCookie(response: any): string {
  const token = response.cookies?.get(VERIFIED_CONSENT_COOKIE)?.value as string | undefined;
  assert.ok(token, 'Consent token must be issued through the HttpOnly cookie, not response JSON');
  return token;
}

const ROOT = path.resolve(__dirname, '..');

console.log('--- RUNNING PHASE 8 GROUP 2: COOKIE CONSENT & PRE-CONSENT PROTECTION TESTS ---');

// Mock localStorage, document, and window CustomEvent for Node.js test environment
class MockLocalStorage {
  private store: Record<string, string> = {};

  getItem(key: string): string | null {
    return this.store[key] ?? null;
  }

  setItem(key: string, value: string): void {
    this.store[key] = String(value);
  }

  removeItem(key: string): void {
    delete this.store[key];
  }

  clear(): void {
    this.store = {};
  }
}

const mockStorage = new MockLocalStorage();
(global as any).localStorage = mockStorage;

(global as any).document = {
  cookie: '',
};

const listeners: Record<string, Function[]> = {};
(global as any).window = {
  location: { origin: 'https://docunexa.pro.et' },
  dispatchEvent: (event: any) => {
    const list = listeners[event.type] || [];
    list.forEach((cb) => cb(event));
    return true;
  },
  addEventListener: (type: string, cb: Function) => {
    listeners[type] = listeners[type] || [];
    listeners[type].push(cb);
  },
  removeEventListener: (type: string, cb: Function) => {
    if (listeners[type]) {
      listeners[type] = listeners[type].filter((fn) => fn !== cb);
    }
  },
};

(global as any).CustomEvent = class CustomEvent {
  type: string;
  detail: any;
  constructor(type: string, options?: any) {
    this.type = type;
    this.detail = options?.detail;
  }
};

(global as any).StorageEvent = class StorageEvent {
  key: string;
  newValue: string | null;
  oldValue: string | null;
  constructor(type: string, init?: any) {
    this.key = init?.key;
    this.newValue = init?.newValue;
    this.oldValue = init?.oldValue;
  }
};

// Functions are statically imported at top level


// Test 1: Default-Deny behavior when no consent is stored
console.log('Test 1: Default-Deny behavior for non-essential tracking');
{
  mockStorage.clear();
  assert.equal(getStoredConsent(), null, 'Should return null when no consent stored');
  assert.equal(hasConsentFor('necessary'), true, 'Strictly necessary cookies are always allowed');
  assert.equal(hasConsentFor('analytics'), false, 'Analytics must default to FALSE (Default-Deny)');
  assert.equal(hasConsentFor('advertising'), false, 'Advertising must default to FALSE (Default-Deny)');
  console.log('✓ Test 1 Passed: Default-Deny verified for non-essential tracking.');
}

// Test 2: Accept All Cookies
console.log('Test 2: Accept All Cookies grants all categories');
{
  mockStorage.clear();
  const consent = acceptAllCookies();
  assert.equal(consent.status, 'all');
  assert.equal(consent.policyVersion, CURRENT_LEGAL_POLICY_VERSION);
  assert.equal(consent.categories.necessary, true);
  assert.equal(consent.categories.analytics, true);
  assert.equal(consent.categories.advertising, true);

  assert.equal(hasConsentFor('analytics'), true);
  assert.equal(hasConsentFor('advertising'), true);
  assert.ok(document.cookie.includes('docunexa_consent='), 'Must write server-readable consent cookie');
  console.log('✓ Test 2 Passed: Accept All functionality verified.');
}

// Test 3: Reject Non-Essential Cookies
console.log('Test 3: Reject Non-Essential Cookies disables tracking');
{
  mockStorage.clear();
  const consent = rejectNonEssentialCookies();
  assert.equal(consent.status, 'rejected');
  assert.equal(consent.categories.necessary, true);
  assert.equal(consent.categories.analytics, false);
  assert.equal(consent.categories.advertising, false);

  assert.equal(hasConsentFor('necessary'), true);
  assert.equal(hasConsentFor('analytics'), false);
  assert.equal(hasConsentFor('advertising'), false);
  console.log('✓ Test 3 Passed: Reject Non-Essential verified.');
}

// Test 4: Customize Preferences (Granular opt-in)
console.log('Test 4: Granular customization');
{
  mockStorage.clear();
  const consent = saveConsent({ analytics: true, advertising: false }, 'customized');
  assert.equal(consent.status, 'customized');
  assert.equal(consent.categories.necessary, true);
  assert.equal(consent.categories.analytics, true);
  assert.equal(consent.categories.advertising, false);

  assert.equal(hasConsentFor('analytics'), true);
  assert.equal(hasConsentFor('advertising'), false);
  console.log('✓ Test 4 Passed: Granular preference customization verified.');
}

// Test 5: Consent Withdrawal resets to Default-Deny
console.log('Test 5: Consent withdrawal');
{
  acceptAllCookies();
  assert.equal(hasConsentFor('advertising'), true);

  withdrawConsent();
  assert.equal(getStoredConsent(), null, 'Storage must be cleared on withdrawal');
  assert.equal(hasConsentFor('analytics'), false, 'Analytics resets to denied');
  assert.equal(hasConsentFor('advertising'), false, 'Advertising resets to denied');
  console.log('✓ Test 5 Passed: Consent withdrawal verified.');
}

// Test 6: Event Broadcast & Listeners
console.log('Test 6: Consent change event dispatching');
{
  let receivedConsent: any = undefined;
  const unsubscribe = onConsentChange((updated: any) => {
    receivedConsent = updated;
  });

  acceptAllCookies();
  assert.ok(receivedConsent, 'Listener must receive updated consent');
  assert.equal(receivedConsent.status, 'all');

  withdrawConsent();
  assert.equal(receivedConsent, null, 'Listener receives null on withdrawal');
  unsubscribe();
  console.log('✓ Test 6 Passed: Consent event broadcasting verified.');
}

// Test 7: Source Code Inspection: MonetagZone Pre-Consent Blocking
console.log('Test 7: MonetagZone gates script execution behind advertising consent');
{
  const monetagZoneContent = fs.readFileSync(
    path.join(ROOT, 'src/components/ads/MonetagZone.tsx'),
    'utf8'
  );

  assert.match(
    monetagZoneContent,
    /hasConsentFor\(['"]advertising['"]\)/,
    'MonetagZone must check advertising consent'
  );
  assert.match(
    monetagZoneContent,
    /if\s*\(!hasAdConsent\)\s*\{\s*return null;\s*\}/,
    'MonetagZone must return null when ad consent is false'
  );
  console.log('✓ Test 7 Passed: MonetagZone strict pre-consent blocking verified.');
}

// Test 8: Source Code Inspection: MonetagController Cleanup
console.log('Test 8: MonetagController triggers cleanup when ad consent is false');
{
  const controllerContent = fs.readFileSync(
    path.join(ROOT, 'src/components/ads/MonetagController.tsx'),
    'utf8'
  );

  assert.match(
    controllerContent,
    /hasConsentFor\(['"]advertising['"]\)/,
    'MonetagController must check advertising consent'
  );
  assert.match(
    controllerContent,
    /shouldSuppressAds\s*=\s*isAdFree\s*\|\|\s*isExcluded\s*\|\|\s*!hasAdConsent/,
    'MonetagController must suppress ads when consent is denied'
  );
  assert.match(
    controllerContent,
    /isMonetagServiceWorker\(scriptUrl\)/,
    'MonetagController must positively verify Monetag identity before unregistering'
  );
  console.log('✓ Test 8 Passed: MonetagController cleanup verified.');
}

// Test 9: Source Code Inspection: AnalyticsTracker Pre-Consent Blocking
console.log('Test 9: AnalyticsTracker gates telemetry behind analytics consent');
{
  const analyticsContent = fs.readFileSync(
    path.join(ROOT, 'src/components/analytics/AnalyticsTracker.tsx'),
    'utf8'
  );

  assert.match(
    analyticsContent,
    /hasConsentFor\(['"]analytics['"]\)/,
    'AnalyticsTracker must check analytics consent'
  );
  assert.match(
    analyticsContent,
    /if\s*\(!hasAnalyticsConsent\)\s*return;/,
    'AnalyticsTracker must return early when analytics consent is false'
  );
  assert.match(
    analyticsContent,
    /'x-docunexa-consent':\s*consentToken/,
    'AnalyticsTracker must send server-readable consent header'
  );
  console.log('✓ Test 9 Passed: AnalyticsTracker pre-consent blocking verified.');
}

// Test 10: Layout and Footer Integration
console.log('Test 10: CookieConsentBanner in layout and CookiePreferencesButton in footer');
{
  const layoutContent = fs.readFileSync(path.join(ROOT, 'src/app/layout.tsx'), 'utf8');
  assert.match(
    layoutContent,
    /<CookieConsentBanner\s*\/>/,
    'Root layout must mount CookieConsentBanner'
  );

  const footerContent = fs.readFileSync(path.join(ROOT, 'src/components/layout/Footer.tsx'), 'utf8');
  assert.match(
    footerContent,
    /<CookiePreferencesButton\s*\/>/,
    'Footer must include persistent CookiePreferencesButton'
  );
  console.log('✓ Test 10 Passed: Layout and Footer integration verified.');
}

// Test 11: Service Worker Isolation (isMonetagServiceWorker)
console.log('Test 11: Monetag versus Application Service Worker Identification');
{
  // 1. Positive identification for Monetag workers
  assert.equal(isMonetagServiceWorker('https://3nbf4.com/act/files/service-worker.min.js?r=sw'), true);
  assert.equal(isMonetagServiceWorker('https://quge5.com/sw.js'), true);
  assert.equal(isMonetagServiceWorker('https://al5sm.com/sw.js'), true);
  assert.equal(isMonetagServiceWorker('https://docunexa.pro.et/sw.js?r=sw'), true);
  assert.equal(isMonetagServiceWorker('https://docunexa.pro.et/monetag-sw.js'), true);

  // 2. Strict protection: Standard application PWA workers are NEVER matched
  assert.equal(isMonetagServiceWorker('https://docunexa.pro.et/sw.js'), false, 'Standard PWA /sw.js must NOT match');
  assert.equal(isMonetagServiceWorker('/sw.js'), false, 'Relative /sw.js must NOT match');
  assert.equal(isMonetagServiceWorker('https://docunexa.pro.et/workbox-123.js'), false);
  assert.equal(isMonetagServiceWorker(''), false);
  assert.equal(isMonetagServiceWorker(null as any), false);
  console.log('✓ Test 11 Passed: Monetag vs application service worker isolation verified.');
}

// Test 12: Cross-Tab Storage Event Synchronization
console.log('Test 12: Cross-tab consent synchronization via StorageEvent');
{
  let crossTabConsent: any = undefined;
  const unsubscribe = onConsentChange((updated: any) => {
    crossTabConsent = updated;
  });

  // Simulate another tab saving consent to localStorage
  const simulatedStorageEvent = {
    key: CONSENT_STORAGE_KEY,
    newValue: JSON.stringify({
      version: CURRENT_CONSENT_VERSION,
      policyVersion: CURRENT_LEGAL_POLICY_VERSION,
      timestamp: new Date().toISOString(),
      categories: { necessary: true, analytics: true, advertising: false },
      status: 'customized',
    }),
  };

  const storageHandler = (listeners['storage'] || [])[0];
  assert.ok(storageHandler, 'Must register storage event listener for cross-tab sync');
  storageHandler(simulatedStorageEvent);

  assert.ok(crossTabConsent, 'Cross-tab listener must receive updated consent');
  assert.equal(crossTabConsent.status, 'customized');
  assert.equal(crossTabConsent.categories.analytics, true);
  assert.equal(crossTabConsent.categories.advertising, false);

  // Simulate withdrawal in another tab
  storageHandler({ key: CONSENT_STORAGE_KEY, newValue: null });
  assert.equal(crossTabConsent, null, 'Must receive null on cross-tab withdrawal');

  unsubscribe();
  console.log('✓ Test 12 Passed: Cross-tab consent synchronization verified.');
}

// Test 13: Server-Side Analytics Consent Enforcement
console.log('Test 13: Server-side analytics endpoint verifies consent');
{
  const routeContent = fs.readFileSync(
    path.join(ROOT, 'src/app/api/analytics/track/route.ts'),
    'utf8'
  );

  assert.match(
    routeContent,
    /x-docunexa-consent|docunexa_consent/,
    'Route must inspect server-readable consent header or cookie'
  );
  assert.match(
    routeContent,
    /hasAnalyticsConsent/,
    'Route must validate analytics consent before processing'
  );
  assert.match(
    routeContent,
    /ANALYTICS_CONSENT_REQUIRED/,
    'Route must reject requests lacking affirmative analytics consent'
  );
  console.log('✓ Test 13 Passed: Server-side analytics consent enforcement verified.');
}

// Ensure test signing secret is populated (minimum 32 characters / 256 bits)
const TEST_SIGNING_SECRET = 'unit-test-consent-signing-secret-key-32-chars-long!';
process.env.CONSENT_SIGNING_SECRET = TEST_SIGNING_SECRET;

async function runServerConsentSecurityTests() {
  const memoryStore = new MemoryConsentRevocationStore();
  setConsentRevocationStore(memoryStore);

  // Test 14: Valid Signed Analytics Consent Accepted with Active Server Record
  console.log('Test 14: Valid signed analytics consent token creation and verification');
  {
    const token = createSignedConsentToken({
      necessary: true,
      analytics: true,
      advertising: false,
    });

    // Record issuance in server store
    await recordConsentTokenIssuance(token);

    const verification = await verifyServerConsent(token);
    assert.equal(verification.valid, true, 'Valid active token must verify successfully');
    assert.equal(verification.payload?.cat.necessary, true);
    assert.equal(verification.payload?.cat.analytics, true);
    assert.equal(verification.payload?.cat.advertising, false);
    assert.ok(verification.payload?.jti, 'Token must contain cryptographically random jti identifier');

    // Check request helper
    const mockReq = {
      cookies: { get: (name: string) => (name === VERIFIED_CONSENT_COOKIE ? { value: token } : undefined) },
    };
    assert.equal(
      await hasServerVerifiedAnalyticsConsent(mockReq),
      true,
      'Must authorize analytics with valid active token'
    );
    console.log('✓ Test 14 Passed: Valid signed analytics consent token verified.');
  }

  // Test 15: Advertising-Only Consent Rejected
  console.log('Test 15: Advertising-only consent rejected for analytics');
  {
    const adsOnlyToken = createSignedConsentToken({
      necessary: true,
      analytics: false,
      advertising: true,
    });

    await recordConsentTokenIssuance(adsOnlyToken);

    const verification = await verifyServerConsent(adsOnlyToken);
    assert.equal(verification.valid, true, 'Ads-only token is cryptographically valid and active');
    assert.equal(verification.payload?.cat.analytics, false);

    const mockReq = {
      cookies: { get: (name: string) => (name === VERIFIED_CONSENT_COOKIE ? { value: adsOnlyToken } : undefined) },
    };
    assert.equal(
      await hasServerVerifiedAnalyticsConsent(mockReq),
      false,
      'Advertising consent alone must NEVER authorize analytics'
    );
    console.log('✓ Test 15 Passed: Advertising-only consent strictly rejected for analytics.');
  }

  // Test 16: Missing or Forged Token Rejected
  console.log('Test 16: Missing or forged token rejected');
  {
    assert.equal((await verifyServerConsent(null)).valid, false, 'Null token rejected');
    assert.equal((await verifyServerConsent('')).valid, false, 'Empty token rejected');
    assert.equal((await verifyServerConsent('not.a.valid.token')).valid, false, 'Invalid parts count rejected');

    // Generate valid token and tamper with payload
    const realToken = createSignedConsentToken({ necessary: true, analytics: true, advertising: true });
    await recordConsentTokenIssuance(realToken);

    const [b64, sig] = realToken.split('.');
    const forgedPayload = Buffer.from(
      JSON.stringify({ jti: 'forged_jti_123', v: '2.0.0', pv: '2026.11', cat: { necessary: true, analytics: true, advertising: true }, exp: 9999999999 })
    ).toString('base64url');
    const forgedToken = `${forgedPayload}.${sig}`;

    const forgedVerification = await verifyServerConsent(forgedToken);
    assert.equal(forgedVerification.valid, false, 'Tampered payload must fail signature check');
    assert.equal(forgedVerification.reason, 'INVALID_SIGNATURE');
    console.log('✓ Test 16 Passed: Missing or forged token strictly rejected.');
  }

  // Test 17: Expired Token Rejected
  console.log('Test 17: Expired token rejected');
  {
    const secret = process.env.CONSENT_SIGNING_SECRET!;
    const pastSec = Math.floor(Date.now() / 1000) - 3600; // 1 hour ago
    const crypto = await import('crypto');
    const expiredPayload = {
      jti: 'expired_jti_test',
      v: CURRENT_CONSENT_VERSION,
      pv: CURRENT_LEGAL_POLICY_VERSION,
      cat: { necessary: true, analytics: true, advertising: false },
      iat: pastSec - 3600,
      exp: pastSec,
    };
    const payloadB64 = Buffer.from(JSON.stringify(expiredPayload)).toString('base64url');
    const signature = crypto.createHmac('sha256', secret).update(payloadB64).digest('base64url');
    const expiredToken = `${payloadB64}.${signature}`;

    const expVerification = await verifyServerConsent(expiredToken);
    assert.equal(expVerification.valid, false, 'Expired token must fail verification');
    assert.equal(expVerification.reason, 'EXPIRED_TOKEN');
    console.log('✓ Test 17 Passed: Expired consent token strictly rejected.');
  }

  // Test 18: Invalid Signatures Rejected
  console.log('Test 18: Invalid signatures rejected via constant-time verification');
  {
    const realToken = createSignedConsentToken({ necessary: true, analytics: true, advertising: false });
    await recordConsentTokenIssuance(realToken);

    const [b64, sig] = realToken.split('.');
    const badSig = sig.slice(0, -4) + 'AAAA';
    const badToken = `${b64}.${badSig}`;

    const badSigVerification = await verifyServerConsent(badToken);
    assert.equal(badSigVerification.valid, false, 'Tampered signature must fail verification');
    assert.equal(badSigVerification.reason, 'INVALID_SIGNATURE');
    console.log('✓ Test 18 Passed: Tampered signatures strictly rejected.');
  }

  // Test 19: Missing Dedicated Signing Secret Fails Closed
  console.log('Test 19: Missing signing secret fails closed');
  {
    const savedSecret = process.env.CONSENT_SIGNING_SECRET;
    delete process.env.CONSENT_SIGNING_SECRET;

    assert.throws(
      () => getConsentSigningSecret(),
      /CONSENT_SIGNING_SECRET is not configured/i,
      'Must fail closed when signing secret is missing'
    );

    const verification = await verifyServerConsent('some.token');
    assert.equal(verification.valid, false);
    assert.equal(verification.reason, 'SIGNING_SECRET_UNCONFIGURED');

    process.env.CONSENT_SIGNING_SECRET = savedSecret;
    console.log('✓ Test 19 Passed: Missing signing secret safely fails closed.');
  }

  // Test 20: Weak or Malformed Signing Secret Strictly Rejected
  console.log('Test 20: Weak or malformed signing secret strictly rejected');
  {
    const savedSecret = process.env.CONSENT_SIGNING_SECRET;

    // 1. Secret under 32 characters (insufficient entropy)
    process.env.CONSENT_SIGNING_SECRET = 'short-secret-25c-long!';
    assert.throws(
      () => getConsentSigningSecret(),
      /insufficient entropy.*minimum 32 characters/i,
      'Must reject secrets with less than 256 bits of entropy'
    );

    // 2. Secret with insecure placeholder value
    process.env.CONSENT_SIGNING_SECRET = 'your-secret-key-here-placeholder-32chars!';
    assert.throws(
      () => getConsentSigningSecret(),
      /insecure placeholder value/i,
      'Must reject obvious placeholder secrets'
    );

    process.env.CONSENT_SIGNING_SECRET = savedSecret;
    console.log('✓ Test 20 Passed: Weak or malformed signing secret strictly rejected.');
  }

  // Test 21: No Fallback to Supabase Service Credentials
  console.log('Test 21: No fallback to Supabase service credentials');
  {
    const savedSecret = process.env.CONSENT_SIGNING_SECRET;
    const savedSupabaseKey = process.env.SUPABASE_SECRET_KEY;
    const savedServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

    delete process.env.CONSENT_SIGNING_SECRET;
    process.env.SUPABASE_SECRET_KEY = 'high-entropy-supabase-secret-key-32chars!';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'high-entropy-service-role-key-32chars!';

    assert.throws(
      () => getConsentSigningSecret(),
      /CONSENT_SIGNING_SECRET is not configured/i,
      'Must strictly reject fallback to Supabase credentials'
    );

    // Restore secrets
    process.env.CONSENT_SIGNING_SECRET = savedSecret;
    if (savedSupabaseKey) process.env.SUPABASE_SECRET_KEY = savedSupabaseKey;
    else delete process.env.SUPABASE_SECRET_KEY;
    if (savedServiceKey) process.env.SUPABASE_SERVICE_ROLE_KEY = savedServiceKey;
    else delete process.env.SUPABASE_SERVICE_ROLE_KEY;

    console.log('✓ Test 21 Passed: Zero fallback to Supabase service credentials verified.');
  }

  // Test 22: Unknown Token Identifier Rejected by Server Store
  console.log('Test 22: Unknown token identifier rejected by server store');
  {
    // Generate valid signed token, but do NOT record it in revocation store
    const unknownToken = createSignedConsentToken({
      necessary: true,
      analytics: true,
      advertising: false,
    });

    const unknownVerification = await verifyServerConsent(unknownToken);
    assert.equal(unknownVerification.valid, false, 'Unrecorded token must be rejected');
    assert.equal(unknownVerification.reason, 'UNKNOWN_TOKEN_IDENTIFIER');

    const mockReq = {
      cookies: { get: () => ({ value: unknownToken }) },
    };
    assert.equal(
      await hasServerVerifiedAnalyticsConsent(mockReq),
      false,
      'Telemetry must be rejected when token identifier is unknown to server'
    );
    console.log('✓ Test 22 Passed: Unknown token identifier rejected by server store.');
  }

  // Test 23: Previously Copied Token Replay After Withdrawal Strictly Rejected
  console.log('Test 23: Previously copied token replay after withdrawal strictly rejected');
  {
    // 1. User acquires valid consent token
    const originalToken = createSignedConsentToken({
      necessary: true,
      analytics: true,
      advertising: false,
    });
    await recordConsentTokenIssuance(originalToken);

    // Attacker copies token
    const copiedToken = originalToken;

    // Verify token is valid initially
    const preWithdraw = await verifyServerConsent(copiedToken);
    assert.equal(preWithdraw.valid, true, 'Token must be valid prior to withdrawal');

    // 2. User withdraws consent (triggers server-side revocation)
    await revokeConsentToken(originalToken);

    // 3. Attacker attempts to replay copied token via cookie or header
    const postWithdraw = await verifyServerConsent(copiedToken);
    assert.equal(postWithdraw.valid, false, 'Copied token must fail verification after withdrawal');
    assert.equal(postWithdraw.reason, 'REVOKED_TOKEN');

    const mockReplayReq = {
      cookies: { get: () => ({ value: copiedToken }) },
    };
    assert.equal(
      await hasServerVerifiedAnalyticsConsent(mockReplayReq),
      false,
      'Replayed copied token must be rejected by analytics endpoint'
    );
    console.log('✓ Test 23 Passed: Previously copied token replay after withdrawal strictly rejected.');
  }

  // Test 24: Immediate Rejection Upon Revocation (Zero Latency Window)
  console.log('Test 24: Immediate rejection upon revocation');
  {
    const token = createSignedConsentToken({ necessary: true, analytics: true, advertising: false });
    await recordConsentTokenIssuance(token);

    assert.equal((await verifyServerConsent(token)).valid, true, 'Valid before revocation');

    // Immediate revocation
    await revokeConsentToken(token);

    assert.equal((await verifyServerConsent(token)).valid, false, 'Immediately invalid after revocation');
    assert.equal((await verifyServerConsent(token)).reason, 'REVOKED_TOKEN');
    console.log('✓ Test 24 Passed: Immediate revocation verification succeeded.');
  }

  // Test 25: Revocation-Store Outage Fails Closed
  console.log('Test 25: Revocation-store outage fails closed');
  {
    const validToken = createSignedConsentToken({ necessary: true, analytics: true, advertising: false });

    // Mock store simulating a database outage
    const outageStore = {
      recordActiveToken: async () => {},
      revokeToken: async () => true,
      getTokenStatus: async () => {
        throw new Error('Database cluster connection timeout (500)');
      },
    };

    setConsentRevocationStore(outageStore as any);

    const outageVerification = await verifyServerConsent(validToken);
    assert.equal(outageVerification.valid, false, 'Outage must fail closed');
    assert.equal(outageVerification.reason, 'REVOCATION_STORE_UNAVAILABLE');

    const mockReq = {
      cookies: { get: () => ({ value: validToken }) },
    };
    assert.equal(
      await hasServerVerifiedAnalyticsConsent(mockReq),
      false,
      'Analytics must fail closed when revocation store is offline'
    );

    // Restore memory store
    setConsentRevocationStore(memoryStore);
    console.log('✓ Test 25 Passed: Revocation-store outage safely fails closed.');
  }

  // Test 26: Key Rotation Immediately Invalidates Previously Issued Tokens
  console.log('Test 26: Key rotation immediately invalidates previously issued tokens');
  {
    const KEY_1 = 'rotation-key-1-very-secure-secret-32-chars!';
    const KEY_2 = 'rotation-key-2-rotated-secure-secret-32chars!';

    // Issue token under Key 1
    process.env.CONSENT_SIGNING_SECRET = KEY_1;
    const tokenUnderKey1 = createSignedConsentToken({ necessary: true, analytics: true, advertising: false });
    await recordConsentTokenIssuance(tokenUnderKey1);

    // Verify token passes under Key 1
    const verifyUnderKey1 = await verifyServerConsent(tokenUnderKey1);
    assert.equal(verifyUnderKey1.valid, true, 'Valid under original key');

    // Rotate signing secret to Key 2
    process.env.CONSENT_SIGNING_SECRET = KEY_2;

    // Verify token under Key 2 fails immediately with INVALID_SIGNATURE
    const verifyUnderKey2 = await verifyServerConsent(tokenUnderKey1);
    assert.equal(verifyUnderKey2.valid, false, 'Token signed with Key 1 must be invalid under Key 2');
    assert.equal(verifyUnderKey2.reason, 'INVALID_SIGNATURE');

    // Issuing fresh token under Key 2 succeeds
    const tokenUnderKey2 = createSignedConsentToken({ necessary: true, analytics: true, advertising: false });
    await recordConsentTokenIssuance(tokenUnderKey2);
    const verifyNewToken = await verifyServerConsent(tokenUnderKey2);
    assert.equal(verifyNewToken.valid, true, 'Fresh token signed under Key 2 is valid');

    // Restore test signing secret
    process.env.CONSENT_SIGNING_SECRET = TEST_SIGNING_SECRET;
    console.log('✓ Test 26 Passed: Key rotation immediately invalidates previously issued tokens.');
  }

  // Test 27: Cross-Origin Consent Changes Rejected
  console.log('Test 27: Same-Origin validation prevents cross-site consent changes');
  {
    const allowedReq = new Request('https://docunexa.pro.et/api/consent', {
      headers: { origin: 'https://docunexa.pro.et', host: 'docunexa.pro.et' },
    });
    assert.equal(isAllowedConsentOrigin(allowedReq), true, 'Same-origin request allowed');

    const evilReq = new Request('https://docunexa.pro.et/api/consent', {
      headers: { origin: 'https://evil-attacker.example.com', host: 'docunexa.pro.et' },
    });
    assert.equal(isAllowedConsentOrigin(evilReq), false, 'Untrusted cross-origin request rejected');
    console.log('✓ Test 27 Passed: Cross-origin consent attacks strictly forbidden.');
  }

  // Test 28: Analytics Consent Accepted ONLY While Its Server Record is Active
  console.log('Test 28: Analytics consent accepted only while server record is active');
  {
    const testToken = createSignedConsentToken({ necessary: true, analytics: true, advertising: false });

    // Step A: Not recorded (unknown) -> rejected
    assert.equal((await verifyServerConsent(testToken)).valid, false);
    assert.equal((await verifyServerConsent(testToken)).reason, 'UNKNOWN_TOKEN_IDENTIFIER');

    // Step B: Recorded active -> accepted
    await recordConsentTokenIssuance(testToken);
    assert.equal((await verifyServerConsent(testToken)).valid, true);

    // Step C: Revoked -> rejected
    await revokeConsentToken(testToken);
    assert.equal((await verifyServerConsent(testToken)).valid, false);
    assert.equal((await verifyServerConsent(testToken)).reason, 'REVOKED_TOKEN');

    console.log('✓ Test 28 Passed: Full consent lifecycle state-machine verified.');
  }

  // Test 29: Old consent token replay strictly rejected after preference replacement (analytics enabled -> disabled)
  console.log('Test 29: Old consent token replay after preference replacement');
  {
    const freshStore = new MemoryConsentRevocationStore();
    setConsentRevocationStore(freshStore);

    // 1. User saves analytics=true via POST /api/consent
    const saveEnabledReq = new NextRequest('https://docunexa.pro.et/api/consent', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://docunexa.pro.et',
        host: 'docunexa.pro.et',
      },
      body: JSON.stringify({
        action: 'save',
        categories: { necessary: true, analytics: true, advertising: false },
      }),
    });
    const saveEnabledRes = await consentPOST(saveEnabledReq);
    assert.equal(saveEnabledRes.status, 200);
    const oldAnalyticsToken = getConsentTokenFromHttpOnlyCookie(saveEnabledRes);

    // Confirm old token works before replacement
    assert.equal((await verifyServerConsent(oldAnalyticsToken)).valid, true);
    const oldPayload = parseConsentTokenPayload(oldAnalyticsToken);
    assert.ok(oldPayload?.jti);

    // 2. User rejects/disables analytics via action: 'save' while sending existing HttpOnly cookie
    const replaceReq = new NextRequest('https://docunexa.pro.et/api/consent', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://docunexa.pro.et',
        host: 'docunexa.pro.et',
        cookie: `${VERIFIED_CONSENT_COOKIE}=${oldAnalyticsToken}`,
      },
      body: JSON.stringify({
        action: 'save',
        categories: { necessary: true, analytics: false, advertising: false },
      }),
    });
    const replaceRes = await consentPOST(replaceReq);
    assert.equal(replaceRes.status, 200);
    const replaceJson: any = await replaceRes.json();
    assert.equal(replaceJson.success, true);
    assert.equal(replaceJson.previousRevoked, true, 'Old cookie token must be revoked on replacement');

    const newDisabledToken = getConsentTokenFromHttpOnlyCookie(replaceRes);
    const newPayload = parseConsentTokenPayload(newDisabledToken);
    assert.ok(newPayload?.jti, 'Replacement token must have a jti');
    assert.notEqual(newPayload.jti, oldPayload.jti, 'Replacement token must have a distinct jti identifier');

    // 3. Replaying copied oldAnalyticsToken MUST fail immediately with REVOKED_TOKEN
    const replayVerification = await verifyServerConsent(oldAnalyticsToken);
    assert.equal(replayVerification.valid, false, 'Old analytics token must not remain active after replacement');
    assert.equal(replayVerification.reason, 'REVOKED_TOKEN');

    // 4. Replaying oldAnalyticsToken against POST /api/analytics/track MUST return HTTP 403
    const trackReplayReq = new NextRequest('https://docunexa.pro.et/api/analytics/track', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://docunexa.pro.et',
        host: 'docunexa.pro.et',
        cookie: `${VERIFIED_CONSENT_COOKIE}=${oldAnalyticsToken}`,
      },
      body: JSON.stringify({ path: '/pricing' }),
    });
    const trackReplayRes = await analyticsTrackPOST(trackReplayReq);
    assert.equal(trackReplayRes.status, 403, 'Analytics route must reject replayed replaced token with 403');
    const trackReplayJson: any = await trackReplayRes.json();
    assert.equal(trackReplayJson.reason, 'ANALYTICS_CONSENT_REQUIRED');

    // 5. New replacement token with analytics:false is active in store but must NOT authorize analytics
    assert.equal((await verifyServerConsent(newDisabledToken)).valid, true);
    assert.equal((await verifyServerConsent(newDisabledToken)).payload?.cat.analytics, false);
    const trackDisabledReq = new NextRequest('https://docunexa.pro.et/api/analytics/track', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        cookie: `${VERIFIED_CONSENT_COOKIE}=${newDisabledToken}`,
      },
      body: JSON.stringify({ path: '/pricing' }),
    });
    assert.equal((await analyticsTrackPOST(trackDisabledReq)).status, 403);

    // 6. Test distinct jti guard directly in createSignedConsentToken
    assert.throws(
      () => createSignedConsentToken({ necessary: true, analytics: true, advertising: false }, undefined, 'same_jti', 'same_jti'),
      /distinct jti/i
    );

    console.log('✓ Test 29 Passed: Preference replacement revokes old token and blocks replay.');
  }

  // Test 30: Revocation failure during preference replacement or withdrawal fails closed
  console.log('Test 30: Revocation failure during replacement fails closed');
  {
    const baseStore = new MemoryConsentRevocationStore();
    setConsentRevocationStore(baseStore);
    const activeOldToken = createSignedConsentToken({ necessary: true, analytics: true, advertising: false });
    await recordConsentTokenIssuance(activeOldToken);

    let recordedAnyReplacement = false;
    const failingRevokeStore = {
      recordActiveToken: async () => {
        recordedAnyReplacement = true;
      },
      revokeToken: async () => {
        throw new Error('Simulated database revocation outage');
      },
      getTokenStatus: baseStore.getTokenStatus.bind(baseStore),
    };
    setConsentRevocationStore(failingRevokeStore as any);

    // 1. Replacement via POST /api/consent must fail closed with HTTP 500 without issuing new token
    const failReplaceReq = new NextRequest('https://docunexa.pro.et/api/consent', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://docunexa.pro.et',
        host: 'docunexa.pro.et',
        cookie: `${VERIFIED_CONSENT_COOKIE}=${activeOldToken}`,
      },
      body: JSON.stringify({
        action: 'save',
        categories: { necessary: true, analytics: false, advertising: false },
      }),
    });
    const failReplaceRes = await consentPOST(failReplaceReq);
    assert.equal(failReplaceRes.status, 503, 'Failed revocation must fail closed with HTTP 503');
    const failReplaceJson: any = await failReplaceRes.json();
    assert.notEqual(failReplaceJson.success, true, 'Must never report success when revocation fails');
    assert.equal(failReplaceJson.token, undefined, 'Must not return replacement token when revocation fails');
    assert.equal(failReplaceRes.cookies.get(VERIFIED_CONSENT_COOKIE), undefined, 'Must not set replacement cookie');
    assert.equal(recordedAnyReplacement, false, 'Must not record replacement token when prior revocation fails');

    // 2. Also verify replaceConsentToken rejects when revokeToken returns false
    await assert.rejects(
      () => replaceConsentToken({
        categories: { necessary: true, analytics: false, advertising: false },
        previousToken: activeOldToken,
        store: {
          recordActiveToken: async () => { recordedAnyReplacement = true; },
          revokeToken: async () => false,
          getTokenStatus: async () => ({ status: 'active' }),
        },
      }),
      /Failed to revoke previously issued consent token/i
    );
    assert.equal(recordedAnyReplacement, false, 'Must never persist new token if revokeToken returns false');

    // 3. Withdrawal also fails closed with HTTP 500 without clearing cookie
    const failWithdrawReq = new NextRequest('https://docunexa.pro.et/api/consent', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://docunexa.pro.et',
        host: 'docunexa.pro.et',
        cookie: `${VERIFIED_CONSENT_COOKIE}=${activeOldToken}`,
      },
      body: JSON.stringify({ action: 'withdraw' }),
    });
    const failWithdrawRes = await consentPOST(failWithdrawReq);
    assert.equal(failWithdrawRes.status, 503, 'Failed revocation during withdrawal must return HTTP 503');

    setConsentRevocationStore(memoryStore);
    console.log('✓ Test 30 Passed: Revocation failures strictly fail closed without partial state.');
  }

  // Test 31: Simultaneous preference updates serialize cleanly with single authoritative active token
  console.log('Test 31: Simultaneous conflicting preference updates revoke intermediate & prior tokens');
  {
    const concStore = new MemoryConsentRevocationStore();
    setConsentRevocationStore(concStore);

    const initialToken = createSignedConsentToken({ necessary: true, analytics: true, advertising: false });
    await recordConsentTokenIssuance(initialToken);

    const reqAccept = new NextRequest('https://docunexa.pro.et/api/consent', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://docunexa.pro.et',
        host: 'docunexa.pro.et',
        cookie: `${VERIFIED_CONSENT_COOKIE}=${initialToken}`,
      },
      body: JSON.stringify({
        action: 'save',
        categories: { necessary: true, analytics: true, advertising: true },
      }),
    });

    const reqReject = new NextRequest('https://docunexa.pro.et/api/consent', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://docunexa.pro.et',
        host: 'docunexa.pro.et',
        cookie: `${VERIFIED_CONSENT_COOKIE}=${initialToken}`,
      },
      body: JSON.stringify({
        action: 'save',
        categories: { necessary: true, analytics: false, advertising: false },
      }),
    });

    const [resA, resB] = await Promise.all([consentPOST(reqAccept), consentPOST(reqReject)]);
    assert.equal(resA.status, 200);
    assert.equal(resB.status, 200);

    const tokenA = getConsentTokenFromHttpOnlyCookie(resA);
    const tokenB = getConsentTokenFromHttpOnlyCookie(resB);
    assert.notEqual(
      parseConsentTokenPayload(tokenA)?.jti,
      parseConsentTokenPayload(tokenB)?.jti,
      'Concurrent replacements must generate distinct JTIs'
    );

    // Both initialToken and intermediate analytics-enabled tokenA MUST be revoked; only latest tokenB is active!
    assert.equal((await verifyServerConsent(initialToken)).valid, false);
    assert.equal((await verifyServerConsent(initialToken)).reason, 'REVOKED_TOKEN');
    assert.equal((await verifyServerConsent(tokenA)).valid, false, 'Superseded analytics-enabled token MUST be revoked');
    assert.equal((await verifyServerConsent(tokenA)).reason, 'REVOKED_TOKEN');

    const latestCheck = await verifyServerConsent(tokenB);
    assert.equal(latestCheck.valid, true, 'Latest accepted preference token must remain active');
    assert.equal(latestCheck.payload?.cat.analytics, false);

    // Attempting analytics telemetry with superseded analytics-enabled token MUST return HTTP 403
    const trackSuperseded = await analyticsTrackPOST(
      new NextRequest('https://docunexa.pro.et/api/analytics/track', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          cookie: `${VERIFIED_CONSENT_COOKIE}=${tokenA}`,
        },
        body: JSON.stringify({ path: '/' }),
      })
    );
    assert.equal(trackSuperseded.status, 403);
    console.log('✓ Test 31 Passed: Simultaneous conflicting updates leave only one authoritative token.');
  }

  // Test 32: Older out-of-order request cannot overwrite newer accepted preference
  console.log('Test 32: Out-of-order older preference request cannot overwrite newer choice');
  {
    const orderStore = new MemoryConsentRevocationStore();
    setConsentRevocationStore(orderStore);

    const baseToken = createSignedConsentToken({ necessary: true, analytics: true, advertising: false });
    await recordConsentTokenIssuance(baseToken);

    const newerTs = Date.now() - 1000;
    const olderTs = newerTs - 5000;

    // Newer preference (analytics: false) lands and commits first
    const newerRes = await consentPOST(
      new NextRequest('https://docunexa.pro.et/api/consent', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://docunexa.pro.et',
          host: 'docunexa.pro.et',
          cookie: `${VERIFIED_CONSENT_COOKIE}=${baseToken}`,
        },
        body: JSON.stringify({
          action: 'save',
          categories: { necessary: true, analytics: false, advertising: false },
          clientUpdatedAt: newerTs,
        }),
      })
    );
    assert.equal(newerRes.status, 200);
    const newerToken = getConsentTokenFromHttpOnlyCookie(newerRes);

    // Delayed older preference (analytics: true) arrives afterwards with same stale baseToken
    const olderRes = await consentPOST(
      new NextRequest('https://docunexa.pro.et/api/consent', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          origin: 'https://docunexa.pro.et',
          host: 'docunexa.pro.et',
          cookie: `${VERIFIED_CONSENT_COOKIE}=${baseToken}`,
        },
        body: JSON.stringify({
          action: 'save',
          categories: { necessary: true, analytics: true, advertising: true },
          clientUpdatedAt: olderTs,
        }),
      })
    );
    assert.equal(olderRes.status, 409, 'Older conflicting update must return 409 Conflict');
    const olderJson: any = await olderRes.json();
    assert.equal(olderJson.conflict, true);
    assert.equal(olderJson.token, undefined, 'Conflict must not return a replacement analytics token');
    assert.equal(olderRes.cookies.get(VERIFIED_CONSENT_COOKIE), undefined, 'Conflict must not overwrite cookie');

    // Direct library call also throws ConsentPreferenceConflictError
    await assert.rejects(
      () =>
        replaceConsentToken({
          categories: { necessary: true, analytics: true, advertising: false },
          previousToken: baseToken,
          clientSequenceMs: olderTs,
          store: orderStore,
        }),
      (err: any) => err instanceof ConsentPreferenceConflictError
    );

    // Newer preference token MUST still be active & analytics:false; baseToken MUST stay revoked
    assert.equal((await verifyServerConsent(baseToken)).reason, 'REVOKED_TOKEN');
    const checkNewer = await verifyServerConsent(newerToken);
    assert.equal(checkNewer.valid, true, 'Newer preference must remain intact and authoritative');
    assert.equal(checkNewer.payload?.cat.analytics, false);
    console.log('✓ Test 32 Passed: Delayed older update strictly rejected without overwriting newer preference.');
  }

  // Test 33: Concurrent save + withdraw revokes entire chain and blocks stale save reactivation
  console.log('Test 33: Concurrent save + withdraw revokes entire lineage');
  {
    const mixStore = new MemoryConsentRevocationStore();
    setConsentRevocationStore(mixStore);

    const seedToken = createSignedConsentToken({ necessary: true, analytics: false, advertising: false });
    await recordConsentTokenIssuance(seedToken);

    const savePromise = replaceConsentToken({
      categories: { necessary: true, analytics: true, advertising: false },
      previousToken: seedToken,
      store: mixStore,
    });
    const withdrawPromise = revokeConsentToken(seedToken, mixStore);

    const [saved, withdrawn] = await Promise.all([savePromise, withdrawPromise]);
    assert.equal(withdrawn, true);
    assert.equal((await verifyServerConsent(seedToken)).reason, 'REVOKED_TOKEN');
    assert.equal((await verifyServerConsent(saved.token)).reason, 'REVOKED_TOKEN');

    // A delayed save that reuses the withdrawn terminal cookie must remain
    // rejected even if the client supplies a later timestamp.
    await assert.rejects(
      () => replaceConsentToken({
        categories: { necessary: true, analytics: true, advertising: true },
        previousToken: saved.token,
        clientSequenceMs: Date.now() + 60_000,
        store: mixStore,
      }),
      (err: any) => err instanceof ConsentPreferenceConflictError
    );
    console.log('✓ Test 33 Passed: Concurrent save + withdraw revokes the chain and rejects delayed reactivation.');
  }

  // Test 34: Concurrent store outage fails closed AND browser client queue serializes calls
  console.log('Test 34: Concurrent store failure fails closed & client sync queue orders updates');
  {
    let persistedCount = 0;
    const brokenAtomicStore = {
      recordActiveToken: async () => { persistedCount++; },
      revokeToken: async () => true,
      getTokenStatus: async () => ({ status: 'not_found' as const }),
      replaceTokenAtomically: async () => {
        throw new Error('Simulated PostgreSQL transaction failure');
      },
    };
    setConsentRevocationStore(brokenAtomicStore);

    const seed = createSignedConsentToken({ necessary: true, analytics: true, advertising: false });
    const req1 = new NextRequest('https://docunexa.pro.et/api/consent', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://docunexa.pro.et',
        host: 'docunexa.pro.et',
        cookie: `${VERIFIED_CONSENT_COOKIE}=${seed}`,
      },
      body: JSON.stringify({ action: 'save', categories: { necessary: true, analytics: true, advertising: false } }),
    });
    const req2 = new NextRequest('https://docunexa.pro.et/api/consent', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        origin: 'https://docunexa.pro.et',
        host: 'docunexa.pro.et',
        cookie: `${VERIFIED_CONSENT_COOKIE}=${seed}`,
      },
      body: JSON.stringify({ action: 'save', categories: { necessary: true, analytics: false, advertising: false } }),
    });

    const [r1, r2] = await Promise.all([consentPOST(req1), consentPOST(req2)]);
    assert.equal(r1.status, 503);
    assert.equal(r2.status, 503);
    assert.equal(persistedCount, 0, 'Store outage must prevent any partial token activation');

    // Verify client-side syncVerifiedConsentWithServer coalesces & orders rapid calls cleanly
    const sentPayloads: any[] = [];
    const origFetch = (global as any).fetch;
    let inFlight = 0;
    let maxConcurrent = 0;
    (global as any).fetch = async (_url: string, init: any) => {
      inFlight++;
      maxConcurrent = Math.max(maxConcurrent, inFlight);
      await new Promise((r) => setTimeout(r, 10));
      sentPayloads.push(JSON.parse(init.body));
      inFlight--;
      return { ok: true };
    };
    try {
      const p1 = syncVerifiedConsentWithServer({ necessary: true, analytics: true, advertising: true }, 'save');
      const p2 = syncVerifiedConsentWithServer({ necessary: true, analytics: false, advertising: false }, 'save');
      await Promise.all([p1, p2]);
      assert.equal(maxConcurrent, 1, 'Client sync queue must serialize fetch requests');
      assert.equal(sentPayloads.length, 1, 'Superseded intermediate save must be coalesced before dispatch');
      assert.equal(sentPayloads[0].categories.analytics, false, 'Latest preference must be transmitted');
      assert.equal(typeof sentPayloads[0].clientUpdatedAt, 'number');
    } finally {
      (global as any).fetch = origFetch;
      setConsentRevocationStore(memoryStore);
    }
    console.log('✓ Test 34 Passed: Concurrent store outages fail closed and client sync queue serializes cleanly.');
  }

  // Test 35: Revoked tombstones and the durable Supabase lineage RPC.
  console.log('Test 35: Durable consent lineage revocation and tombstone protection');
  {
    const withdrawnJti = 'withdrawn-consent-jti';
    const withdrawnToken = createSignedConsentToken(
      { necessary: true, analytics: false, advertising: false },
      undefined,
      withdrawnJti
    );
    const tombstoneStore = new MemoryConsentRevocationStore();
    await tombstoneStore.revokeToken(hashTokenIdentifier(withdrawnJti));
    await assert.rejects(
      () => recordConsentTokenIssuance(withdrawnToken, tombstoneStore),
      /Cannot reactivate a revoked consent token/i
    );

    const tokenHash = 'a'.repeat(64);
    const calls: Array<{ functionName: string; args: Record<string, unknown> }> = [];
    const fakeAdmin = {
      rpc: async (functionName: string, args: Record<string, unknown>) => {
        calls.push({ functionName, args });
        return {
          data: [{ revoked_count: 2, tombstone_recorded: false }],
          error: null,
        };
      },
    };

    assert.equal(await revokeConsentTokenAtomically(fakeAdmin, tokenHash), true);
    assert.deepEqual(calls, [{
      functionName: 'revoke_consent_token_atomic',
      args: { p_token_hash: tokenHash },
    }], 'Withdrawal must delegate to the persistent DB lineage transaction');

    await assert.rejects(
      () => revokeConsentTokenAtomically({
        rpc: async () => ({ data: null, error: { message: 'database unavailable' } }),
      }, tokenHash),
      /Failed to revoke consent token lineage/i
    );
    await assert.rejects(
      () => revokeConsentTokenAtomically(fakeAdmin, 'not-a-hash'),
      /Invalid consent token hash/i
    );
    console.log('✓ Test 35 Passed: Revoked tombstones cannot be reactivated and durable RPC errors fail closed.');
  }

  console.log('\n======================================================');
  console.log('ALL PHASE 8 GROUP 2 COOKIE CONSENT TESTS PASSED!');
  console.log('======================================================\n');
}

runServerConsentSecurityTests().catch((err) => {
  console.error('Test suite execution failed:', err);
  process.exit(1);
});

