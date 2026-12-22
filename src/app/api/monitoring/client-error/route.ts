import { NextRequest } from 'next/server';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { getCurrentProfile } from '@/lib/supabase/server';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export const dynamic = 'force-dynamic';

const ALLOWED_CODES = new Set([
  'REACT_ERROR_BOUNDARY',
  'UNHANDLED_WINDOW_ERROR',
  'UNHANDLED_PROMISE_REJECTION',
]);

export async function POST(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 4 * 1024,
    rateLimitAction: 'client-error-report',
    maxRequests: 8,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const body = await req.json().catch(() => ({}));
    const code = typeof body?.code === 'string' ? body.code : '';
    const route = typeof body?.path === 'string' ? body.path : null;
    const digest = typeof body?.digest === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(body.digest)
      ? body.digest
      : null;

    if (!ALLOWED_CODES.has(code)) {
      return secureJsonResponse({ success: false, error: 'Invalid error report.' }, { status: 400 }, requestId);
    }

    const profile = await getCurrentProfile().catch(() => null);
    await recordSystemError({
      source: 'client',
      severity: 'error',
      code,
      message: 'Client runtime error; detailed client message intentionally omitted to protect private user content.',
      route,
      requestId,
      userId: profile?.id || null,
      details: digest ? { clientDigest: digest } : {},
    });

    return secureJsonResponse({ success: true }, {
      status: 202,
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    }, requestId);
  } catch {
    return secureJsonResponse({ success: false }, { status: 202 }, requestId);
  }
}
