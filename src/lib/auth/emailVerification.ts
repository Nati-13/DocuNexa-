import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { hashClientIdentifier } from '@/lib/security/rateLimit';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
import { isEmailVerificationSmtpAllowed, sendEmailVerificationCode, sendWelcomeEmail } from '@/lib/auth/email';
import {
  generateEmailVerificationCode,
  hashEmailVerificationCode,
  isValidEmailVerificationCodeFormat,
} from '@/lib/auth/emailVerificationCore';

const CODE_LIFETIME_MS = 10 * 60 * 1000;
const RESEND_COOLDOWN_MS = 60 * 1000;

type VerificationResult = {
  success: boolean;
  error?: string;
  statusCode?: number;
  message?: string;
};

function safeDatabaseCode(error: any): string {
  const code = error?.code || 'EMAIL_VERIFICATION_DATABASE_ERROR';
  return /^[A-Za-z0-9_]{3,80}$/.test(code) ? code : 'EMAIL_VERIFICATION_DATABASE_ERROR';
}

async function invalidateUndeliveredCode(admin: any, recordId: string): Promise<void> {
  try {
    const { data, error } = await admin
      .from('email_verification_codes')
      .update({ used_at: new Date().toISOString() })
      .eq('id', recordId)
      .is('used_at', null)
      .select('id')
      .maybeSingle();

    if (!error && data?.id === recordId) return;

    await recordSystemError({
      source: 'database',
      severity: 'critical',
      code: 'EMAIL_VERIFICATION_UNDELIVERED_CODE_INVALIDATE_FAILED',
      message: 'An email verification code that was not delivered could not be confirmed as invalidated.',
      route: '/api/auth/signup',
      details: { databaseCode: safeDatabaseCode(error) },
    });
  } catch {
    await recordSystemError({
      source: 'database',
      severity: 'critical',
      code: 'EMAIL_VERIFICATION_UNDELIVERED_CODE_INVALIDATE_EXCEPTION',
      message: 'Invalidating an undelivered email verification code threw an exception.',
      route: '/api/auth/signup',
    });
  }
}

export async function issueEmailVerificationCode(
  userId: string,
  emailAddress: string,
  ipAddress: string,
  options?: { transporter?: any },
): Promise<VerificationResult & { debugCode?: string }> {
  const email = emailAddress.trim().toLowerCase();
  if (!userId || !email || !email.includes('@')) {
    return { success: false, error: 'A valid email verification request is required.', statusCode: 400 };
  }

  const testDelivery = process.env.NODE_ENV === 'test' || Boolean(options?.transporter);
  if (!testDelivery && !isEmailVerificationSmtpAllowed()) {
    return {
      success: false,
      error: 'Email verification delivery is disabled in this deployment environment.',
      statusCode: 503,
    };
  }

  const code = generateEmailVerificationCode();
  let codeHash: string;
  try {
    codeHash = hashEmailVerificationCode(code);
  } catch {
    return { success: false, error: 'Email verification is not configured.', statusCode: 503 };
  }

  const now = Date.now();
  const expiresAt = new Date(now + CODE_LIFETIME_MS).toISOString();
  const requestIpHash = hashClientIdentifier(ipAddress || '127.0.0.1', 'email-verification', 'signup-code');
  let admin: any;

  try {
    admin = createAdminSupabaseClient();
    // The database function locks by normalized email, invalidates every older
    // pending code, and inserts the new hashed code in one transaction.
    const { data: recordId, error } = await admin.rpc('issue_email_verification_code', {
      p_user_id: userId,
      p_email: email,
      p_code_hash: codeHash,
      p_expires_at: expiresAt,
      p_request_ip_hash: requestIpHash,
    });

    if (error || typeof recordId !== 'string' || !recordId) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'EMAIL_VERIFICATION_CODE_PERSIST_FAILED',
        message: 'The new email verification code could not be durably stored.',
        route: '/api/auth/signup',
        userId,
        details: { databaseCode: safeDatabaseCode(error) },
      });
      return { success: false, error: 'Email verification is temporarily unavailable. Please try again later.', statusCode: 503 };
    }

    const delivery = await sendEmailVerificationCode({
      to: email,
      code,
      transporter: options?.transporter,
    });

    if (!delivery.success) {
      await invalidateUndeliveredCode(admin, recordId);
      await recordSystemError({
        source: 'api',
        severity: 'warning',
        code: 'EMAIL_VERIFICATION_CODE_DELIVERY_FAILED',
        message: 'The verification code was stored but the existing SMTP mailer did not confirm delivery.',
        route: '/api/auth/signup',
        userId,
        details: { deliveryStatus: 'UNCONFIRMED' },
      });
      return {
        success: false,
        error: delivery.error || 'The verification email could not be sent. Please try again later.',
        statusCode: 503,
      };
    }

    return {
      success: true,
      message: 'A verification code has been sent to your email address.',
      debugCode: process.env.NODE_ENV === 'test' ? code : undefined,
    };
  } catch (error: unknown) {
    await recordSystemError({
      source: 'api',
      severity: 'error',
      code: 'EMAIL_VERIFICATION_CODE_ISSUE_FAILED',
      message: 'Creating or sending an email verification code failed unexpectedly.',
      route: '/api/auth/signup',
      userId,
      details: { errorType: error instanceof Error ? error.name : 'UNKNOWN' },
    });
    return { success: false, error: 'Email verification is temporarily unavailable. Please try again later.', statusCode: 503 };
  }
}

