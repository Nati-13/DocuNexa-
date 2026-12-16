import { resendEmailVerificationCode } from '@/lib/auth/emailVerification';
import { validateEmail } from '@/lib/auth';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { getClientIp } from '@/lib/security/rateLimit';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export async function POST(req: Request) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 16 * 1024,
    rateLimitAction: 'auth-resend-confirm',
    maxRequests: 3,
    windowSeconds: 60,
  });

  if (errorResponse) return errorResponse;

  try {
    let body: any;
    try {
      body = await req.json();
    } catch {
      return secureJsonResponse({ error: 'Malformed request JSON.' }, { status: 400 }, requestId);
    }

    if (!body || typeof body !== 'object' || Array.isArray(body) ||
        typeof body.email !== 'string' || !validateEmail(body.email.trim().toLowerCase())) {
      return secureJsonResponse({ error: 'A valid email address is required.' }, { status: 400 }, requestId);
    }

    const result = await resendEmailVerificationCode(body.email, getClientIp(req));
    if (!result.success) {
      await recordSystemError({
        source: 'api',
        severity: 'warning',
        code: 'AUTH_RESEND_CODE_NOT_SENT',
        message: 'A verification-code resend could not be completed.',
        route: '/api/auth/resend-confirmation',
        requestId,
      });
      return secureJsonResponse(
        { error: result.error || 'We could not send a verification code right now. Please try again later.' },
        { status: result.statusCode || 503 },
        requestId,
      );
    }

    return secureJsonResponse(
      {
        success: true,
        message: result.message || 'If an unverified account exists for this email, a new verification code will be sent.',
      },
      { status: 200 },
      requestId,
    );
  } catch (error: unknown) {
    await recordSystemError({
      source: 'api',
      severity: 'error',
      code: 'AUTH_RESEND_CODE_HANDLER_FAILED',
      message: 'The verification-code resend handler failed unexpectedly.',
      route: '/api/auth/resend-confirmation',
      requestId,
      details: { errorType: error instanceof Error ? error.name : 'UNKNOWN' },
    });
    return secureJsonResponse(
      { error: 'Email verification is temporarily unavailable. Please try again later.', requestId },
      { status: 503 },
      requestId,
    );
  }
}
