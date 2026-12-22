import { getCurrentProfile, createServerSupabaseClient } from '@/lib/supabase/server';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
import { isAuthSessionMissingError } from '@/lib/admin/auth';
import { assertCurrentAdminIpAllowed } from '@/lib/security/adminIpAccess';
import { getAdminMembership } from '@/lib/admin/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  let authenticatedUserId: string | null = null;
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-check-access',
    maxRequests: 60,
    windowSeconds: 60,
  });

  if (errorResponse) return errorResponse;

  try {
    // Resolve the session first. A genuinely absent session is distinct from
    // an authenticated user's profile or Admin membership service outage.
    const sessionClient = await createServerSupabaseClient();
    const { data: authData, error: authError } = await sessionClient.auth.getUser();

    if (authError && isAuthSessionMissingError(authError) && !authData?.user) {
      return secureJsonResponse({ isAdmin: false, authenticated: false }, { status: 200 }, requestId);
    }

    if (authError) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_ACCESS_SESSION_LOOKUP_FAILED',
        message: 'The Admin access probe could not verify the current session.',
        route: '/api/admin/check-access',
        requestId,
        details: { authCode: (authError as any).code || 'AUTH_SESSION_LOOKUP_FAILED' },
      });
      return secureJsonResponse(
        { isAdmin: false, authenticated: false, error: 'Authentication status is temporarily unavailable.' },
        { status: 503 },
        requestId,
      );
    }

    const user = authData?.user;
    if (!user) {
      return secureJsonResponse({ isAdmin: false, authenticated: false }, { status: 200 }, requestId);
    }

    authenticatedUserId = user.id;
    const appMeta = user.app_metadata || {};
    if (appMeta.consent_persistence_failed === true || appMeta.registration_failed === true) {
      return secureJsonResponse({ isAdmin: false, authenticated: true }, { status: 200 }, requestId);
    }

    // getCurrentProfile returns a temporary Free profile only for a genuinely
    // absent row. A null result for an authenticated, non-blocked user means
    // profile resolution failed and must not masquerade as a guest.
    const profile = await getCurrentProfile();
    if (!profile) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'ADMIN_ACCESS_PROFILE_LOOKUP_FAILED',
        message: 'The Admin access probe could not resolve the authenticated profile.',
        route: '/api/admin/check-access',
        requestId,
        userId: user.id,
      });
      return secureJsonResponse(
        { isAdmin: false, authenticated: true, error: 'Account permissions are temporarily unavailable.' },
        { status: 503 },
        requestId,
      );
    }

    const membership = await getAdminMembership(profile.id);
    if (!membership) {
      return secureJsonResponse({ isAdmin: false, authenticated: true }, { status: 200 }, requestId);
    }

    await assertCurrentAdminIpAllowed();

    return secureJsonResponse({
      isAdmin: true,
      authenticated: true,
      role: membership.role,
      isOwner: membership.role === 'owner',
      permissions: membership.permissions,
    }, { status: 200 }, requestId);
  } catch (error: any) {
    const status = [401, 403, 503].includes(error?.statusCode) ? error.statusCode : 500;
    if (status === 500) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_ACCESS_PROBE_UNEXPECTED_FAILURE',
        message: 'The Admin access probe failed unexpectedly.',
        route: '/api/admin/check-access',
        requestId,
        details: { errorType: error instanceof Error ? error.name : 'UNKNOWN' },
      });
    }
    return secureJsonResponse(
      {
        isAdmin: false,
        authenticated: Boolean(authenticatedUserId),
        error: status === 500 ? 'Unable to verify administrator permissions.' : (error.message || 'Access denied.'),
      },
      { status },
      requestId,
    );
  }
}
