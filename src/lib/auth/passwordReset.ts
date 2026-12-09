import crypto from 'crypto';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { validatePasswordStrength } from '@/lib/auth';
import { hashClientIdentifier } from '@/lib/security/rateLimit';
import { sendPasswordResetEmail, isSmtpConfigured } from './email';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export interface PasswordResetRecord {
  id: string;
  userId: string;
  email: string;
  codeHash: string;
  expiresAt: number; // timestamp ms
  attempts: number;
  maxAttempts: number;
  usedAt: number | null;
  createdAt: number;
  requestIpHash?: string;
  verificationTokenHash?: string;
}

// In-memory recovery vault fallback for testing and database failover
const memoryResetVault = new Map<string, PasswordResetRecord>();

/**
 * Generates a cryptographically secure 6-character recovery code in the format:
 * 4 digits + 2 uppercase letters (e.g. 4827AB).
 * NEVER uses Math.random().
 */
export function generateRecoveryCode(): string {
  const digits = String(crypto.randomInt(0, 10000)).padStart(4, '0');
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const letter1 = alphabet[crypto.randomInt(0, 26)];
  const letter2 = alphabet[crypto.randomInt(0, 26)];
  return `${digits}${letter1}${letter2}`;
}

/**
 * Validates whether a given code conforms to the 4 digits + 2 uppercase letters format.
 */
export function isValidRecoveryCodeFormat(code: string): boolean {
  if (!code || typeof code !== 'string') return false;
  return /^\d{4}[A-Z]{2}$/.test(code.trim());
}

/**
 * Returns a server-only pepper for recovery-code and reset-token HMACs.
 * A dedicated value is preferred; the existing Supabase server secret is the
 * fallback so deployments do not need a new environment variable.
 */
function getPasswordResetHashPepper(): string {
  const pepper =
    process.env.PASSWORD_RESET_HASH_SECRET?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!pepper) {
    throw new Error('A server-only password reset hashing secret is required.');
  }
  return pepper;
}

/** HMAC-SHA256 prevents offline guessing of the low-entropy recovery code. */
export function hashResetSecret(secret: string): string {
  if (typeof secret !== 'string') {
    throw new Error('Password reset secret must be a string.');
  }
  return crypto
    .createHmac('sha256', getPasswordResetHashPepper())
    .update(secret.trim())
    .digest('hex');
}

/** Legacy digest accepted only to complete still-valid pre-HMAC reset records. */
function hashLegacyResetSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret.trim()).digest('hex');
}

/**
 * Retires a reset record whose code was not successfully delivered or whose
 * request aborted after persistence. Confirm the conditional update actually
 * matched a still-pending row; a returned Supabase error or zero-row update is
 * never silently treated as successful cleanup.
 */
async function invalidateUndeliveredResetRecord(
  admin: any,
  recordId: string,
  errorCode: 'PASSWORD_RESET_UNDELIVERED_RECORD_INVALIDATE_FAILED' | 'PASSWORD_RESET_REQUEST_CLEANUP_FAILED',
): Promise<boolean> {
  try {
    const { data, error } = await admin
      .from('password_resets')
      .update({ used_at: new Date().toISOString() })
      .eq('id', recordId)
      .is('used_at', null)
      .select('id')
      .maybeSingle();

    if (!error && data?.id === recordId) {
      return true;
    }

    await recordSystemError({
      source: 'database',
      severity: 'critical',
      code: errorCode,
      message: 'An undelivered password reset record could not be confirmed as invalidated.',
      route: '/api/auth/reset-password/request',
      details: { databaseCode: error?.code || 'RESET_RECORD_NOT_CONFIRMED_INVALID' },
    });
    return false;
  } catch {
    await recordSystemError({
      source: 'database',
      severity: 'critical',
      code: errorCode,
      message: 'The password reset record cleanup operation threw an exception.',
      route: '/api/auth/reset-password/request',
    });
    return false;
  }
}

/**
 * Initiates a password reset request.
 * - Always returns a generic safe message (prevents email enumeration).
 * - Invalidates any previous pending reset codes for this email.
 * - Generates and hashes the custom 4-digit + 2-letter code.
 * - Sets a 10-minute expiration.
 */
