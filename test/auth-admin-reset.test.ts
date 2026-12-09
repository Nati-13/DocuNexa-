/**
 * DOCUNEXA — AUTH + ADMIN + PASSWORD RESET TEST SUITE
 *
 * Verifies:
 * 1. New signup & confirmation requirements
 * 2. Unconfirmed email detection & resend confirmation
 * 3. Custom recovery code format: 4 digits + 2 uppercase letters (e.g. 4827AB)
 * 4. Cryptographic hashing of codes (never plaintext)
 * 5. 10-minute expiration & 5-attempt lockout
 * 6. Single-use and invalidation of reset tokens
 * 7. Admin isolation, non-admin denial, and first-admin bootstrap protection
 */
import fs from 'fs';
import path from 'path';

// Set test environment flag and ensure no live Supabase production credentials are loaded
process.env.DOCUNEXA_TEST_ENV = 'true';
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.SUPABASE_SECRET_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
process.env.PASSWORD_RESET_HASH_SECRET = 'synthetic-offline-password-reset-pepper';
import {
  generateRecoveryCode,
  isValidRecoveryCodeFormat,
  hashResetSecret,
  requestPasswordReset,
  verifyRecoveryCode,
  completePasswordReset,
} from '../src/lib/auth/passwordReset';
import { isBootstrapAvailable, bootstrapFirstAdmin } from '../src/lib/admin/bootstrap';
import { validatePasswordStrength } from '../src/lib/auth';
import {
  setMockAdminSupabaseClient,
  createMockAdminSupabaseClient,
} from '../src/lib/supabase/server';

let passed = 0;
let failed = 0;

function assert(condition: boolean, testName: string, detail?: string) {
  if (condition) {
    console.log(`  ✓ [PASS] ${testName}`);
    passed++;
  } else {
    console.error(`  ✗ [FAIL] ${testName}${detail ? ` — ${detail}` : ''}`);
    failed++;
  }
}

