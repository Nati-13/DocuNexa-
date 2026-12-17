import { NextResponse } from 'next/server';
import { requireAdminPermission } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { getBybitConfig, parseExactUsdt } from '@/lib/payments/bybit';
import { guardApiRequest } from '@/lib/security/apiGuard';
import { getAnalyticsSummary } from '@/lib/analytics/tracker';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export const dynamic = 'force-dynamic';

async function adminOverviewUnavailable(
  requestId: string,
  code: string,
  message: string,
  databaseCode?: string,
): Promise<NextResponse> {
  await recordSystemError({
    source: 'database',
    severity: 'error',
    code,
    message,
    route: '/api/admin/overview',
    requestId,
    details: databaseCode ? { databaseCode } : undefined,
  });
  return NextResponse.json(
    { error: 'Admin overview metrics are temporarily unavailable. Please retry.' },
    { status: 503 },
  );
}

export async function GET(req: Request) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-overview',
    maxRequests: 60,
    windowSeconds: 60,
  });

  if (errorResponse) {
    return errorResponse;
  }

  try {
    await requireAdminPermission('dashboard.view');
    const admin = createAdminSupabaseClient();

    // 1. Users metrics & registration trends
    const { count: totalUsers, error: totalUsersError } = await admin
      .from('profiles')
      .select('*', { count: 'exact', head: true });
    if (totalUsersError) {
      return adminOverviewUnavailable(requestId, 'ADMIN_OVERVIEW_TOTAL_USERS_FAILED',
        'The total user count query failed.', totalUsersError.code || 'TOTAL_USERS_QUERY_FAILED');
    }

    const { count: freeUsers, error: freeUsersError } = await admin
      .from('profiles')
      .select('*', { count: 'exact', head: true })
      .eq('plan', 'free');
    if (freeUsersError) {
      return adminOverviewUnavailable(requestId, 'ADMIN_OVERVIEW_FREE_USERS_FAILED',
        'The Free-plan user count query failed.', freeUsersError.code || 'FREE_USERS_QUERY_FAILED');
    }

    const { count: adFreeUsers, error: adFreeUsersError } = await admin
      .from('profiles')
      .select('*', { count: 'exact', head: true })
      .eq('plan', 'ad_free');
    if (adFreeUsersError) {
      return adminOverviewUnavailable(requestId, 'ADMIN_OVERVIEW_AD_FREE_USERS_FAILED',
        'The Lifetime plan user count query failed.', adFreeUsersError.code || 'AD_FREE_USERS_QUERY_FAILED');
    }

    const { count: suspendedUsers, error: suspendedUsersError } = await admin
      .from('profiles')
      .select('*', { count: 'exact', head: true })
      .eq('is_suspended', true);
    if (suspendedUsersError) {
      return adminOverviewUnavailable(requestId, 'ADMIN_OVERVIEW_SUSPENDED_USERS_FAILED',
        'The suspended user count query failed.', suspendedUsersError.code || 'SUSPENDED_USERS_QUERY_FAILED');
    }

    const now = new Date();
    const startOfTodayIso = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
    const startOfWeekIso = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const startOfMonthIso = new Date(now.getFullYear(), now.getMonth(), 1).toISOString();
    const thirtyDaysAgoIso = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString();

    const { count: signupsToday, error: signupsTodayError } = await admin
      .from('profiles')
      .select('*', { count: 'exact', head: true })
      .gte('created_at', startOfTodayIso);
    if (signupsTodayError) {
      return adminOverviewUnavailable(requestId, 'ADMIN_OVERVIEW_SIGNUPS_TODAY_FAILED',
        'The signup-today metric query failed.', signupsTodayError.code || 'SIGNUPS_TODAY_QUERY_FAILED');
    }

    const { count: signupsThisWeek, error: signupsThisWeekError } = await admin
      .from('profiles')
      .select('*', { count: 'exact', head: true })
      .gte('created_at', startOfWeekIso);
    if (signupsThisWeekError) {
      return adminOverviewUnavailable(requestId, 'ADMIN_OVERVIEW_SIGNUPS_WEEK_FAILED',
        'The signup-this-week metric query failed.', signupsThisWeekError.code || 'SIGNUPS_WEEK_QUERY_FAILED');
    }

    // Fetch user creation dates for the last 30 days to build registration trends
    const { data: recentProfiles, error: recentProfilesError } = await admin
      .from('profiles')
      .select('created_at')
      .gte('created_at', thirtyDaysAgoIso)
      .order('created_at', { ascending: true });
    if (recentProfilesError) {
      return adminOverviewUnavailable(requestId, 'ADMIN_OVERVIEW_REGISTRATION_TRENDS_FAILED',
        'The registration-trend query failed.', recentProfilesError.code || 'REGISTRATION_TRENDS_QUERY_FAILED');
    }

    const registrationBuckets: Record<string, number> = {};
    // Seed the last 14 days with 0
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      registrationBuckets[d] = 0;
    }
    for (const p of recentProfiles || []) {
      const day = p.created_at ? p.created_at.slice(0, 10) : '';
      if (day && registrationBuckets[day] !== undefined) {
        registrationBuckets[day] = (registrationBuckets[day] || 0) + 1;
      }
    }
    const registrationTrends = Object.entries(registrationBuckets).map(([date, count]) => ({
      date,
      count,
    }));

    // 2. Payments & Verified Revenue Metrics
    const { data: allOrders, error: allOrdersError } = await admin
      .from('payment_orders')
      .select('*')
      .order('created_at', { ascending: false });
    if (allOrdersError) {
      return adminOverviewUnavailable(requestId, 'ADMIN_OVERVIEW_PAYMENT_ORDERS_FAILED',
        'The payment-order overview query failed.', allOrdersError.code || 'PAYMENT_ORDERS_QUERY_FAILED');
    }

    const orders = allOrders || [];
    let confirmedCount = 0;
    let pendingCount = 0;
    let expiredCount = 0;
    let lateCount = 0;
    let amountMismatchCount = 0;

    let totalRevenueMicro = 0n;
    let revenueTodayMicro = 0n;
    let revenueWeekMicro = 0n;
    let revenueMonthMicro = 0n;

    // Daily revenue buckets for the last 14 days
    const dailyRevenueBuckets: Record<string, { microUnits: bigint; count: number }> = {};
    for (let i = 13; i >= 0; i--) {
      const d = new Date(now.getTime() - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      dailyRevenueBuckets[d] = { microUnits: 0n, count: 0 };
    }

    for (const ord of orders) {
      if (ord.status === 'confirmed') {
        confirmedCount++;
        const revAmount = ord.received_amount || ord.final_amount_usdt || ord.payment_amount_usdt;
        const parsedRev = parseExactUsdt(revAmount);
        if (parsedRev.valid) {
          totalRevenueMicro += parsedRev.microUnits;
          const confDate = (ord.confirmed_at || ord.created_at || '').slice(0, 10);
          const confTime = new Date(ord.confirmed_at || ord.created_at).getTime();

          if (confTime >= new Date(startOfTodayIso).getTime()) {
            revenueTodayMicro += parsedRev.microUnits;
          }
          if (confTime >= new Date(startOfWeekIso).getTime()) {
            revenueWeekMicro += parsedRev.microUnits;
          }
          if (confTime >= new Date(startOfMonthIso).getTime()) {
            revenueMonthMicro += parsedRev.microUnits;
          }

          if (dailyRevenueBuckets[confDate]) {
            dailyRevenueBuckets[confDate].microUnits += parsedRev.microUnits;
            dailyRevenueBuckets[confDate].count += 1;
          }
        }
      } else if (ord.status === 'pending' || ord.status === 'detected') {
        pendingCount++;
      } else if (ord.status === 'expired') {
        expiredCount++;
      } else if (ord.status === 'late_payment') {
        lateCount++;
      } else if (ord.status === 'amount_mismatch') {
        amountMismatchCount++;
      }
    }

    const formatMicro = (m: bigint) => (Number(m) / 1000000).toFixed(2);

    const dailyRevenueTrends = Object.entries(dailyRevenueBuckets).map(([date, bucket]) => ({
      date,
      currency: 'USDT',
      amountUsdt: formatMicro(bucket.microUnits),
      count: bucket.count,
    }));

    // Manually reviewed payments count from audit logs
    const { count: manuallyReviewedCount, error: manuallyReviewedError } = await admin
      .from('admin_audit_logs')
      .select('*', { count: 'exact', head: true })
      .in('action', ['payment_manually_approved', 'payment_manually_rejected', 'payment_reviewed']);
    if (manuallyReviewedError) {
      return adminOverviewUnavailable(requestId, 'ADMIN_OVERVIEW_MANUAL_REVIEW_COUNT_FAILED',
        'The manually reviewed payment count query failed.', manuallyReviewedError.code || 'MANUAL_REVIEW_COUNT_FAILED');
    }

    // 3. Analytics metrics (real data from analytics tracker & DB)
    const analyticsSummary = await getAnalyticsSummary(30);

    // 4. Coupons metrics
    const { data: coupons, error: couponsError } = await admin.from('coupons').select('*');
    if (couponsError) {
      return adminOverviewUnavailable(requestId, 'ADMIN_OVERVIEW_COUPONS_FAILED',
        'The coupon overview query failed.', couponsError.code || 'COUPONS_QUERY_FAILED');
    }
    const couponList = coupons || [];
    const activeCouponsCount = couponList.filter((c) => c.active).length;

    const { data: redemptions, error: redemptionsError } = await admin
      .from('coupon_redemptions')
      .select('*')
      .order('redeemed_at', { ascending: false })
      .limit(10);
    if (redemptionsError) {
      return adminOverviewUnavailable(requestId, 'ADMIN_OVERVIEW_RECENT_REDEMPTIONS_FAILED',
        'The recent coupon-redemptions query failed.', redemptionsError.code || 'RECENT_REDEMPTIONS_FAILED');
    }

    const { count: totalRedemptionsCount, error: totalRedemptionsError } = await admin
      .from('coupon_redemptions')
      .select('*', { count: 'exact', head: true });
    if (totalRedemptionsError) {
      return adminOverviewUnavailable(requestId, 'ADMIN_OVERVIEW_REDEMPTION_COUNT_FAILED',
        'The total coupon-redemptions count query failed.', totalRedemptionsError.code || 'REDEMPTION_COUNT_FAILED');
    }

    let totalDiscountGrantedMicro = 0n;
    const { data: allRedemptions, error: allRedemptionsError } = await admin
      .from('coupon_redemptions')
      .select('discount_amount_usdt');
    if (allRedemptionsError) {
      return adminOverviewUnavailable(requestId, 'ADMIN_OVERVIEW_DISCOUNT_TOTAL_FAILED',
        'The total coupon discount calculation query failed.', allRedemptionsError.code || 'DISCOUNT_TOTAL_FAILED');
    }

    if (allRedemptions) {
      for (const r of allRedemptions) {
        const p = parseExactUsdt(r.discount_amount_usdt);
        if (p.valid) totalDiscountGrantedMicro += p.microUnits;
      }
    }

    const mostUsedCoupons = [...couponList]
      .sort((a, b) => (b.redemption_count || 0) - (a.redemption_count || 0))
      .slice(0, 5)
      .map((c) => ({
        id: c.id,
        code: c.code,
        discountType: c.discount_type,
        discountValue: c.discount_value,
        redemptionCount: c.redemption_count,
        active: c.active,
      }));

    // 5. Configuration health (strictly no secrets exposed)
    const bybitConfig = getBybitConfig();
    const configHealth = {
      bybitApiKeyConfigured: Boolean(bybitConfig.apiKey),
      bybitApiSecretConfigured: Boolean(bybitConfig.apiSecret),
      bybitPolygonWalletConfigured: Boolean(bybitConfig.depositAddress),
      network: 'Polygon PoS',
      currency: 'USDT',
    };

    return NextResponse.json({
      success: true,
      users: {
        total: totalUsers || 0,
        free: freeUsers || 0,
        adFree: adFreeUsers || 0,
        suspended: suspendedUsers || 0,
        expiredEntitlements: 0, // Ad-free plan is lifetime access; 0 expired entitlements
        signupsToday: signupsToday || 0,
        signupsThisWeek: signupsThisWeek || 0,
        registrationTrends,
        dau: analyticsSummary.dau,
        wau: analyticsSummary.wau,
        mau: analyticsSummary.mau,
        successfulLogins: analyticsSummary.successfulLogins,
      },
      analytics: {
        currentVisitors: analyticsSummary.activeVisitorsLast15m,
        totalPageViews: analyticsSummary.totalPageViews,
        uniqueVisitors: analyticsSummary.uniqueVisitors,
        countriesCount: analyticsSummary.countries.length,
        topCountries: analyticsSummary.countries.slice(0, 5),
        popularPages: analyticsSummary.popularPages.slice(0, 5),
        trafficTrends: analyticsSummary.dailyTrends.slice(-14),
      },
      payments: {
        totalConfirmed: confirmedCount,
        pending: pendingCount,
        expired: expiredCount,
        latePayments: lateCount,
        amountMismatches: amountMismatchCount,
        manuallyReviewed: manuallyReviewedCount || 0,
      },
      revenue: {
        currency: 'USDT',
        totalRevenueUsdt: formatMicro(totalRevenueMicro),
        revenueTodayUsdt: formatMicro(revenueTodayMicro),
        revenueThisWeekUsdt: formatMicro(revenueWeekMicro),
        revenueThisMonthUsdt: formatMicro(revenueMonthMicro),
        confirmedPurchasesCount: confirmedCount,
        dailyRevenueTrends,
      },
      coupons: {
        activeCount: activeCouponsCount,
        totalRedemptions: totalRedemptionsCount || 0,
        totalDiscountGrantedUsdt: formatMicro(totalDiscountGrantedMicro),
        mostUsed: mostUsedCoupons,
        recentRedemptions: redemptions || [],
      },
      configHealth,
    });
  } catch (err: any) {
    const status = err?.statusCode === 401 || err?.statusCode === 403 ? err.statusCode : 500;
    if (status === 500) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_OVERVIEW_LOAD_FAILED',
        message: 'The Admin overview endpoint failed unexpectedly.',
        route: '/api/admin/overview',
        requestId,
        details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
      });
    }
    return NextResponse.json(
      { error: status === 500 ? 'Unable to load Admin overview.' : (err.message || 'Access denied.') },
      { status },
    );
  }
}