export async function requestPasswordReset(
  rawEmail: string,
  ip: string = '127.0.0.1',
  options?: { transporter?: any }
): Promise<{ success: boolean; message: string; error?: string; debugCode?: string }> {
  const email = rawEmail.trim().toLowerCase();
  const genericMessage = "If an account exists for this email, we've sent a password reset code.";

  if (!email || !email.includes('@')) {
    return { success: true, message: genericMessage };
  }

  // Check email service availability upfront so we return a truthful failure status
  // without leaking whether the account exists
  if (process.env.VERCEL_ENV !== 'production' && !options?.transporter) {
    if (process.env.NODE_ENV !== 'test') {
      const isPreview = process.env.VERCEL_ENV === 'preview';
      const msg = isPreview
        ? 'Password reset email service is disabled in preview deployments.'
        : 'Password reset email service is permitted only on Vercel Production deployments.';
      return {
        success: false,
        error: msg,
        message: msg,
      };
    }
  }

  const isEmailServiceAvailable = isSmtpConfigured() || process.env.NODE_ENV === 'test' || Boolean(options?.transporter);
  if (!isEmailServiceAvailable) {
    return {
      success: false,
      error: 'Password reset email service is currently not configured or unavailable.',
      message: 'Password reset email service is currently not configured or unavailable.',
    };
  }

  let recordId: string | null = null;
  let dbPersisted = false;
  let admin: any = null;

  try {
    admin = createAdminSupabaseClient();

    // 1. Check if user exists in profiles or auth
    // public.profiles is the application's indexed, email-addressable account
    // directory. Signup creates it transactionally via the auth.users trigger and
    // server-side upsert; do not scan a truncated first page of auth.users.
    const { data: profile, error: profileLookupError } = await admin
      .from('profiles')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (profileLookupError) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'PASSWORD_RESET_REQUEST_PROFILE_LOOKUP_FAILED',
        message: 'The password reset account lookup failed.',
        route: '/api/auth/reset-password/request',
        details: { databaseCode: profileLookupError.code || 'PROFILE_LOOKUP_FAILED' },
      });
      return {
        success: false,
        error: 'Password reset service is temporarily unavailable. Please try again later.',
        message: 'Password reset service is temporarily unavailable. Please try again later.',
      };
    }

    let targetUserId = profile?.id;

    // A missing profile is a confirmed no-account result. Return the same
    // generic message as a successful dispatch to prevent email enumeration.
    if (!targetUserId) {
      if (process.env.NODE_ENV === 'test') {
        targetUserId = 'test-mock-user-uuid';
      } else {
        return { success: true, message: genericMessage };
      }
    }

    // 2. Generate secure code and hashes
    const code = generateRecoveryCode();
    const codeHash = hashResetSecret(code);
    const now = Date.now();
    const expiresAt = now + 10 * 60 * 1000; // 10 minutes
    const ipHash = hashClientIdentifier(ip, 'reset-request', 'pwd-reset');
    recordId = crypto.randomUUID();

    // Memory-based reset storage is permitted strictly for unit test execution
    if (process.env.NODE_ENV === 'test') {
      for (const [id, rec] of memoryResetVault.entries()) {
        if (rec.email === email && rec.usedAt === null) {
          rec.usedAt = now;
        }
      }

      const memoryRecord: PasswordResetRecord = {
        id: recordId,
        userId: targetUserId,
        email,
        codeHash,
        expiresAt,
        attempts: 0,
        maxAttempts: 5,
        usedAt: null,
        createdAt: now,
        requestIpHash: ipHash,
      };
      memoryResetVault.set(recordId, memoryRecord);
    }

    // Save in database table
    try {
      // Invalidate all prior pending requests before creating or emailing a new
      // code. A failed invalidation must not leave an older code usable.
      const { error: invalidateError } = await admin
        .from('password_resets')
        .update({ used_at: new Date().toISOString() })
        .eq('email', email)
        .is('used_at', null);

      if (invalidateError) {
        await recordSystemError({
          source: 'database',
          severity: 'error',
          code: 'PASSWORD_RESET_PRIOR_CODES_INVALIDATE_FAILED',
          message: 'Existing password reset requests could not be invalidated before issuing a new code.',
          route: '/api/auth/reset-password/request',
          details: { databaseCode: invalidateError.code || 'RESET_INVALIDATION_FAILED' },
        });
        return {
          success: false,
          error: 'Password reset service is temporarily unavailable. Please try again later.',
          message: 'Password reset service is temporarily unavailable. Please try again later.',
        };
      }

      const { error: insertError } = await admin.from('password_resets').insert({
        id: recordId,
        user_id: targetUserId,
        email,
        code_hash: codeHash,
        expires_at: new Date(expiresAt).toISOString(),
        attempts: 0,
        max_attempts: 5,
        created_at: new Date(now).toISOString(),
        request_ip_hash: ipHash,
      });

      if (!insertError) {
        dbPersisted = true;
      } else {
        await recordSystemError({
          source: 'database',
          severity: 'error',
          code: 'PASSWORD_RESET_RECORD_INSERT_FAILED',
          message: 'The new password reset request could not be persisted.',
          route: '/api/auth/reset-password/request',
          details: { databaseCode: insertError.code || 'RESET_INSERT_FAILED' },
        });
      }
    } catch {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'PASSWORD_RESET_RECORD_PERSIST_EXCEPTION',
        message: 'The password reset persistence operation threw an exception.',
        route: '/api/auth/reset-password/request',
      });
    }

    const isTestEnv = process.env.NODE_ENV === 'test';

    // Production durability guarantee: NEVER send a recovery email unless
    // the reset record was successfully persisted to the database.
    if (!dbPersisted && !isTestEnv) {
      if (recordId) {
        memoryResetVault.delete(recordId);
      }
      return {
        success: false,
        error: 'Password reset service is temporarily unavailable. Please try again later.',
        message: 'Password reset service is temporarily unavailable. Please try again later.',
      };
    }

    // 3. Send reset email
    const emailResult = await sendPasswordResetEmail({ to: email, code, transporter: options?.transporter });
    if (!emailResult.success) {
      // Never leave a code usable after email delivery failed. Confirm that the
      // durable record is actually retired; cleanup failures become Admin alerts.
      if (recordId) {
        memoryResetVault.delete(recordId);
        if (dbPersisted) {
          await invalidateUndeliveredResetRecord(
            admin,
            recordId,
            'PASSWORD_RESET_UNDELIVERED_RECORD_INVALIDATE_FAILED',
          );
        }
      }

      return {
        success: false,
        error: emailResult.error || 'Password reset email service is currently unavailable.',
        message: emailResult.error || 'Password reset email service is currently unavailable.',
      };
    }

    return {
      success: true,
      message: genericMessage,
      // debugCode only exposed in non-production test environments when requested
      debugCode: process.env.NODE_ENV === 'test' ? code : undefined,
    };
  } catch (err: any) {
    if (recordId) {
      memoryResetVault.delete(recordId);
      if (admin && dbPersisted) {
        await invalidateUndeliveredResetRecord(
          admin,
          recordId,
          'PASSWORD_RESET_REQUEST_CLEANUP_FAILED',
        );
      }
    }

    await recordSystemError({
      source: 'api',
      severity: 'error',
      code: 'PASSWORD_RESET_REQUEST_EXCEPTION',
      message: 'A password reset request failed before completion.',
      route: '/api/auth/reset-password/request',
      details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
    });

    const unavailableMessage = 'Password reset service is temporarily unavailable. Please try again later.';
    return {
      success: false,
      error: unavailableMessage,
      message: unavailableMessage,
    };
  }
}

