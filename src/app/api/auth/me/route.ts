import { getCurrentProfile, hasUserAcceptedCurrentTerms } from '@/lib/supabase/server';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
  });

  if (errorResponse) {
    return errorResponse;
  }

  try {
    const profile = await getCurrentProfile();
    if (!profile) {
      return secureJsonResponse({ authenticated: false, user: null, hasConsent: false }, { status: 200 }, requestId);
    }

    const hasConsent = await hasUserAcceptedCurrentTerms(profile.id);

    return secureJsonResponse({
      authenticated: true,
      hasConsent,
      user: {
        id: profile.id,
        email: profile.email,
        plan: profile.plan,
        subscription_expires_at: profile.subscription_expires_at || null,
        subscription_started_at: profile.subscription_started_at || null,
        is_lifetime_ad_free: Boolean(profile.is_lifetime_ad_free || profile.plan === 'ad_free'),
        created_at: profile.created_at,
      },
    }, { status: 200 }, requestId);
  } catch (err: unknown) {
    await recordSystemError({
      source: 'api',
      severity: 'error',
      code: 'AUTH_PROFILE_READ_FAILED',
      message: 'The authenticated profile response could not be completed.',
      route: '/api/auth/me',
      requestId,
      details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
    });
    return secureJsonResponse(
      { authenticated: false, user: null, error: 'Authentication service is temporarily unavailable. Please try again.' },
      { status: 503 },
      requestId
    );
  }
}
