import { getCurrentProfile, createAdminSupabaseClient, createServerSupabaseClient } from '@/lib/supabase/server';
import { Profile } from '@/lib/supabase/types';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
import { assertCurrentAdminIpAllowed } from '@/lib/security/adminIpAccess';
import {
  hasAdminPermission,
  normalizeAdminPermissions,
  type AdminPermission,
} from '@/lib/admin/permissionCatalog';

export function isAuthSessionMissingError(error: unknown): boolean {
  return Boolean(error && typeof error === 'object' &&
    (error as { name?: string }).name === 'AuthSessionMissingError');
}

async function adminAuthorizationUnavailable(input: {
  userId?: string;
  code: string;
  message: string;
  databaseCode?: string;
}): Promise<never> {
  await recordSystemError({
    source: 'database',
    severity: 'critical',
    code: input.code,
    message: input.message,
    route: '/admin',
    userId: input.userId,
    details: input.databaseCode ? { databaseCode: input.databaseCode } : undefined,
  });
  const error = new Error('Administrator authorization cannot be verified right now.');
  (error as Error & { statusCode?: number }).statusCode = 503;
  throw error;
}

export interface AdminAuthResult {
  isAdmin: boolean;
  profile: Profile | null;
  error?: string;
  statusCode?: number;
}

/**
 * Checks whether the specified user ID exists in the admin_users table.
 * Strictly uses server-side service role client.
 */
export interface AdminMembership {
  userId: string;
  role: 'owner' | 'sub_admin';
  permissions: AdminPermission[];
  isActive: boolean;
}

export async function getAdminMembership(userId: string): Promise<AdminMembership | null> {
  if (!userId) return null;
  try {
    const admin = createAdminSupabaseClient();
    const { data: membership, error: membershipError } = await admin
      .from('admin_users')
      .select('user_id, role, permissions, is_active')
      .eq('user_id', userId)
      .maybeSingle();

    if (membershipError) {
      return adminAuthorizationUnavailable({
        userId,
        code: 'ADMIN_MEMBERSHIP_LOOKUP_FAILED',
        message: 'The Admin membership database lookup failed.',
        databaseCode: membershipError.code || 'ADMIN_MEMBERSHIP_LOOKUP_FAILED',
      });
    }
    if (!membership || membership.is_active !== true) return null;
    if (membership.role !== 'owner' && membership.role !== 'sub_admin') {
      return adminAuthorizationUnavailable({
        userId,
        code: 'ADMIN_MEMBERSHIP_ROLE_INVALID',
        message: 'An Admin membership has an unsupported role.',
        databaseCode: 'ADMIN_MEMBERSHIP_ROLE_INVALID',
      });
    }

    const { data: userData, error: authError } = await admin.auth.admin.getUserById(userId);
    if (authError) {
      return adminAuthorizationUnavailable({
        userId,
        code: 'ADMIN_AUTH_METADATA_LOOKUP_FAILED',
        message: 'The Admin Auth metadata lookup failed.',
        databaseCode: (authError as any).code || 'ADMIN_AUTH_LOOKUP_FAILED',
      });
    }
    if (!userData?.user?.email_confirmed_at) return null;

    return {
      userId,
      role: membership.role,
      permissions: membership.role === 'owner' ? [] : normalizeAdminPermissions(membership.permissions),
      isActive: true,
    };
  } catch (cause) {
    if ((cause as { statusCode?: number })?.statusCode === 503) throw cause;
    return adminAuthorizationUnavailable({
      userId,
      code: 'ADMIN_AUTHORIZATION_CHECK_EXCEPTION',
      message: 'The Admin authorization check threw an unexpected exception.',
      databaseCode: cause instanceof Error ? cause.name : 'UNKNOWN',
    });
  }
}

export async function isUserAdmin(userId: string): Promise<boolean> {
  return Boolean(await getAdminMembership(userId));
}

/**
 * Server-side authorization guard for all /api/admin/* endpoints and server actions.
 *
 * Verifies:
 * 1. User is authenticated via valid Supabase session cookies
 * 2. User exists in admin_users table
 *
 * Throws or returns typed AdminAuthResult with appropriate status code (401 or 403).
 */
export interface AdminContext {
  profile: Profile;
  adminUserId: string;
  role: 'owner' | 'sub_admin';
  permissions: AdminPermission[];
}

export async function requireAdmin(): Promise<AdminContext> {
  let user: any = null;
  try {
    const sessionClient = await createServerSupabaseClient();
    const { data, error } = await sessionClient.auth.getUser();
    if (error && isAuthSessionMissingError(error) && !data?.user) {
      user = null;
    } else if (error) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_SESSION_VERIFICATION_FAILED',
        message: 'The Admin guard could not verify the current session.',
        route: '/api/admin',
        details: { authCode: (error as any).code || 'AUTH_SESSION_LOOKUP_FAILED' },
      });
      const unavailable = new Error('Authentication service is temporarily unavailable.');
      (unavailable as Error & { statusCode?: number }).statusCode = 503;
      throw unavailable;
    } else {
      user = data?.user || null;
    }
  } catch (cause) {
    if ((cause as { statusCode?: number })?.statusCode === 503) throw cause;
    await recordSystemError({
      source: 'api',
      severity: 'error',
      code: 'ADMIN_SESSION_VERIFICATION_EXCEPTION',
      message: 'The Admin session verification threw an unexpected exception.',
      route: '/api/admin',
      details: { errorType: cause instanceof Error ? cause.name : 'UNKNOWN' },
    });
    const unavailable = new Error('Authentication service is temporarily unavailable.');
    (unavailable as Error & { statusCode?: number }).statusCode = 503;
    throw unavailable;
  }

  if (!user) {
    const err = new Error('Authentication required.');
    (err as any).statusCode = 401;
    throw err;
  }

  const appMeta = user.app_metadata || {};
  if (appMeta.consent_persistence_failed === true || appMeta.registration_failed === true) {
    const err = new Error('This account is not eligible for administrator access.');
    (err as any).statusCode = 403;
    throw err;
  }

  // The session is already verified. A null profile now means profile
  // resolution failed, because a genuinely absent row receives the Free
  // fallback in getCurrentProfile().
  const profile = await getCurrentProfile();
  if (!profile) {
    await recordSystemError({
      source: 'database',
      severity: 'error',
      code: 'ADMIN_PROFILE_RESOLUTION_FAILED',
      message: 'The Admin guard could not resolve an authenticated user profile.',
      route: '/api/admin',
      userId: user.id,
    });
    const unavailable = new Error('Account authorization data is temporarily unavailable.');
    (unavailable as Error & { statusCode?: number }).statusCode = 503;
    throw unavailable;
  }

  const membership = await getAdminMembership(profile.id);
  if (!membership) {
    const err = new Error('Access denied. Active administrator privileges are required.');
    (err as any).statusCode = 403;
    throw err;
  }

  await assertCurrentAdminIpAllowed();

  return {
    profile,
    adminUserId: profile.id,
    role: membership.role,
    permissions: membership.permissions,
  };
}

export async function requireAdminPermission(permission: AdminPermission) {
  const context = await requireAdmin();
  if (!hasAdminPermission(context.role, context.permissions, permission)) {
    const err = new Error('Access denied. Your Owner has not granted this administrator permission.');
    (err as any).statusCode = 403;
    throw err;
  }
  return context;
}

export async function requireOwner() {
  const context = await requireAdmin();
  if (context.role !== 'owner') {
    const err = new Error('Access denied. Only the Owner can manage administrator accounts.');
    (err as any).statusCode = 403;
    throw err;
  }
  return context;
}