/**
 * Verifies the 6-character recovery code.
 * - Rate limited to 5 attempts per request.
 * - Expires after 10 minutes.
 * - On success, generates a single-use authorization token.
 */
export async function verifyRecoveryCode(
  rawEmail: string,
  rawCode: string
): Promise<{ success: boolean; error?: string; resetToken?: string; statusCode?: number }> {
  if (typeof rawEmail !== 'string' || typeof rawCode !== 'string') {
    return { success: false, error: 'Invalid password reset request.' };
  }
  const email = rawEmail.trim().toLowerCase();
  const code = rawCode.trim().toUpperCase();

  if (!isValidRecoveryCodeFormat(code)) {
    return { success: false, error: 'Recovery code must be exactly 4 digits followed by 2 letters (e.g. 4827AB).' };
  }

  const codeHash = hashResetSecret(code);
  const now = Date.now();
  let admin: any = null;
  let dbRecord: any = null;

  // Check Database first
  try {
    admin = createAdminSupabaseClient();
    const { data, error: lookupError } = await admin
      .from('password_resets')
      .select('*')
      .eq('email', email)
      .is('used_at', null)
      .gt('expires_at', new Date(now).toISOString())
      .order('created_at', { ascending: false })
      .limit(1);

    if (lookupError) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'PASSWORD_RESET_VERIFY_LOOKUP_FAILED',
        message: 'The password reset verification lookup failed.',
        route: '/api/auth/reset-password/verify',
        details: { databaseCode: lookupError.code || 'RESET_LOOKUP_FAILED' },
      });
      return { success: false, error: 'Password reset verification is temporarily unavailable. Please try again.', statusCode: 503 };
    }

    if (data && data.length > 0) {
      dbRecord = data[0];
    }
  } catch {
    await recordSystemError({
      source: 'database',
      severity: 'error',
      code: 'PASSWORD_RESET_VERIFY_LOOKUP_EXCEPTION',
      message: 'The password reset verification lookup threw an exception.',
      route: '/api/auth/reset-password/verify',
    });
    return { success: false, error: 'Password reset verification is temporarily unavailable. Please try again.', statusCode: 503 };
  }

  // Check memory vault (allowed strictly for unit tests)
  let memoryRecord: PasswordResetRecord | null = null;
  if (process.env.NODE_ENV === 'test') {
    for (const rec of memoryResetVault.values()) {
      if (rec.email === email && rec.usedAt === null && rec.expiresAt > now) {
        if (!memoryRecord || rec.createdAt > memoryRecord.createdAt) {
          memoryRecord = rec;
        }
      }
    }
  }

  const record = dbRecord || (process.env.NODE_ENV === 'test' ? memoryRecord : null);

  if (!record) {
    return { success: false, error: 'Invalid or expired password reset request. Please request a new code.' };
  }

  const previousAttempts = Number(record.attempts ?? 0);
  const attempts = previousAttempts + 1;
  const maxAttempts = Number(record.max_attempts ?? record.maxAttempts ?? 5);
  const storedHash = record.code_hash || record.codeHash;

  // Retire malformed/over-limit records using an owner, state and counter
  // predicate so a stale concurrent read cannot invalidate a newer state.
  if (attempts > maxAttempts) {
    if (dbRecord) {
      const { data: invalidatedRow, error: invalidationError } = await admin
        .from('password_resets')
        .update({ used_at: new Date(now).toISOString() })
        .eq('id', record.id)
        .eq('attempts', previousAttempts)
        .eq('code_hash', storedHash)
        .is('used_at', null)
        .select('id')
        .maybeSingle();

      if (invalidationError) {
        await recordSystemError({
          source: 'database',
          severity: 'error',
          code: 'PASSWORD_RESET_LOCKOUT_INVALIDATE_FAILED',
          message: 'An over-limit password reset code could not be invalidated.',
          route: '/api/auth/reset-password/verify',
          details: { databaseCode: invalidationError.code || 'RESET_LOCKOUT_INVALIDATE_FAILED' },
        });
        return { success: false, error: 'Password reset verification is temporarily unavailable. Please request a new code.', statusCode: 503 };
      }
      if (!invalidatedRow) {
        return { success: false, error: 'This password reset request has changed. Please request a new code.', statusCode: 409 };
      }
    }
    if (memoryRecord) {
      memoryRecord.usedAt = now;
    }
    return { success: false, error: 'Maximum verification attempts exceeded. This reset code has been invalidated.' };
  }

  // Use compare-and-set on the previously observed attempt count and code
  // hash. Concurrent verifications cannot overwrite each other's counters
  // or obtain more than the configured number of guesses.
  if (dbRecord) {
    const { data: attemptRow, error: attemptUpdateError } = await admin
      .from('password_resets')
      .update({ attempts })
      .eq('id', record.id)
      .eq('attempts', previousAttempts)
      .eq('code_hash', storedHash)
      .is('used_at', null)
      .select('id')
      .maybeSingle();

    if (attemptUpdateError) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'PASSWORD_RESET_ATTEMPT_UPDATE_FAILED',
        message: 'The password reset verification attempt counter could not be persisted.',
        route: '/api/auth/reset-password/verify',
        details: { databaseCode: attemptUpdateError.code || 'RESET_ATTEMPT_UPDATE_FAILED' },
      });
      return { success: false, error: 'Password reset verification is temporarily unavailable. Please try again.', statusCode: 503 };
    }
    if (!attemptRow) {
      return { success: false, error: 'Another verification request changed this code. Please try again.', statusCode: 409 };
    }
  }
  if (memoryRecord) {
    memoryRecord.attempts = attempts;
  }

  // Compare the supplied recovery code with the stored HMAC (or legacy) hash.
  const isMatch =
    storedHash === codeHash ||
    // Backward compatibility for codes issued before HMAC hashing was deployed.
    storedHash === hashLegacyResetSecret(code);

  if (!isMatch) {
    const remaining = maxAttempts - attempts;
    if (remaining <= 0) {
      if (dbRecord) {
        const { data: invalidatedRow, error: invalidationError } = await admin
          .from('password_resets')
          .update({ used_at: new Date(now).toISOString() })
          .eq('id', record.id)
          .eq('attempts', attempts)
          .eq('code_hash', storedHash)
          .is('used_at', null)
          .select('id')
          .maybeSingle();

        if (invalidationError) {
          await recordSystemError({
            source: 'database',
            severity: 'error',
            code: 'PASSWORD_RESET_LOCKOUT_INVALIDATE_FAILED',
            message: 'A password reset code at its maximum failed-attempt count could not be invalidated.',
            route: '/api/auth/reset-password/verify',
            details: { databaseCode: invalidationError.code || 'RESET_LOCKOUT_INVALIDATE_FAILED' },
          });
          return { success: false, error: 'Password reset verification is temporarily unavailable. Please request a new code.', statusCode: 503 };
        }
        if (!invalidatedRow) {
          return { success: false, error: 'Another verification request changed this code. Please request a new code.', statusCode: 409 };
        }
      }
      if (memoryRecord) {
        memoryRecord.usedAt = now;
      }
      return { success: false, error: 'Maximum attempts reached. This code is now invalid. Please request a new one.' };
    }
    return { success: false, error: `Invalid recovery code. ${remaining} attempts remaining.` };
  }

  // Code matched! Generate single-use authorization token (valid for 15 minutes)
  const resetToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashResetSecret(resetToken);
  const tokenExpiresAt = now + 15 * 60 * 1000;

  // The recovery code is invalidated only when the single-use authorization
  // token and its 15-minute expiry are durably stored.
  if (dbRecord) {
    const { data: tokenRow, error: tokenUpdateError } = await admin
      .from('password_resets')
      .update({
        code_hash: 'INVALIDATED_AFTER_VERIFICATION',
        verification_token_hash: tokenHash,
        expires_at: new Date(tokenExpiresAt).toISOString(),
      })
      .eq('id', record.id)
      .eq('code_hash', storedHash)
      .eq('attempts', attempts)
      .is('used_at', null)
      .select('id')
      .maybeSingle();

    if (tokenUpdateError || !tokenRow) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'PASSWORD_RESET_TOKEN_PERSIST_FAILED',
        message: 'The verified password reset authorization token was not durably stored.',
        route: '/api/auth/reset-password/verify',
        details: { databaseCode: tokenUpdateError?.code || 'RESET_TOKEN_UPDATE_UNCONFIRMED' },
      });
      return { success: false, error: 'Password reset verification is temporarily unavailable. Please request a new code.', statusCode: 503 };
    }
  }
  if (memoryRecord) {
    memoryRecord.codeHash = 'INVALIDATED_AFTER_VERIFICATION';
    memoryRecord.verificationTokenHash = tokenHash;
    memoryRecord.expiresAt = tokenExpiresAt;
  }

  return { success: true, resetToken };
}

