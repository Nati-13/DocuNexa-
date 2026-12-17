import { NextRequest, NextResponse } from 'next/server';
import { requireAdminPermission } from '@/lib/admin/auth';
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

function parseOptionalIsoDate(value: unknown): { valid: boolean; value: string | null } {
  if (value === undefined || value === null || value === '') {
    return { valid: true, value: null };
  }
  if (typeof value !== 'string' || !value.trim()) {
    return { valid: false, value: null };
  }
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) {
    return { valid: false, value: null };
  }
  return { valid: true, value: new Date(timestamp).toISOString() };
}

function parsePositiveIntegerOrNull(value: unknown): { valid: boolean; value: number | null } {
  if (value === undefined || value === null || value === '') return { valid: true, value: null };
  const raw = typeof value === 'number'
    ? String(value)
    : typeof value === 'string' ? value.trim() : '';
  if (!/^[1-9][0-9]*$/.test(raw)) return { valid: false, value: null };
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) return { valid: false, value: null };
  return { valid: true, value: parsed };
}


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
    await requireAdminPermission('coupons.view');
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
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 16 * 1024,
    rateLimitAction: 'admin-coupon-create',
    maxRequests: 20,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const { profile: adminProfile } = await requireAdminPermission('coupons.manage');
    const payload = await req.json().catch(() => null);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return secureJsonResponse({ error: 'Invalid coupon creation request.' }, { status: 400 }, requestId);
    }
    const body: any = payload;

    const rawCode = body?.code;
    const discountType: CouponDiscountType = body?.discountType;
    const rawDiscountValue = body?.discountValue;
    const startDateValue = parseOptionalIsoDate(body?.startsAt);
    const expiryDateValue = parseOptionalIsoDate(body?.expiresAt);
    if (!startDateValue.valid || !expiryDateValue.valid) {
      return secureJsonResponse(
        { error: 'Start and expiration dates must be valid date strings or empty.' },
        { status: 400 },
        requestId,
      );
    }
    const startsAt = startDateValue.value;
    const expiresAt = expiryDateValue.value;

    const maxRedemptionsResult = parsePositiveIntegerOrNull(body?.maxRedemptions);
    const maxUniqueUsersResult = parsePositiveIntegerOrNull(body?.maxUniqueUsers ?? body?.max_unique_users);
    const perUserResult = body?.maxRedemptionsPerUser === undefined || body?.maxRedemptionsPerUser === null
      ? { valid: true, value: 1 }
      : parsePositiveIntegerOrNull(body.maxRedemptionsPerUser);
    if (!maxRedemptionsResult.valid || !maxUniqueUsersResult.valid || !perUserResult.valid ||
      perUserResult.value === null) {
      return secureJsonResponse(
        { error: 'Redemption limits must be positive whole numbers or empty where unlimited is supported.' },
        { status: 400 },
        requestId,
      );
    }
    const maxRedemptions = maxRedemptionsResult.value;
    const maxRedemptionsPerUser = perUserResult.value;
    const maxUniqueUsers = maxUniqueUsersResult.value;

    if (body?.active !== undefined && typeof body.active !== 'boolean') {
      return secureJsonResponse({ error: 'Active must be a boolean value.' }, { status: 400 }, requestId);
    }
    const active = body?.active ?? true;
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

    // 6. Duplicate code protection. A failed read is not proof that the
    // coupon does not exist; fail closed before attempting an insert.
    const { data: existingCoupon, error: duplicateLookupError } = await admin
      .from('coupons')
      .select('id')
      .eq('code', code)
      .maybeSingle();

    if (duplicateLookupError) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'ADMIN_COUPON_DUPLICATE_LOOKUP_FAILED',
        message: 'The duplicate coupon-code lookup failed before creation.',
        route: '/api/admin/coupons',
        requestId,
        details: { databaseCode: duplicateLookupError.code || 'COUPON_DUPLICATE_LOOKUP_FAILED' },
      });
      return secureJsonResponse(
        { error: 'Coupon creation is temporarily unavailable. Please retry.' },
        { status: 503 },
        requestId,
      );
    }

    if (existingCoupon) {
      return secureJsonResponse(
        { error: 'A coupon with this code already exists.', code: 'COUPON_ALREADY_EXISTS' },
        { status: 409 },
        requestId,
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
      const isDuplicate = insertError?.code === '23505';
      if (!isDuplicate) {
        await recordSystemError({
          source: 'database',
          severity: 'error',
          code: 'ADMIN_COUPON_CREATE_PERSISTENCE_FAILED',
          message: 'The Admin coupon record could not be persisted.',
          route: '/api/admin/coupons',
          requestId,
          userId: adminProfile.id,
          details: { databaseCode: insertError?.code || 'COUPON_INSERT_FAILED' },
        });
      }
      return secureJsonResponse(
        {
          error: isDuplicate ? 'A coupon with this code already exists.' : 'Coupon creation is temporarily unavailable.',
          ...(isDuplicate ? { code: 'COUPON_ALREADY_EXISTS' } : {}),
        },
        { status: isDuplicate ? 409 : 503 },
        requestId,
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
      },
    });

    return NextResponse.json({
      success: true,
      coupon: newCoupon,
      message: `Coupon ${newCoupon.code} created successfully.`,
    });
  } catch (err: any) {
    const status = err?.statusCode === 401 || err?.statusCode === 403 ? err.statusCode : 500;
    if (status === 500) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_COUPON_CREATE_UNEXPECTED_FAILURE',
        message: 'The Admin coupon-creation endpoint failed unexpectedly.',
        route: '/api/admin/coupons',
        requestId,
        details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
      });
    }
    return secureJsonResponse(
      { error: status === 500 ? 'Unable to create coupon.' : (err.message || 'Access denied.') },
      { status },
      requestId,
    );
  }
}
