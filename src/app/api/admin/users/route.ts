import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { UserPlan } from '@/lib/supabase/types';
import { parseExactUsdt } from '@/lib/payments/bybit';
import { guardApiRequest } from '@/lib/security/apiGuard';
import { buildLiteralSearchPattern } from '@/lib/security/search';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { errorResponse } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-users',
    maxRequests: 60,
    windowSeconds: 60,
  });

  if (errorResponse) {
    return errorResponse;
  }

  try {
    await requireAdmin();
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
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const userList = users || [];
    const userIds = userList.map((u) => u.id);

    // Fetch related payment orders for these users to calculate spend & orders count
    const { data: userOrders } = await admin
      .from('payment_orders')
      .select('user_id, status, payment_amount_usdt, received_amount, final_amount_usdt')
      .in('user_id', userIds);

    // Fetch related coupon redemptions count
    const { data: userRedemptions } = await admin
      .from('coupon_redemptions')
      .select('user_id')
      .in('user_id', userIds);

    // Fetch last login from auth or analytics
    const lastLoginMap: Record<string, string | null> = {};
    if (userIds.length > 0) {
      // Check auth users in parallel
      await Promise.allSettled(
        userIds.map(async (uid) => {
          try {
            const { data: authUser } = await admin.auth.admin.getUserById(uid);
            if (authUser?.user?.last_sign_in_at) {
              lastLoginMap[uid] = authUser.user.last_sign_in_at;
            }
          } catch {
            // Non-critical if auth lookup fails
          }
        })
      );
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
        lastLogin: lastLoginMap[u.id] || u.updated_at || null,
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
    const status = err.statusCode || 500;
    return NextResponse.json(
      { error: err.message || 'Error fetching users list' },
      { status }
    );
  }
}