/**
 * Completes the password reset using the verified authorization token.
 * - Enforces password strength rules.
 * - Updates Supabase Auth password.
 * - Immediately invalidates the reset record and authorization token.
 */
export async function completePasswordReset(
  rawEmail: string,
  resetToken: string,
  newPassword: string
): Promise<{ success: boolean; error?: string; statusCode?: number }> {
  if (typeof rawEmail !== 'string' || typeof resetToken !== 'string' || typeof newPassword !== 'string') {
    return { success: false, error: 'Invalid password reset request.' };
  }
  const email = rawEmail.trim().toLowerCase();

  if (!resetToken) {
    return { success: false, error: 'Missing reset authorization token.' };
  }

  const strength = validatePasswordStrength(newPassword);
  if (!strength.valid) {
    return { success: false, error: strength.message || 'Password does not meet security requirements.' };
  }

  const tokenHash = hashResetSecret(resetToken);
  const legacyTokenHash = hashLegacyResetSecret(resetToken);
  const now = Date.now();
  let admin: any = null;
  let dbRecord: any = null;

  // Find record matching token
  try {
    admin = createAdminSupabaseClient();
    const { data, error: lookupError } = await admin
      .from('password_resets')
      .select('*')
      .eq('email', email)
      .in('verification_token_hash', [tokenHash, legacyTokenHash])
      .is('used_at', null)
      .gt('expires_at', new Date(now).toISOString())
      .order('created_at', { ascending: false })
      .limit(1);

    if (lookupError) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'PASSWORD_RESET_COMPLETE_LOOKUP_FAILED',
        message: 'The password reset authorization lookup failed.',
        route: '/api/auth/reset-password/confirm',
        details: { databaseCode: lookupError.code || 'RESET_TOKEN_LOOKUP_FAILED' },
      });
      return { success: false, error: 'Password reset is temporarily unavailable. Please try again.', statusCode: 503 };
    }

    if (data && data.length > 0) {
      dbRecord = data[0];
    }
  } catch {
    await recordSystemError({
      source: 'database',
      severity: 'error',
      code: 'PASSWORD_RESET_COMPLETE_LOOKUP_EXCEPTION',
      message: 'The password reset authorization lookup threw an exception.',
      route: '/api/auth/reset-password/confirm',
    });
    return { success: false, error: 'Password reset is temporarily unavailable. Please try again.', statusCode: 503 };
  }

  let memoryRecord: PasswordResetRecord | null = null;
  if (process.env.NODE_ENV === 'test') {
    for (const rec of memoryResetVault.values()) {
      if (rec.email === email && rec.verificationTokenHash === tokenHash && rec.usedAt === null && rec.expiresAt > now) {
        memoryRecord = rec;
        break;
      }
    }
  }

  const record = dbRecord || (process.env.NODE_ENV === 'test' ? memoryRecord : null);
  if (!record) {
    return { success: false, error: 'Invalid or expired password reset authorization. Please restart the reset process.' };
  }

  const userId = record.user_id || record.userId;
  if (!userId) {
    return { success: false, error: 'Account identity could not be verified.' };
  }

  // Consume the token atomically before changing the password. Only one
  // concurrent request can claim a matching, unexpired, unused token.
  const nowIso = new Date(now).toISOString();
  if (dbRecord) {
    const { data: claimedRecord, error: claimError } = await admin
      .from('password_resets')
      .update({ used_at: nowIso, verification_token_hash: null })
      .eq('id', record.id)
      .eq('email', email)
      .eq('verification_token_hash', record.verification_token_hash || tokenHash)
      .is('used_at', null)
      .gt('expires_at', nowIso)
      .select('id, user_id')
      .maybeSingle();

    if (claimError) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'PASSWORD_RESET_TOKEN_CONSUME_FAILED',
        message: 'The password reset authorization token could not be consumed.',
        route: '/api/auth/reset-password/confirm',
        details: { databaseCode: claimError.code || 'RESET_TOKEN_CONSUME_FAILED' },
      });
      return { success: false, error: 'Password reset is temporarily unavailable. Please request a new reset code.', statusCode: 503 };
    }
    if (!claimedRecord) {
      return { success: false, error: 'Invalid, expired, or already used password reset authorization. Please restart the reset process.' };
    }
  }

  if (memoryRecord) {
    if (memoryRecord.usedAt !== null || memoryRecord.expiresAt <= now || memoryRecord.verificationTokenHash !== tokenHash) {
      return { success: false, error: 'Invalid, expired, or already used password reset authorization. Please restart the reset process.' };
    }
    memoryRecord.usedAt = now;
    memoryRecord.verificationTokenHash = undefined;
  }

  // A failed Auth update still leaves the one-time token consumed; the user
  // can request a fresh code, but the same token can never be replayed.
  if (userId !== 'test-mock-user-uuid') {
    let updateError: { code?: string } | null = null;
    try {
      const { error } = await admin.auth.admin.updateUserById(userId, {
        password: newPassword,
      });
      if (error) updateError = error;
    } catch {
      updateError = { code: 'AUTH_PASSWORD_UPDATE_EXCEPTION' };
    }

    if (updateError) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'PASSWORD_RESET_AUTH_UPDATE_FAILED',
        message: 'The one-time reset token was consumed, but Supabase Auth did not confirm the password update.',
        route: '/api/auth/reset-password/confirm',
        userId,
        details: { authCode: updateError.code || 'AUTH_PASSWORD_UPDATE_FAILED' },
      });
      return { success: false, error: 'Password could not be updated. Request a new recovery code and try again.', statusCode: 503 };
    }
  }

  return { success: true };
}
