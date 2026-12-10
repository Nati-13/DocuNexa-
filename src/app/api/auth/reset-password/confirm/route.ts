import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { completePasswordReset } from '@/lib/auth/passwordReset';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export async function POST(req: Request) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 16 * 1024,
    rateLimitAction: 'pwd-reset-confirm',
    maxRequests: 5,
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
      return secureJsonResponse({ error: 'Invalid password reset request.' }, { status: 400 }, requestId);
    }
    const { email, resetToken, newPassword, confirmPassword } = body;

    if (typeof email !== 'string' || typeof resetToken !== 'string' || typeof newPassword !== 'string' || !email || !resetToken || !newPassword) {
      return secureJsonResponse({ error: 'Missing required reset parameters.' }, { status: 400 }, requestId);
    }

    if (newPassword !== confirmPassword) {
      return secureJsonResponse({ error: 'Passwords do not match.' }, { status: 400 }, requestId);
    }

    const result = await completePasswordReset(email, resetToken, newPassword);
    if (!result.success) {
      return secureJsonResponse({ error: result.error || 'Password reset failed.' }, { status: result.statusCode || 400 }, requestId);
    }

    return secureJsonResponse(
      { success: true, message: 'Your password has been reset successfully. You can now sign in.' },
      { status: 200 },
      requestId
    );
  } catch (err: unknown) {
    await recordSystemError({
      source: 'api',
      severity: 'error',
      code: 'PASSWORD_RESET_COMPLETE_HANDLER_FAILED',
      message: 'The password reset completion handler failed unexpectedly.',
      route: '/api/auth/reset-password/confirm',
      requestId,
      details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
    });
    return secureJsonResponse(
      { error: 'Password reset is temporarily unavailable. Please try again.' },
      { status: 503 },
      requestId
    );
  }
}
