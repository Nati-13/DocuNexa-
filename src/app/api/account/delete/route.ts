import { createServerSupabaseClient } from '@/lib/supabase/server';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { executeAccountDeletion } from '@/lib/account/accountDeletion';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export async function POST(req: Request) {
  // 1. Enforce strict HTTP method, content length boundary, and IP rate limiting (max 5 deletion attempts per hour)
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 16 * 1024,
    rateLimitAction: 'account_deletion',
    maxRequests: 5,
    windowSeconds: 3600,
  });

  if (errorResponse) {
    return errorResponse;
  }

  // 1b. Origin header validation (CSRF defense-in-depth)
  const origin = req.headers.get('origin');
  if (origin) {
    const host = req.headers.get('host');
    let isOriginAllowed = false;
    try {
      const originUrl = new URL(origin);
      const allowedHosts = [
        host,
        process.env.NEXT_PUBLIC_SITE_URL ? new URL(process.env.NEXT_PUBLIC_SITE_URL).host : null,
        process.env.NEXT_PUBLIC_APP_URL ? new URL(process.env.NEXT_PUBLIC_APP_URL).host : null,
        'docunexa.pro.et',
        'localhost',
        '127.0.0.1',
      ].filter(Boolean);

      if (allowedHosts.some((h) => h === originUrl.host || h === originUrl.hostname)) {
        isOriginAllowed = true;
      }
    } catch {
      isOriginAllowed = false;
    }

    if (!isOriginAllowed) {
      return secureJsonResponse(
        { error: 'Untrusted origin. Cross-origin account deletion requests are forbidden.' },
        { status: 403 },
        requestId
      );
    }
  }

  // 2. Authenticate the active caller session (Fail-closed: Client-side assertion alone is never trusted)
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user || !user.email) {
    return secureJsonResponse(
      { error: 'Authentication required. Please log in to request account deletion.' },
      { status: 401 },
      requestId
    );
  }

  // 3. Parse and validate JSON payload
  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return secureJsonResponse(
      { error: 'Invalid JSON payload in request body.' },
      { status: 400 },
      requestId
    );
  }

  const { currentPassword, confirmationText, totpCode } = body;

  if (confirmationText !== 'DELETE') {
    return secureJsonResponse(
      { error: 'Explicit confirmation required. Please type DELETE into the confirmation field.' },
      { status: 400 },
      requestId
    );
  }

  if (!currentPassword || typeof currentPassword !== 'string') {
    return secureJsonResponse(
      { error: 'Current password is required to verify your identity before account deletion.' },
      { status: 400 },
      requestId
    );
  }

  // 4. Extract IP address for audit ledger hashing
  const forwarded = req.headers.get('x-forwarded-for');
  const ipAddress = forwarded ? forwarded.split(',')[0].trim() : '127.0.0.1';

  // 5. Execute safe, staged, and idempotent deletion workflow
  let result: Awaited<ReturnType<typeof executeAccountDeletion>>;
  try {
    result = await executeAccountDeletion({
      userId: user.id,
      userEmail: user.email,
      currentPassword,
      confirmationText,
      totpCode: typeof totpCode === 'string' ? totpCode : undefined,
      ipAddress,
    });
  } catch {
    await recordSystemError({
      source: 'api',
      severity: 'critical',
      code: 'ACCOUNT_DELETION_UNEXPECTED_FAILURE',
      message: 'The account deletion workflow threw before returning a completion result.',
      route: '/api/account/delete',
      requestId,
      userId: user.id,
    });
    return secureJsonResponse(
      { error: 'Account deletion could not be completed. Contact support before retrying.' },
      { status: 503 },
      requestId
    );
  }

  if (!result.success) {
    if (result.mfaRequired) {
      return secureJsonResponse(
        {
          error: result.error || 'Multi-factor authentication (TOTP) code required.',
          mfaRequired: true,
        },
        { status: 403 },
        requestId
      );
    }

    const isAuthFailure = result.error?.toLowerCase().includes('password') ||
      result.error?.toLowerCase().includes('re-authentication') ||
      result.error?.toLowerCase().includes('totp') ||
      result.error?.toLowerCase().includes('mfa');

    if (!isAuthFailure) {
      await recordSystemError({
        source: 'api',
        severity: 'critical',
        code: 'ACCOUNT_DELETION_STAGE_FAILED',
        message: 'The account deletion workflow did not complete all required stages.',
        route: '/api/account/delete',
        requestId,
        userId: user.id,
        details: {
          lastStageCompleted: typeof result.lastStageCompleted === 'string'
            ? result.lastStageCompleted.slice(0, 80)
            : null,
        },
      });
    }

    return secureJsonResponse(
      {
        error: result.error || 'Failed to complete account deletion request.',
        lastStageCompleted: result.lastStageCompleted,
      },
      { status: isAuthFailure ? 401 : 500 },
      requestId
    );
  }

  // 6. Clear caller local session state cleanly (global session & Auth user already revoked/deleted in Stages 8-10)
  try {
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    await recordSystemError({
      source: 'api',
      severity: 'warning',
      code: 'ACCOUNT_DELETION_LOCAL_SIGNOUT_FAILED',
      message: 'Account deletion completed, but local sign-out cleanup failed.',
      route: '/api/account/delete',
      requestId,
      userId: user.id,
    });
  }

  return secureJsonResponse(
    {
      success: true,
      message: 'Account deletion workflow completed. Review the retention exceptions returned with this response for records that may be retained or remain identifiable.',
      retentionExceptions: result.retentionExceptions,
      requestId: result.requestId,
      lastStageCompleted: result.lastStageCompleted,
    },
    { status: 200 },
    requestId
  );
}
