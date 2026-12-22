import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { verifyRecoveryCode } from '@/lib/auth/passwordReset';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export async function POST(req: Request) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 16 * 1024,
    rateLimitAction: 'pwd-reset-verify',
    maxRequests: 10,
    windowSeconds: 60,
  });

  if (errorResponse) {
    return errorResponse;
  }

  try {
    let body: any;
    try {
      body = await req.json();
    } catch {
      return secureJsonResponse({ error: 'Malformed request JSON.' }, { status: 400 }, requestId);
    }

    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return secureJsonResponse({ error: 'Invalid verification request.' }, { status: 400 }, requestId);
    }
    const { email, code } = body;
    if (typeof email !== 'string' || typeof code !== 'string' || !email || !code) {
      return secureJsonResponse({ error: 'Email and recovery code are required.' }, { status: 400 }, requestId);
    }

    const result = await verifyRecoveryCode(email, code);
    if (!result.success) {
      return secureJsonResponse({ error: result.error || 'Verification failed.' }, { status: result.statusCode || 400 }, requestId);
    }

    return secureJsonResponse(
      { success: true, resetToken: result.resetToken },
      { status: 200 },
      requestId
    );
  } catch (err: unknown) {
    await recordSystemError({
      source: 'api',
      severity: 'error',
      code: 'PASSWORD_RESET_VERIFY_HANDLER_FAILED',
      message: 'The password reset verification handler failed unexpectedly.',
      route: '/api/auth/reset-password/verify',
      requestId,
      details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
    });
    return secureJsonResponse(
      { error: 'Password reset verification is temporarily unavailable. Please try again.' },
      { status: 503 },
      requestId
    );
  }
}