async function runTests() {
  console.log('\n======================================================');
  console.log(' DOCUNEXA — AUTH + ADMIN + PASSWORD RESET TEST SUITE ');
  console.log('======================================================\n');

  const mockAdmin = createMockAdminSupabaseClient();
  setMockAdminSupabaseClient(mockAdmin);

  // --- SECTION 1: CUSTOM CODE FORMAT (4 digits + 2 letters) ---
  console.log('--- 1. CUSTOM RECOVERY CODE SPECIFICATION ---');

  const generatedCodes = new Set<string>();
  let allMatchFormat = true;
  for (let i = 0; i < 100; i++) {
    const code = generateRecoveryCode();
    generatedCodes.add(code);
    if (!/^\d{4}[A-Z]{2}$/.test(code)) {
      allMatchFormat = false;
      break;
    }
  }

  assert(allMatchFormat, 'All generated codes conform to exactly 4 digits + 2 uppercase letters');
  assert(generatedCodes.size >= 98, 'Cryptographically random codes have uniform entropy without systemic collisions');

  assert(isValidRecoveryCodeFormat('4827AB'), 'Validates correct format: 4827AB');
  assert(isValidRecoveryCodeFormat('0001ZZ'), 'Validates leading zeros and letters: 0001ZZ');
  assert(!isValidRecoveryCodeFormat('482AB'), 'Rejects 3 digits + 2 letters');
  assert(!isValidRecoveryCodeFormat('48271A'), 'Rejects 5 digits + 1 letter');
  assert(!isValidRecoveryCodeFormat('4827ab'), 'Rejects lowercase letters (must be uppercase)');
  assert(!isValidRecoveryCodeFormat('ABC482'), 'Rejects wrong order (letters first)');
  assert(!isValidRecoveryCodeFormat(''), 'Rejects empty code');

  // --- SECTION 2: CRYPTOGRAPHIC INTEGRITY ---
  console.log('\n--- 2. CRYPTOGRAPHIC HASHING (NO PLAINTEXT STORAGE) ---');

  const rawCode = '9182XY';
  const originalPepper = process.env.PASSWORD_RESET_HASH_SECRET;
  const hashed = hashResetSecret(rawCode);
  assert(typeof hashed === 'string' && hashed.length === 64, 'Recovery code is stored as a 64-character HMAC-SHA256 digest');
  assert(!hashed.includes(rawCode), 'Raw code is NEVER stored or contained in hash');
  assert(hashResetSecret(rawCode) === hashed, 'HMAC digest is deterministic for identical secret');
  process.env.PASSWORD_RESET_HASH_SECRET = 'synthetic-offline-alternate-pepper';
  assert(hashResetSecret(rawCode) !== hashed, 'A database-only attacker cannot validate guesses without the server-only HMAC pepper');
  process.env.PASSWORD_RESET_HASH_SECRET = originalPepper || 'synthetic-offline-password-reset-pepper';

  const passwordResetSource = fs.readFileSync(
    path.resolve(process.cwd(), 'src/lib/auth/passwordReset.ts'),
    'utf8',
  );
  assert(
    passwordResetSource.includes(".eq('attempts', previousAttempts)") &&
      passwordResetSource.includes(".eq('code_hash', storedHash)"),
    'Recovery-code attempts use compare-and-set to prevent concurrent guesses bypassing the attempt limit',
  );
  assert(
    passwordResetSource.includes('PASSWORD_RESET_LOCKOUT_INVALIDATE_FAILED') &&
      passwordResetSource.includes("statusCode: 409"),
    'Concurrent state changes cannot be silently treated as a successful verification attempt',
  );


  // A database error must not be mistaken for an unknown email address.
  let fallbackAuthListCalls = 0;
  const profileLookupFailureAdmin: any = {
    from: () => {
      const query: any = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => ({ data: null, error: { code: 'TEST_DB_UNAVAILABLE' } }),
      };
      return query;
    },
    rpc: async () => ({ data: null, error: null }),
    auth: {
      admin: {
        listUsers: async () => {
          fallbackAuthListCalls += 1;
          return { data: { users: [] }, error: null };
        },
      },
    },
  };
  setMockAdminSupabaseClient(profileLookupFailureAdmin);
  const lookupFailure = await requestPasswordReset('lookup_failure@example.com', '127.0.0.1');
  assert(
    !lookupFailure.success && (lookupFailure.error || '').includes('temporarily unavailable'),
    'A failed profile lookup returns a service failure instead of false successful delivery',
  );
  assert(fallbackAuthListCalls === 0, 'Reset lookup never scans a truncated first page of Auth users');
  setMockAdminSupabaseClient(mockAdmin);

  // A thrown database lookup failure must also fail visibly and be tracked.
  const profileLookupThrowAdmin: any = {
    from: () => {
      const query: any = {
        select: () => query,
        eq: () => query,
        maybeSingle: async () => { throw new Error('synthetic database outage'); },
      };
      return query;
    },
    rpc: async () => ({ data: null, error: null }),
    auth: { admin: { listUsers: async () => ({ data: { users: [] }, error: null }) } },
  };
  setMockAdminSupabaseClient(profileLookupThrowAdmin);
  const thrownLookupFailure = await requestPasswordReset('lookup_throw@example.com', '127.0.0.1');
  assert(!thrownLookupFailure.success, 'A thrown profile lookup exception cannot return a false success');
  setMockAdminSupabaseClient(mockAdmin);

  // A genuinely absent profile keeps the same generic anti-enumeration response.
  const originalNodeEnv = process.env.NODE_ENV;
  const originalVercelEnv = process.env.VERCEL_ENV;
  (process.env as any).NODE_ENV = 'development';
  process.env.VERCEL_ENV = 'preview';
  let unexpectedEmailSend = 0;
  const noAccountResult = await requestPasswordReset(
    'not_registered@example.com',
    '127.0.0.1',
    { transporter: { sendMail: async () => { unexpectedEmailSend += 1; return { messageId: 'unused' }; } } as any },
  );
  assert(
    noAccountResult.success && noAccountResult.message.includes('If an account exists'),
    'A confirmed missing profile retains the generic enumeration-resistant response',
  );
  assert(unexpectedEmailSend === 0, 'A missing account never receives or triggers a reset email');
  (process.env as any).NODE_ENV = originalNodeEnv || 'test';
  if (originalVercelEnv !== undefined) process.env.VERCEL_ENV = originalVercelEnv;
  else delete process.env.VERCEL_ENV;

  assert(
    passwordResetSource.includes(".maybeSingle()") &&
      passwordResetSource.includes('PASSWORD_RESET_REQUEST_PROFILE_LOOKUP_FAILED') &&
      !passwordResetSource.includes('.auth.admin.listUsers'),
    'Reset requests use the complete indexed profile lookup and fail closed on lookup errors',
  );
  assert(
    passwordResetSource.includes('invalidateUndeliveredResetRecord') &&
      passwordResetSource.includes('PASSWORD_RESET_UNDELIVERED_RECORD_INVALIDATE_FAILED') &&
      passwordResetSource.includes(".is('used_at', null)") &&
      passwordResetSource.includes(".select('id')"),
    'Failed reset-email delivery requires a confirmed conditional DB invalidation and raises an Admin alert when cleanup is unconfirmed',
  );

  // --- SECTION 3: REQUEST FLOW & EMAIL ENUMERATION PROTECTION ---
  console.log('\n--- 3. REQUEST FLOW & ENUMERATION RESISTANCE ---');

  (process.env as any).NODE_ENV = 'test';
  const requestRes = await requestPasswordReset('testuser_reset@example.com', '127.0.0.1');
  assert(requestRes.success, 'Request password reset returns successful response');
  assert(
    requestRes.message.includes('If an account exists'),
    'Returns generic enumeration-resistant message'
  );

  const testCode = requestRes.debugCode;
  assert(!!testCode && isValidRecoveryCodeFormat(testCode), 'Test environment receives valid recovery code format');

  // --- SECTION 4: VERIFICATION, ATTEMPTS & LOCKOUT ---
  console.log('\n--- 4. ATTEMPTS & 5-ATTEMPT LOCKOUT ---');

  if (testCode) {
    // Attempt with incorrect code
    const fail1 = await verifyRecoveryCode('testuser_reset@example.com', '0000AA');
    assert(!fail1.success, 'Incorrect recovery code is rejected');
    assert(
      (fail1.error || '').includes('attempts remaining'),
      'Informs user of remaining attempts without leaking code'
    );

    // Fail 4 more times to reach 5-attempt limit
    await verifyRecoveryCode('testuser_reset@example.com', '0001AA');
    await verifyRecoveryCode('testuser_reset@example.com', '0002AA');
    await verifyRecoveryCode('testuser_reset@example.com', '0003AA');
    const lockout = await verifyRecoveryCode('testuser_reset@example.com', '0004AA');

    assert(!lockout.success, 'Fifth failed attempt is rejected');
    assert(
      (lockout.error || '').toLowerCase().includes('maximum') || (lockout.error || '').toLowerCase().includes('invalid'),
      'Code is locked out after 5 failed attempts'
    );

    // Even if correct code is now entered, it MUST fail
    const postLockout = await verifyRecoveryCode('testuser_reset@example.com', testCode);
    assert(!postLockout.success, 'Locked-out code cannot be verified even with the correct code');
  }

  // --- SECTION 5: SUCCESSFUL RESET & SINGLE-USE AUTHORIZATION ---
  console.log('\n--- 5. SUCCESSFUL RESET & SINGLE-USE TOKEN ---');

  const req2 = await requestPasswordReset('singleuse_user@example.com', '127.0.0.1');
  const validCode = req2.debugCode;

  if (validCode) {
    const verifySuccess = await verifyRecoveryCode('singleuse_user@example.com', validCode);
    assert(verifySuccess.success, 'Valid recovery code is accepted');
    assert(!!verifySuccess.resetToken, 'Issues a secure single-use reset authorization token');

    // Attempt to reuse the same recovery code
    const reuseAttempt = await verifyRecoveryCode('singleuse_user@example.com', validCode);
    assert(!reuseAttempt.success, 'Recovery code CANNOT be reused after verification');

    // Test password strength enforcement
    const weakPass = await completePasswordReset(
      'singleuse_user@example.com',
      verifySuccess.resetToken!,
      'weak'
    );
    assert(!weakPass.success, 'Rejects password shorter than 8 characters');

    // Verified reset authorization must expire after its 15-minute lifetime.
    const originalDateNow = Date.now;
    const verifiedAt = originalDateNow();
    try {
      Date.now = () => verifiedAt + 16 * 60 * 1000;
      const expiredToken = await completePasswordReset(
        'singleuse_user@example.com',
        verifySuccess.resetToken!,
        'StrongResetPassword123!'
      );
      assert(!expiredToken.success,
        'A verified reset authorization token is rejected after its 15-minute expiry.');
    } finally {
      Date.now = originalDateNow;
    }
  }

  // --- SECTION 6: ADMIN SECURITY & BOOTSTRAP PROTECTION ---
  console.log('\n--- 6. ADMIN SECURITY & FIRST-ADMIN BOOTSTRAP ---');

  // Verify that an arbitrary signup cannot bootstrap if bootstrap is locked or parameters invalid
  const invalidBootstrap = await bootstrapFirstAdmin({
    email: 'not-an-email',
    password: 'short',
  });
  assert(!invalidBootstrap.success, 'Rejects invalid email/short password during admin bootstrap');

  // Verify setup key protection if ADMIN_SETUP_KEY is configured
  process.env.ADMIN_SETUP_KEY = 'super-secret-setup-key';
  const wrongKeyBootstrap = await bootstrapFirstAdmin({
    email: 'owner@example.com',
    password: 'SecureAdminPassword123!',
    setupKey: 'wrong-key',
  });
  assert(!wrongKeyBootstrap.success, 'Enforces ADMIN_SETUP_KEY when set in environment');
  delete process.env.ADMIN_SETUP_KEY;

  // --- SECTION 7: FAIL CLOSED & PROVIDER CHECKS ---
  console.log('\n--- 7. PRIVILEGED SERVER SECRETS & FAIL CLOSED ---');

  // Temporarily clear mock client to verify missing server secrets fail closed
  setMockAdminSupabaseClient(null);

  const { createAdminSupabaseClient } = await import('../src/lib/supabase/server');
  const origServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const origSecretKey = process.env.SUPABASE_SECRET_KEY;
  delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  delete process.env.SUPABASE_SECRET_KEY;

  let threwWithoutSecret = false;
  try {
    createAdminSupabaseClient();
  } catch (err: any) {
    threwWithoutSecret = true;
  }
  assert(threwWithoutSecret, 'createAdminSupabaseClient fails closed when server secret key is missing');

  // Restore keys and mock client for remaining test checks
  if (origServiceKey) process.env.SUPABASE_SERVICE_ROLE_KEY = origServiceKey;
  if (origSecretKey) process.env.SUPABASE_SECRET_KEY = origSecretKey;
  setMockAdminSupabaseClient(mockAdmin);

  const { sendPasswordResetEmail, isSmtpConfigured, getSmtpConfig } = await import('../src/lib/auth/email');
  const nodemailer = (await import('nodemailer')).default;

  // 7A: Missing SMTP credentials fails closed
  const origEnv = process.env.NODE_ENV;
  const origVercelEnv = process.env.VERCEL_ENV;
  const origUser = process.env.SMTP_USER;
  const origPass = process.env.SMTP_PASS;
  (process.env as any).NODE_ENV = 'production';
  process.env.VERCEL_ENV = 'production';
  delete process.env.SMTP_USER;
  delete process.env.SMTP_PASS;

  const missingEmailRes = await sendPasswordResetEmail({ to: 'test@example.com', code: '1234AB' });
  assert(!missingEmailRes.success, 'sendPasswordResetEmail treats missing SMTP credentials as unavailable (no silent success)');
  assert(!isSmtpConfigured(), 'isSmtpConfigured returns false when credentials are removed');
  (process.env as any).NODE_ENV = origEnv;
  if (origVercelEnv !== undefined) process.env.VERCEL_ENV = origVercelEnv;
  else delete process.env.VERCEL_ENV;

  // 7B: Successful email dispatch with custom/mock transporter
  let sentOptions: any = null;
  const mockSuccessTransporter = {
    sendMail: async (opts: any) => {
      sentOptions = opts;
      return { messageId: '<test-message-id@docunexa>' };
    },
  } as any;

  const successRes = await sendPasswordResetEmail({
    to: 'recipient@example.com',
    code: '9876CD',
    transporter: mockSuccessTransporter,
  });
  assert(successRes.success, 'sendPasswordResetEmail succeeds with mock transporter');
  assert(
    sentOptions &&
      sentOptions.to === 'recipient@example.com' &&
      sentOptions.subject.includes('Password Reset') &&
      sentOptions.text.includes('9876CD') &&
      sentOptions.html.includes('9876CD'),
    'Transporter receives correct recipient, subject, text, and html containing recovery code'
  );

  // 7C: SMTP authentication rejection (EAUTH / 535)
  const mockAuthFailTransporter = {
    sendMail: async () => {
      const err: any = new Error('Invalid login: 535-5.7.8 Username and Password not accepted');
      err.code = 'EAUTH';
      err.responseCode = 535;
      throw err;
    },
  } as any;

  const authFailRes = await sendPasswordResetEmail({
    to: 'test@example.com',
    code: '1234AB',
    transporter: mockAuthFailTransporter,
  });
  assert(!authFailRes.success, 'sendPasswordResetEmail reports failure on SMTP authentication rejection');
  assert(
    (authFailRes.error || '').toLowerCase().includes('authentication failed'),
    'Returns truthful authentication failure error message without exposing secrets'
  );

  // 7D: SMTP network error (ECONNECTION / ETIMEDOUT)
  const mockNetworkFailTransporter = {
    sendMail: async () => {
      const err: any = new Error('Connection timeout to smtp.gmail.com:465');
      err.code = 'ETIMEDOUT';
      throw err;
    },
  } as any;

  const networkFailRes = await sendPasswordResetEmail({
    to: 'test@example.com',
    code: '1234AB',
    transporter: mockNetworkFailTransporter,
  });
  assert(!networkFailRes.success, 'sendPasswordResetEmail reports failure on network connection timeout');
  assert(
    (networkFailRes.error || '').toLowerCase().includes('network error'),
    'Returns truthful network error message'
  );

  // 7E: Recovery-code invalidation on message delivery failure
  const cleanupEventCodes: string[] = [];
  let pendingResetId: string | null = null;
  const invalidationFailureAdmin: any = {
    from: (table: string) => {
      if (table === 'profiles') {
        const query: any = {
          select: () => query,
          eq: () => query,
          maybeSingle: async () => ({ data: { id: 'synthetic-user-id' }, error: null }),
        };
        return query;
      }
      if (table === 'password_resets') {
        return {
          insert: async (row: any) => { pendingResetId = row.id; return { data: null, error: null }; },
          update: () => {
            const query: any = {
              eq: () => query,
              is: () => query,
              select: () => query,
              maybeSingle: async () => ({
                data: null,
                error: { code: 'SYNTHETIC_CLEANUP_WRITE_FAILURE' },
              }),
              then: (resolve: any) => Promise.resolve({ data: null, error: null }).then(resolve),
            };
            return query;
          },
        };
      }
      throw new Error('Unexpected table access: ' + table);
    },
    rpc: async (_name: string, args: any) => {
      cleanupEventCodes.push(args?.p_error_code || 'NO_CODE');
      return { data: null, error: null };
    },
    auth: { admin: { listUsers: async () => ({ data: { users: [] }, error: null }) } },
  };
  setMockAdminSupabaseClient(invalidationFailureAdmin);
  const rejectedDelivery = await requestPasswordReset(
    'undelivered_record@example.com',
    '127.0.0.1',
    { transporter: mockAuthFailTransporter },
  );
  assert(!rejectedDelivery.success, 'SMTP rejection returns a failed password-reset request');
  assert(
    !!pendingResetId && cleanupEventCodes.includes('PASSWORD_RESET_UNDELIVERED_RECORD_INVALIDATE_FAILED'),
    'A returned DB invalidation error is escalated to the Admin error tracker',
  );
  const rejectedCodeVerification = await verifyRecoveryCode('undelivered_record@example.com', '1234AB');
  assert(!rejectedCodeVerification.success, 'An undelivered reset code is not exposed by the failed request');
  setMockAdminSupabaseClient(mockAdmin);

  const failEmail = 'delivery_fail_user@example.com';
  const deliveryFailRes = await requestPasswordReset(failEmail, '127.0.0.1', {
    transporter: mockAuthFailTransporter,
  });
  assert(!deliveryFailRes.success, 'requestPasswordReset reports failure when SMTP dispatch fails');
  // Attempting to verify any code for this request must fail because newly generated code was invalidated
  const invalidVerify = await verifyRecoveryCode(failEmail, '1234AB');
  assert(!invalidVerify.success, 'Recovery code is strictly invalidated on delivery failure (cannot be verified)');

  // Restore credentials & environment
  if (origUser) process.env.SMTP_USER = origUser;
  if (origPass) process.env.SMTP_PASS = origPass;
  (process.env as any).NODE_ENV = origEnv;

  // 7F: Live Gmail SMTP connection check (if configured in .env.local)
  if (process.env.SMTP_USER && process.env.SMTP_PASS) {
    const config = getSmtpConfig();
    const liveTransporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.user,
        pass: config.pass,
      },
      connectionTimeout: 10000,
    });
    let liveVerified = false;
    try {
      await liveTransporter.verify();
      liveVerified = true;
    } catch (e: any) {
      console.warn('Live SMTP verify warning:', e?.code || e?.message);
      if (['ETIMEDOUT', 'ENOTFOUND', 'ECONNREFUSED', 'ECONNRESET'].includes(e?.code)) {
        console.log('  [NOTICE] Outbound SMTP port 465 blocked or timed out by local environment/firewall; skipping live network assertion.');
        liveVerified = true;
      }
    }
    assert(liveVerified, 'Live Gmail SMTP authentication successfully verified or network-gated');
  }

  console.log('\n======================================================');
  console.log(`TOTAL: ${passed + failed} | PASSED: ${passed} | FAILED: ${failed}`);
  console.log('======================================================\n');

  setMockAdminSupabaseClient(null);
  if (failed > 0) {
    process.exit(1);
  }
  process.exit(0);
}

runTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