export async function resendEmailVerificationCode(
  emailAddress: string,
  ipAddress: string,
): Promise<VerificationResult> {
  const email = emailAddress.trim().toLowerCase();
  const genericMessage = 'If an unverified account exists for this email, a new code will be sent. A recently issued code remains valid for 10 minutes.';

  if (!email || !email.includes('@')) {
    return { success: true, message: genericMessage };
  }

  try {
    const admin: any = createAdminSupabaseClient();
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (profileError) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'EMAIL_VERIFICATION_RESEND_PROFILE_LOOKUP_FAILED',
        message: 'The account lookup failed during email verification resend.',
        route: '/api/auth/resend-confirmation',
        details: { databaseCode: safeDatabaseCode(profileError) },
      });
      return { success: false, error: 'Email verification is temporarily unavailable. Please try again later.', statusCode: 503 };
    }

    // Same outward response whether the account is absent or already verified.
    if (!profile?.id) return { success: true, message: genericMessage };

    const { data: authResult, error: authLookupError } = await admin.auth.admin.getUserById(profile.id);
    if (authLookupError || !authResult?.user) {
      await recordSystemError({
        source: 'api',
        severity: 'warning',
        code: 'EMAIL_VERIFICATION_RESEND_AUTH_LOOKUP_FAILED',
        message: 'The Auth account could not be checked during email verification resend.',
        route: '/api/auth/resend-confirmation',
        details: { authCode: safeDatabaseCode(authLookupError) },
      });
      return { success: false, error: 'Email verification is temporarily unavailable. Please try again later.', statusCode: 503 };
    }
    if (authResult.user.email_confirmed_at) {
      return { success: true, message: genericMessage };
    }

    const { data: pending, error: pendingError } = await admin
      .from('email_verification_codes')
      .select('created_at')
      .eq('email', email)
      .is('used_at', null)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();

    if (pendingError) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'EMAIL_VERIFICATION_RESEND_COOLDOWN_LOOKUP_FAILED',
        message: 'The email verification resend cooldown could not be checked.',
        route: '/api/auth/resend-confirmation',
        details: { databaseCode: safeDatabaseCode(pendingError) },
      });
      return { success: false, error: 'Email verification is temporarily unavailable. Please try again later.', statusCode: 503 };
    }

    if (pending?.created_at) {
      const createdAt = Date.parse(pending.created_at);
      if (Number.isFinite(createdAt) && Date.now() - createdAt < RESEND_COOLDOWN_MS) {
        return { success: true, message: genericMessage };
      }
    }

    const issued = await issueEmailVerificationCode(profile.id, email, ipAddress);
    if (!issued.success) {
      return { success: false, error: 'We could not send a verification code right now. Please try again later.', statusCode: issued.statusCode || 503 };
    }
    return { success: true, message: genericMessage };
  } catch (error: unknown) {
    await recordSystemError({
      source: 'api',
      severity: 'error',
      code: 'EMAIL_VERIFICATION_RESEND_FAILED',
      message: 'Resending an email verification code failed unexpectedly.',
      route: '/api/auth/resend-confirmation',
      details: { errorType: error instanceof Error ? error.name : 'UNKNOWN' },
    });
    return { success: false, error: 'Email verification is temporarily unavailable. Please try again later.', statusCode: 503 };
  }
}

