import { verifyEmailVerificationCode } from '@/lib/auth/emailVerification';
import { validateEmail } from '@/lib/auth';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export async function POST(req: Request) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 16 * 1024,
    rateLimitAction: 'auth-verify-email-code',
    maxRequests: 10,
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
        typeof body.email !== 'string' || typeof body.code !== 'string') {
      return secureJsonResponse({ error: 'Email and verification code are required.' }, { status: 400 }, requestId);
    }

    const email = body.email.trim().toLowerCase();
    if (!validateEmail(email)) {
      return secureJsonResponse({ error: 'Please enter a valid email address.' }, { status: 400 }, requestId);
    }

    const result = await verifyEmailVerificationCode(email, body.code);
    if (!result.success) {
      return secureJsonResponse(
        { error: result.error || 'The verification code could not be accepted.' },
        { status: result.statusCode || 400 },
        requestId,
      );
    }

    return secureJsonResponse(
      { success: true, message: 'Your email address has been verified. You can now sign in.' },
      { status: 200 },
      requestId,
    );
  } catch (error: unknown) {
    await recordSystemError({
      source: 'api',
      severity: 'error',
      code: 'AUTH_VERIFY_EMAIL_CODE_HANDLER_FAILED',
      message: 'The email verification code handler failed unexpectedly.',
      route: '/api/auth/verify-email-code',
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
