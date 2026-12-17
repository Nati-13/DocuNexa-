import { NextRequest, NextResponse } from 'next/server';
import { requireAdminPermission } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { guardApiRequest } from '@/lib/security/apiGuard';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export const dynamic = 'force-dynamic';

async function adminUserDetailUnavailable(input: {
  requestId: string;
  targetUserId: string;
  code: string;
  message: string;
  databaseCode?: string;
  severity?: 'warning' | 'error' | 'critical';
}): Promise<NextResponse> {
  await recordSystemError({
    source: 'database',
    severity: input.severity || 'error',
    code: input.code,
    message: input.message,
    route: '/api/admin/users/[id]',
    requestId: input.requestId,
    userId: input.targetUserId,
    details: input.databaseCode ? { databaseCode: input.databaseCode } : undefined,
  });
  return NextResponse.json(
    { error: 'Complete user details are temporarily unavailable. Please retry.' },
    { status: 503 },
  );
}

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-user-detail',
    maxRequests: 60,
    windowSeconds: 60,
  });

  if (errorResponse) {
    return errorResponse;
  }

  try {
    await requireAdminPermission('users.view');
    const { id: targetUserId } = await params;

    if (!targetUserId) {
      return NextResponse.json({ error: 'User ID is required' }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();

    // 1. Fetch user profile
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('*')
      .eq('id', targetUserId)
      .maybeSingle();

    if (profileError) {
      return adminUserDetailUnavailable({
        requestId,
        targetUserId,
        code: 'ADMIN_USER_PROFILE_LOOKUP_FAILED',
        message: 'The Admin user profile lookup failed.',
        databaseCode: profileError.code || 'PROFILE_LOOKUP_FAILED',
      });
    }
    if (!profile) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    // 2. Fetch Supabase Auth metadata safely (never reading passwords/hashes).
    // A returned Auth error is not the same as an account with empty metadata.
    let authUser: any = null;
    try {
      const { data, error: authLookupError } = await admin.auth.admin.getUserById(targetUserId);
      if (authLookupError) {
        return adminUserDetailUnavailable({
          requestId,
          targetUserId,
          code: 'ADMIN_USER_AUTH_METADATA_LOOKUP_FAILED',
          message: 'The Admin user Auth metadata lookup failed.',
          databaseCode: (authLookupError as any).code || 'AUTH_USER_LOOKUP_FAILED',
        });
      }
      authUser = data?.user || null;
    } catch {
      return adminUserDetailUnavailable({
        requestId,
        targetUserId,
        code: 'ADMIN_USER_AUTH_METADATA_LOOKUP_FAILED',
        message: 'The Admin user Auth metadata lookup threw an exception.',
        severity: 'critical',
      });
    }

    if (!authUser) {
      return adminUserDetailUnavailable({
        requestId,
        targetUserId,
        code: 'ADMIN_USER_AUTH_RECORD_MISSING',
        message: 'A profile exists but its corresponding Auth user record could not be found.',
        severity: 'critical',
      });
    }

    const authMeta = {
      emailConfirmedAt: authUser.email_confirmed_at,
      lastSignInAt: authUser.last_sign_in_at,
      bannedUntil: (authUser as any).banned_until || null,
      role: authUser.role,
    };

    // 3. Fetch payment history and fail rather than present incomplete financial data.
    const { data: payments, error: paymentsError } = await admin
      .from('payment_orders')
      .select('id, order_id, status, payment_amount_usdt, received_amount, final_amount_usdt, currency, network, created_at, confirmed_at, expires_at, tx_id, coupon_code')
      .eq('user_id', targetUserId)
      .order('created_at', { ascending: false });

    if (paymentsError) {
      return adminUserDetailUnavailable({
        requestId,
        targetUserId,
        code: 'ADMIN_USER_PAYMENT_HISTORY_FAILED',
        message: 'The Admin user payment history lookup failed.',
        databaseCode: paymentsError.code || 'PAYMENT_HISTORY_FAILED',
      });
    }

    // 4. Fetch coupon redemptions and fail on database errors.
    const { data: redemptions, error: redemptionsError } = await admin
      .from('coupon_redemptions')
      .select('id, coupon_id, discount_amount_usdt, redeemed_at')
      .eq('user_id', targetUserId)
      .order('redeemed_at', { ascending: false });

    if (redemptionsError) {
      return adminUserDetailUnavailable({
        requestId,
        targetUserId,
        code: 'ADMIN_USER_REDEMPTIONS_LOOKUP_FAILED',
        message: 'The Admin user coupon-redemption lookup failed.',
        databaseCode: redemptionsError.code || 'REDEMPTIONS_LOOKUP_FAILED',
      });
    }

    // 5. Fetch audit events concerning this user.
    const { data: auditEvents, error: auditEventsError } = await admin
      .from('admin_audit_logs')
      .select('id, action, reason, created_at, metadata')
      .eq('target_user_id', targetUserId)
      .order('created_at', { ascending: false })
      .limit(20);

    if (auditEventsError) {
      return adminUserDetailUnavailable({
        requestId,
        targetUserId,
        code: 'ADMIN_USER_AUDIT_HISTORY_FAILED',
        message: 'The Admin user audit-history lookup failed.',
        databaseCode: auditEventsError.code || 'AUDIT_HISTORY_FAILED',
      });
    }

    return NextResponse.json({
      success: true,
      user: {
        id: profile.id,
        email: profile.email,
        plan: profile.plan,
        isSuspended: Boolean(profile.is_suspended),
        status: profile.is_suspended ? 'suspended' : 'active',
        entitlementExpiry: profile.plan === 'ad_free' ? 'Lifetime Access' : 'N/A',
        createdAt: profile.created_at,
        updatedAt: profile.updated_at,
        auth: authMeta,
      },
      payments: payments || [],
      couponRedemptions: redemptions || [],
      auditEvents: auditEvents || [],
    });
  } catch (err: any) {
    const status = err?.statusCode === 401 || err?.statusCode === 403 ? err.statusCode : 500;
    if (status === 500) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_USER_DETAIL_UNEXPECTED_FAILURE',
        message: 'The Admin user-detail endpoint failed unexpectedly.',
        route: '/api/admin/users/[id]',
        requestId,
        details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
      });
    }
    return NextResponse.json(
      { error: status === 500 ? 'Unable to retrieve user details.' : (err.message || 'Access denied.') },
      { status }
    );
  }
}
