import { NextRequest, NextResponse } from 'next/server';
import { requireAdminPermission } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { UserPlan } from '@/lib/supabase/types';
import { parseExactUsdt } from '@/lib/payments/bybit';
import { guardApiRequest } from '@/lib/security/apiGuard';
import { buildLiteralSearchPattern } from '@/lib/security/search';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export const dynamic = 'force-dynamic';

async function adminUsersUnavailable(input: {
  requestId: string;
  code: string;
  message: string;
  databaseCode?: string;
}): Promise<NextResponse> {
  await recordSystemError({
    source: 'database',
    severity: 'error',
    code: input.code,
    message: input.message,
    route: '/api/admin/users',
    requestId: input.requestId,
    details: input.databaseCode ? { databaseCode: input.databaseCode } : undefined,
  });
  return NextResponse.json(
    { error: 'User management data is temporarily unavailable. Please retry.' },
    { status: 503 },
  );
}

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-users',
    maxRequests: 60,
    windowSeconds: 60,
  });

  if (errorResponse) {
    return errorResponse;
  }

  try {
    await requireAdminPermission('users.view');
    const admin = createAdminSupabaseClient();

    const searchParams = req.nextUrl.searchParams;
    const search = (searchParams.get('search') || '').trim();
    const plan = searchParams.get('plan');
    const status = searchParams.get('status');
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '20', 10)));
    const offset = (page - 1) * limit;

    let query = admin
      .from('profiles')
      .select('id, email, plan, is_suspended, created_at, updated_at', { count: 'exact' });

    const searchPattern = buildLiteralSearchPattern(search);
    if (searchPattern) query = query.ilike('email', searchPattern);

    if (plan && plan !== 'all') {
      query = query.eq('plan', plan as UserPlan);
    }

    if (status === 'suspended') {
      query = query.eq('is_suspended', true);
    } else if (status === 'active') {
      query = query.or('is_suspended.is.null,is_suspended.eq.false');
    }

    query = query.order('created_at', { ascending: false }).range(offset, offset + limit - 1);

    const { data: users, count: totalCount, error } = await query;
    if (error) {
      return adminUsersUnavailable({
        requestId,
        code: 'ADMIN_USERS_PROFILE_LIST_FAILED',
        message: 'The Admin user profile list query failed.',
        databaseCode: error.code || 'PROFILE_LIST_FAILED',
      });
    }

    const userList = users || [];
    const userIds = userList.map((u) => u.id);

    // Fetch related payment orders for these users. An error must not produce
    // apparently authoritative zero-spend/zero-order totals. Avoid an empty
    // PostgREST IN filter when the requested page contains no profiles.
    const { data: userOrders, error: userOrdersError } = userIds.length > 0
      ? await admin
          .from('payment_orders')
          .select('user_id, status, payment_amount_usdt, received_amount, final_amount_usdt')
          .in('user_id', userIds)
      : { data: [], error: null };

    if (userOrdersError) {
      return adminUsersUnavailable({
        requestId,
        code: 'ADMIN_USERS_PAYMENT_SUMMARY_FAILED',
        message: 'The Admin user-list payment summary query failed.',
        databaseCode: userOrdersError.code || 'PAYMENT_SUMMARY_FAILED',
      });
    }

    // Fetch related coupon redemptions count.
    const { data: userRedemptions, error: userRedemptionsError } = userIds.length > 0
      ? await admin
          .from('coupon_redemptions')
          .select('user_id')
          .in('user_id', userIds)
      : { data: [], error: null };

    if (userRedemptionsError) {
      return adminUsersUnavailable({
        requestId,
        code: 'ADMIN_USERS_REDEMPTIONS_SUMMARY_FAILED',
        message: 'The Admin user-list coupon summary query failed.',
        databaseCode: userRedemptionsError.code || 'REDEMPTIONS_SUMMARY_FAILED',
      });
    }

    // Auth metadata is optional for the directory, but a failed lookup must be
    // visible and must never be substituted with profiles.updated_at.
    const lastLoginMap: Record<string, string | null> = {};
    const authLookupFailureUserIds = new Set<string>();
    if (userIds.length > 0) {
      const authLookupResults = await Promise.allSettled(
        userIds.map(async (uid) => {
          const { data: authUser, error: authError } = await admin.auth.admin.getUserById(uid);
          if (authError || !authUser?.user) {
            throw new Error('AUTH_METADATA_UNAVAILABLE');
          }
          return { uid, lastSignInAt: authUser.user.last_sign_in_at || null };
        }),
      );

      authLookupResults.forEach((lookup, index) => {
        if (lookup.status === 'fulfilled') {
          lastLoginMap[lookup.value.uid] = lookup.value.lastSignInAt;
        } else {
          authLookupFailureUserIds.add(userIds[index]);
        }
      });

      if (authLookupFailureUserIds.size > 0) {
        await recordSystemError({
          source: 'api',
          severity: 'warning',
          code: 'ADMIN_USERS_AUTH_METADATA_PARTIAL',
          message: 'Some user Auth metadata could not be loaded for the Admin directory.',
          route: '/api/admin/users',
          requestId,
          details: { failedLookupCount: authLookupFailureUserIds.size },
        });
      }
    }

    const spendMap: Record<string, bigint> = {};
    const ordersCountMap: Record<string, number> = {};
    const redemptionsCountMap: Record<string, number> = {};

    for (const ord of userOrders || []) {
      ordersCountMap[ord.user_id] = (ordersCountMap[ord.user_id] || 0) + 1;
      if (ord.status === 'confirmed') {
        const amt = ord.received_amount || ord.final_amount_usdt || ord.payment_amount_usdt;
        const parsed = parseExactUsdt(amt);
        if (parsed.valid) {
          spendMap[ord.user_id] = (spendMap[ord.user_id] || 0n) + parsed.microUnits;
        }
      }
    }

    for (const r of userRedemptions || []) {
      redemptionsCountMap[r.user_id] = (redemptionsCountMap[r.user_id] || 0) + 1;
    }

    const enrichedUsers = userList.map((u) => {
      const spendMicro = spendMap[u.id] || 0n;
      const spendFormatted = (Number(spendMicro) / 1000000).toFixed(2);
      const isSuspended = Boolean(u.is_suspended);
      return {
        id: u.id,
        email: u.email,
        plan: u.plan,
        isSuspended,
        status: isSuspended ? 'suspended' : 'active',
        entitlementExpiry: u.plan === 'ad_free' ? 'Lifetime Access' : 'N/A',
        createdAt: u.created_at,
        lastLogin: lastLoginMap[u.id] ?? null,
        lastLoginStatus: authLookupFailureUserIds.has(u.id) ? 'unavailable' : 'available',
        paymentsCount: ordersCountMap[u.id] || 0,
        totalSpendUsdt: spendFormatted,
        couponRedemptionsCount: redemptionsCountMap[u.id] || 0,
      };
    });

    return NextResponse.json({
      success: true,
      users: enrichedUsers,
      pagination: {
        page,
        limit,
        total: totalCount || 0,
        totalPages: Math.ceil((totalCount || 0) / limit),
      },
    });
  } catch (err: any) {
    const status = err?.statusCode === 401 || err?.statusCode === 403 ? err.statusCode : 500;
    if (status === 500) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_USERS_LIST_UNEXPECTED_FAILURE',
        message: 'The Admin users-list endpoint failed unexpectedly.',
        route: '/api/admin/users',
        requestId,
        details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
      });
    }
    return NextResponse.json(
      { error: status === 500 ? 'Unable to retrieve user list.' : (err.message || 'Access denied.') },
      { status }
    );
  }
}