export async function verifyEmailVerificationCode(
  emailAddress: string,
  rawCode: string,
): Promise<VerificationResult & { userId?: string }> {
  const email = emailAddress.trim().toLowerCase();
  const code = rawCode.trim().toUpperCase();

  if (!email || !email.includes('@') || !isValidEmailVerificationCodeFormat(code)) {
    return { success: false, error: 'Enter the 8-character code from your email.', statusCode: 400 };
  }

  let admin: any;
  let verification: any;
  try {
    admin = createAdminSupabaseClient();
    const codeHash = hashEmailVerificationCode(code);
    const { data, error } = await admin.rpc('verify_email_verification_code', {
      p_email: email,
      p_code_hash: codeHash,
    });

    if (error) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'EMAIL_VERIFICATION_CODE_CHECK_FAILED',
        message: 'The atomic email verification code check failed.',
        route: '/api/auth/verify-email-code',
        details: { databaseCode: safeDatabaseCode(error) },
      });
      return { success: false, error: 'Email verification is temporarily unavailable. Please try again.', statusCode: 503 };
    }

    verification = Array.isArray(data) ? data[0] : data;
  } catch (error: unknown) {
    await recordSystemError({
      source: 'api',
      severity: 'error',
      code: 'EMAIL_VERIFICATION_CODE_CHECK_EXCEPTION',
      message: 'The email verification code check threw an exception.',
      route: '/api/auth/verify-email-code',
      details: { errorType: error instanceof Error ? error.name : 'UNKNOWN' },
    });
    return { success: false, error: 'Email verification is temporarily unavailable. Please try again.', statusCode: 503 };
  }

  const status = verification?.verification_status;
  if (status !== 'verified') {
    const messages: Record<string, string> = {
      expired: 'That code has expired. Request a new verification code.',
      locked: 'Too many incorrect attempts. Request a new verification code.',
      invalid: 'The code is incorrect or has expired. Check it and try again.',
    };
    return {
      success: false,
      error: messages[status] || 'The code is incorrect or has expired. Request a new one.',
      statusCode: status === 'locked' ? 429 : 400,
    };
  }

  const userId = verification?.verified_user_id;
  if (typeof userId !== 'string' || !userId) {
    return { success: false, error: 'Email verification could not be completed. Request a new code.', statusCode: 503 };
  }

  try {
    const { data: authResult, error: authLookupError } = await admin.auth.admin.getUserById(userId);
    const user = authResult?.user;
    if (authLookupError || !user || user.id !== userId || user.email?.trim().toLowerCase() !== email) {
      await recordSystemError({
        source: 'api',
        severity: 'critical',
        code: 'EMAIL_VERIFICATION_AUTH_OWNER_MISMATCH',
        message: 'The verified code did not resolve to the expected Auth account and email owner.',
        route: '/api/auth/verify-email-code',
        userId,
        details: { authCode: safeDatabaseCode(authLookupError) },
      });
      return { success: false, error: 'Email verification could not be completed. Request a new code.', statusCode: 503 };
    }

    if (!user.email_confirmed_at) {
      const { error: confirmError } = await admin.auth.admin.updateUserById(userId, {
        email_confirm: true,
      });
      if (confirmError) {
        await recordSystemError({
          source: 'api',
          severity: 'critical',
          code: 'EMAIL_VERIFICATION_AUTH_CONFIRM_FAILED',
          message: 'The code was valid, but Supabase Auth could not mark the email as confirmed.',
          route: '/api/auth/verify-email-code',
          userId,
          details: { authCode: safeDatabaseCode(confirmError) },
        });
        return { success: false, error: 'Your code was accepted, but confirmation could not be saved. Request a new code.', statusCode: 503 };
      }
    }

    // Preserve the existing one-time welcome email behaviour, now triggered by
    // successful code verification rather than a link callback.
    if (
      process.env.VERCEL_ENV === 'production' &&
      user.email &&
      !user.app_metadata?.welcome_email_sent
    ) {
      try {
        const welcome = await sendWelcomeEmail({ to: user.email });
        if (welcome.success) {
          const { error: metadataError } = await admin.auth.admin.updateUserById(userId, {
            app_metadata: {
              ...(user.app_metadata || {}),
              welcome_email_sent: true,
            },
          });
          if (metadataError) {
            await recordSystemError({
              source: 'api',
              severity: 'warning',
              code: 'EMAIL_VERIFICATION_WELCOME_FLAG_UPDATE_FAILED',
              message: 'The welcome email was sent, but its sent marker could not be saved.',
              route: '/api/auth/verify-email-code',
              userId,
              details: { authCode: safeDatabaseCode(metadataError) },
            });
          }
        } else {
          await recordSystemError({
            source: 'api',
            severity: 'warning',
            code: 'EMAIL_VERIFICATION_WELCOME_EMAIL_FAILED',
            message: 'Email verification succeeded, but the non-critical welcome email was not confirmed as delivered.',
            route: '/api/auth/verify-email-code',
            userId,
            details: { deliveryStatus: 'UNCONFIRMED' },
          });
        }
      } catch (welcomeError: unknown) {
        await recordSystemError({
          source: 'api',
          severity: 'warning',
          code: 'EMAIL_VERIFICATION_WELCOME_EMAIL_EXCEPTION',
          message: 'The non-critical welcome email threw after successful email verification.',
          route: '/api/auth/verify-email-code',
          userId,
          details: { errorType: welcomeError instanceof Error ? welcomeError.name : 'UNKNOWN' },
        });
      }
    }

    return { success: true, message: 'Your email address has been verified.' };
  } catch (error: unknown) {
    await recordSystemError({
      source: 'api',
      severity: 'error',
      code: 'EMAIL_VERIFICATION_COMPLETE_FAILED',
      message: 'Completing email verification failed unexpectedly.',
      route: '/api/auth/verify-email-code',
      userId,
      details: { errorType: error instanceof Error ? error.name : 'UNKNOWN' },
    });
    return { success: false, error: 'Email verification is temporarily unavailable. Please try again.', statusCode: 503 };
  }
}
