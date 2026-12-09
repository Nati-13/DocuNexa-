import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/auth';
import { logAdminAction } from '@/lib/admin/audit';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import {
  normalizeCouponCode,
  isValidCouponCodeFormat,
  calculateCouponDiscount,
  validateApplicablePlanIds,
} from '@/lib/coupons';
import { CouponDiscountType } from '@/lib/supabase/types';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { buildLiteralSearchPattern } from '@/lib/security/search';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-coupons-get',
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
    const active = searchParams.get('active');

    let query = admin
      .from('coupons')
      .select('*')
      .order('created_at', { ascending: false });

    if (active === 'true') {
      query = query.eq('active', true);
    } else if (active === 'false') {
      query = query.eq('active', false);
    }

    const searchPattern = buildLiteralSearchPattern(search);
    if (searchPattern) query = query.ilike('code', searchPattern);

    const { data: coupons, error } = await query;
    if (error) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'ADMIN_COUPON_LIST_QUERY_FAILED',
        message: 'The Admin coupon list query failed.',
        route: '/api/admin/coupons',
        requestId,
        details: { databaseCode: error.code || 'COUPON_LIST_QUERY_FAILED' },
      });
      return secureJsonResponse({ error: 'Unable to load coupons. Please retry.' }, { status: 503 }, requestId);
    }

    // Query distinct redemptions per coupon to accurately compute unique_users_count.
    const { data: redemptions, error: redemptionsError } = await admin
      .from('coupon_redemptions')
      .select('coupon_id, user_id');

    if (redemptionsError) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'ADMIN_COUPON_REDEMPTION_COUNTS_FAILED',
        message: 'The Admin coupon unique-user summary query failed.',
        route: '/api/admin/coupons',
        requestId,
        details: { databaseCode: redemptionsError.code || 'COUPON_REDEMPTIONS_QUERY_FAILED' },
      });
      return secureJsonResponse({ error: 'Coupon redemption statistics are temporarily unavailable.' }, { status: 503 }, requestId);
    }

    const uniqueUsersMap = new Map<string, Set<string>>();
    for (const r of redemptions || []) {
      const cid = (r as any).coupon_id;
      const uid = (r as any).user_id;
      if (!uniqueUsersMap.has(cid)) {
        uniqueUsersMap.set(cid, new Set<string>());
      }
      uniqueUsersMap.get(cid)!.add(uid);
    }

    const enrichedCoupons = (coupons || []).map((c: any) => ({
      ...c,
      unique_users_count: uniqueUsersMap.has(c.id) ? uniqueUsersMap.get(c.id)!.size : 0,
    }));

    return NextResponse.json({
      success: true,
      coupons: enrichedCoupons,
    });
  } catch (err: any) {
    const s = err?.statusCode === 401 || err?.statusCode === 403 ? err.statusCode : 500;
    if (s === 500) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_COUPON_LIST_UNEXPECTED_FAILURE',
        message: 'The Admin coupon list endpoint failed unexpectedly.',
        route: '/api/admin/coupons',
        requestId,
        details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
      });
    }
    return secureJsonResponse(
      { error: s === 500 ? 'Unable to load coupons.' : (err.message || 'Access denied.') },
      { status: s },
      requestId,
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const { profile: adminProfile } = await requireAdmin();
    const body = await req.json().catch(() => ({}));

    const rawCode = body?.code;
    const discountType: CouponDiscountType = body?.discountType;
    const rawDiscountValue = body?.discountValue;
    const startsAt = body?.startsAt ? new Date(body.startsAt).toISOString() : null;
    const expiresAt = body?.expiresAt ? new Date(body.expiresAt).toISOString() : null;
    const maxRedemptions =
      body?.maxRedemptions !== undefined && body?.maxRedemptions !== null && body?.maxRedemptions !== ''
        ? parseInt(body.maxRedemptions, 10)
        : null;
    const maxRedemptionsPerUser =
      body?.maxRedemptionsPerUser !== undefined && body?.maxRedemptionsPerUser !== null
        ? Math.max(1, parseInt(body.maxRedemptionsPerUser, 10))
        : 1;
    const rawMaxUniqueUsers = body?.maxUniqueUsers ?? body?.max_unique_users;
    const maxUniqueUsers =
      rawMaxUniqueUsers !== undefined && rawMaxUniqueUsers !== null && rawMaxUniqueUsers !== ''
        ? parseInt(rawMaxUniqueUsers, 10)
        : null;
    const active = body?.active !== undefined ? Boolean(body.active) : true;
    const rawApplicablePlans = body?.applicablePlanIds ?? body?.applicable_plan_ids;

    // 1. Code normalization & format validation
    const code = normalizeCouponCode(rawCode);
    if (!code || !isValidCouponCodeFormat(code)) {
      return NextResponse.json(
        { error: 'Coupon code must be 2-30 characters with only letters, numbers, hyphens, and underscores.' },
        { status: 400 }
      );
    }

    // 2. Applicable plans validation
    const planValidation = validateApplicablePlanIds(rawApplicablePlans);
    if (!planValidation.valid || !planValidation.plans) {
      return NextResponse.json(
        { error: planValidation.error || 'At least one applicable plan must be selected.' },
        { status: 400 }
      );
    }

    // 3. Discount type validation
    if (!['percent', 'fixed_usdt'].includes(discountType)) {
      return NextResponse.json(
        { error: "Discount type must be 'percent' or 'fixed_usdt'." },
        { status: 400 }
      );
    }

    // 3. Discount calculation & range validation
    const calculation = calculateCouponDiscount(discountType, rawDiscountValue);
    if (!calculation.valid) {
      return NextResponse.json(
        { error: calculation.error || 'Invalid discount configuration.' },
        { status: 400 }
      );
    }

    // 4. Date validation
    if (startsAt && expiresAt && new Date(startsAt) >= new Date(expiresAt)) {
      return NextResponse.json(
        { error: 'Expiration date must be strictly after the start date.' },
        { status: 400 }
      );
    }

    // 5. Max redemptions validation
    if (maxRedemptions !== null && (isNaN(maxRedemptions) || maxRedemptions <= 0)) {
      return NextResponse.json(
        { error: 'Max redemptions must be a positive integer or left empty for unlimited.' },
        { status: 400 }
      );
    }

    // 5.B. Max unique users validation
    if (maxUniqueUsers !== null && (isNaN(maxUniqueUsers) || maxUniqueUsers <= 0)) {
      return NextResponse.json(
        { error: 'Maximum unique users must be a positive integer or left empty for unlimited.' },
        { status: 400 }
      );
    }

    const admin = createAdminSupabaseClient();

    // 6. Duplicate code protection
    const { data: existingCoupon } = await admin
      .from('coupons')
      .select('id')
      .eq('code', code)
      .single();

    if (existingCoupon) {
      return NextResponse.json(
        { error: `Coupon code '${code}' already exists. Coupon codes must be unique.` },
        { status: 409 }
      );
    }

    const nowIso = new Date().toISOString();

    // 7. Insert coupon
    const { data: newCoupon, error: insertError } = await admin
      .from('coupons')
      .insert({
        code,
        discount_type: discountType,
        discount_value: calculation.discountValue,
        active,
        starts_at: startsAt,
        expires_at: expiresAt,
        max_redemptions: maxRedemptions,
        max_redemptions_per_user: maxRedemptionsPerUser,
        max_unique_users: maxUniqueUsers,
        applicable_plan_ids: planValidation.plans,
        redemption_count: 0,
        created_by: adminProfile.id,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select('*')
      .single();

    if (insertError || !newCoupon) {
      return NextResponse.json(
        { error: insertError?.message || 'Failed to create coupon.' },
        { status: 500 }
      );
    }

    // 8. Write audit log
    await logAdminAction({
      adminUserId: adminProfile.id,
      action: 'coupon_created',
      targetCouponId: newCoupon.id,
      metadata: {
        code: newCoupon.code,
        discountType: newCoupon.discount_type,
        discountValue: newCoupon.discount_value,
        maxRedemptions: newCoupon.max_redemptions,
        maxUniqueUsers: newCoupon.max_unique_users,
        expiresAt: newCoupon.expires_at,
        applicablePlans: newCoupon.applicable_plan_ids,
        adminEmail: adminProfile.email,
      },
    });

    return NextResponse.json({
      success: true,
      coupon: newCoupon,
      message: `Coupon ${newCoupon.code} created successfully.`,
    });
  } catch (err: any) {
    const s = err.statusCode || 500;
    return NextResponse.json(
      { error: err.message || 'Error creating coupon' },
      { status: s }
    );
  }
}
