import { NextRequest, NextResponse } from 'next/server';
import { requireAdminPermission } from '@/lib/admin/auth';
import { logAdminAction } from '@/lib/admin/audit';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { calculateCouponDiscount, validateApplicablePlanIds } from '@/lib/coupons';
import { Database } from '@/lib/supabase/types';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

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

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['PATCH'],
    maxBodyBytes: 16 * 1024,
    rateLimitAction: 'admin-coupon-update',
    maxRequests: 20,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const { profile: adminProfile } = await requireAdminPermission('coupons.manage');
    const { id: couponId } = await params;

    if (!couponId) {
      return NextResponse.json({ error: 'Coupon ID is required' }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    const { data: existingCoupon, error: fetchErr } = await admin
      .from('coupons')
      .select('*')
      .eq('id', couponId)
      .maybeSingle();

    if (fetchErr) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'ADMIN_COUPON_UPDATE_LOOKUP_FAILED',
        message: 'The Admin coupon lookup failed before update.',
        route: '/api/admin/coupons/[id]',
        requestId,
        userId: adminProfile.id,
        details: { databaseCode: fetchErr.code || 'COUPON_LOOKUP_FAILED' },
      });
      return secureJsonResponse(
        { error: 'Coupon update is temporarily unavailable. Please retry.' },
        { status: 503 },
        requestId,
      );
    }
    if (!existingCoupon) {
      return secureJsonResponse({ error: 'Coupon not found' }, { status: 404 }, requestId);
    }

    const bodyValue = await req.json().catch(() => null);
    if (!bodyValue || typeof bodyValue !== 'object' || Array.isArray(bodyValue)) {
      return secureJsonResponse({ error: 'Invalid coupon update request.' }, { status: 400 }, requestId);
    }
    const body: any = bodyValue;
    const updates: Database['public']['Tables']['coupons']['Update'] = {};
    const auditActions: string[] = [];

    // Active state toggle. Do not coerce string values such as "false".
    if (body.active !== undefined) {
      if (typeof body.active !== 'boolean') {
        return secureJsonResponse({ error: 'Active must be a boolean value.' }, { status: 400 }, requestId);
      }
      const newActive = body.active;
      if (newActive !== existingCoupon.active) {
        updates.active = newActive;
        auditActions.push(newActive ? 'coupon_reactivated' : 'coupon_deactivated');
      }
    }

    // Expiration update
    if (body.expiresAt !== undefined) {
      const expiration = parseOptionalIsoDate(body.expiresAt);
      if (!expiration.valid) {
        return secureJsonResponse({ error: 'Expiration date must be a valid date string or empty.' }, { status: 400 }, requestId);
      }
      const newExpiresAt = expiration.value;
      if (newExpiresAt && existingCoupon.starts_at && new Date(existingCoupon.starts_at) >= new Date(newExpiresAt)) {
        return NextResponse.json(
          { error: 'Expiration date must be after start date.' },
          { status: 400 }
        );
      }
      updates.expires_at = newExpiresAt;
    }

    // Max redemptions update
    if (body.maxRedemptions !== undefined) {
      const parsedMax = parsePositiveIntegerOrNull(body.maxRedemptions);
      if (!parsedMax.valid) {
        return secureJsonResponse({ error: 'Max redemptions must be a positive whole number or null.' }, { status: 400 }, requestId);
      }
      updates.max_redemptions = parsedMax.value;
    }

    // Per-user limit update
    if (body.maxRedemptionsPerUser !== undefined) {
      const parsedPerUser = parsePositiveIntegerOrNull(body.maxRedemptionsPerUser);
      if (!parsedPerUser.valid || parsedPerUser.value === null) {
        return secureJsonResponse({ error: 'Max redemptions per user must be a positive whole number.' }, { status: 400 }, requestId);
      }
      updates.max_redemptions_per_user = parsedPerUser.value;
    }

    // Max unique users update
    const rawMaxUniqueUsers = body.maxUniqueUsers !== undefined ? body.maxUniqueUsers : body.max_unique_users;
    if (rawMaxUniqueUsers !== undefined) {
      const parsedMaxUniqueUsers = parsePositiveIntegerOrNull(rawMaxUniqueUsers);
      if (!parsedMaxUniqueUsers.valid) {
        return secureJsonResponse({ error: 'Maximum unique users must be a positive whole number or null.' }, { status: 400 }, requestId);
      }
      updates.max_unique_users = parsedMaxUniqueUsers.value;
    }

    // Discount value update
    if (body.discountValue !== undefined) {
      const calc = calculateCouponDiscount(existingCoupon.discount_type, body.discountValue);
      if (!calc.valid) {
        return NextResponse.json(
          { error: calc.error || 'Invalid discount value.' },
          { status: 400 }
        );
      }
      updates.discount_value = calc.discountValue;
    }

    // Applicable plans update
    const rawApplicablePlans = body.applicablePlanIds !== undefined ? body.applicablePlanIds : body.applicable_plan_ids;
    if (rawApplicablePlans !== undefined) {
      const planValidation = validateApplicablePlanIds(rawApplicablePlans);
      if (!planValidation.valid || !planValidation.plans) {
        return NextResponse.json(
          { error: planValidation.error || 'At least one applicable plan must be selected.' },
          { status: 400 }
        );
      }
      updates.applicable_plan_ids = planValidation.plans;
      auditActions.push('coupon_plans_updated');
    }

    if (Object.keys(updates).length === 0) {
      return NextResponse.json({ message: 'No changes provided.', coupon: existingCoupon });
    }

    const nowIso = new Date().toISOString();
    updates.updated_at = nowIso;

    const { data: updatedCoupon, error: updateErr } = await admin
      .from('coupons')
      .update(updates)
      .eq('id', couponId)
      .select('*')
      .single();

    if (updateErr || !updatedCoupon) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'ADMIN_COUPON_UPDATE_PERSISTENCE_FAILED',
        message: 'The Admin coupon update could not be confirmed as persisted.',
        route: '/api/admin/coupons/[id]',
        requestId,
        userId: adminProfile.id,
        details: { databaseCode: updateErr?.code || 'COUPON_UPDATE_FAILED' },
      });
      return secureJsonResponse(
        { error: 'Coupon update is temporarily unavailable. Please retry.' },
        { status: 503 },
        requestId,
      );
    }

    const primaryAction = auditActions[0] || 'coupon_updated';

    await logAdminAction({
      adminUserId: adminProfile.id,
      action: primaryAction as any,
      targetCouponId: couponId,
      metadata: {
        code: updatedCoupon.code,
        changes: updates,
      },
    });

    return NextResponse.json({
      success: true,
      coupon: updatedCoupon,
      message: `Coupon ${updatedCoupon.code} updated successfully.`,
    });
  } catch (err: any) {
    const status = err?.statusCode === 401 || err?.statusCode === 403 ? err.statusCode : 500;
    if (status === 500) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_COUPON_UPDATE_UNEXPECTED_FAILURE',
        message: 'The Admin coupon-update endpoint failed unexpectedly.',
        route: '/api/admin/coupons/[id]',
        requestId,
        details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
      });
    }
    return secureJsonResponse(
      { error: status === 500 ? 'Unable to update coupon.' : (err.message || 'Access denied.') },
      { status },
      requestId,
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['DELETE'],
    maxBodyBytes: 4 * 1024,
    rateLimitAction: 'admin-coupon-delete',
    maxRequests: 10,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const { profile: adminProfile } = await requireAdminPermission('coupons.manage');
    const { id: couponId } = await params;

    if (!couponId) {
      return NextResponse.json({ error: 'Coupon ID is required.' }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();

    // Call only the atomic database function: no fallback execution allowed
    const { data: rpcRows, error: rpcErr } = await (admin as any).rpc('admin_delete_coupon_atomic', {
      p_admin_user_id: adminProfile.id,
      p_coupon_id: couponId,
      p_reason: `Permanently deleted coupon via admin dashboard`,
    });

    if (rpcErr) {
      if (
        rpcErr.code === '22P02' ||
        String(rpcErr.message || '').toLowerCase().includes('invalid input syntax for type uuid')
      ) {
        return NextResponse.json(
          { error: 'Invalid coupon ID format.', code: 'INVALID_COUPON_ID' },
          { status: 400 }
        );
      }

      await recordSystemError({
        source: 'database',
        severity: 'critical',
        code: 'ADMIN_COUPON_DELETE_RPC_FAILED',
        message: 'The atomic Admin coupon-deletion RPC failed.',
        route: '/api/admin/coupons/[id]',
        requestId,
        userId: adminProfile.id,
        details: { databaseCode: rpcErr.code || 'COUPON_DELETE_RPC_FAILED' },
      });

      return NextResponse.json(
        {
          error:
            'Coupon deletion service is temporarily unavailable. Database migration 20261107200000_atomic_admin_delete_coupon must be applied.',
          code: 'RPC_UNAVAILABLE',
        },
        { status: 503 }
      );
    }

    if (!Array.isArray(rpcRows) || rpcRows.length === 0) {
      await recordSystemError({
        source: 'database',
        severity: 'critical',
        code: 'ADMIN_COUPON_DELETE_RPC_INVALID_RESPONSE',
        message: 'The atomic Admin coupon-deletion RPC returned an empty or invalid result.',
        route: '/api/admin/coupons/[id]',
        requestId,
        userId: adminProfile.id,
      });
      return secureJsonResponse(
        { error: 'Coupon deletion service returned an invalid response.', code: 'INVALID_RPC_RESPONSE' },
        { status: 503 },
        requestId,
      );
    }

    const result = (rpcRows as any[])[0];
    if (!result.success) {
      const errCode = result.error_code;
      let statusCode = 400;
      if (errCode === 'COUPON_NOT_FOUND') {
        statusCode = 404;
      } else if (errCode === 'UNAUTHORIZED_ADMIN') {
        statusCode = 403;
      }
      return NextResponse.json(
        { error: result.error_message || 'Failed to delete coupon.', code: errCode },
        { status: statusCode }
      );
    }

    return NextResponse.json({
      success: true,
      message: `Coupon "${result.deleted_code}" was permanently deleted.`,
      deletedCouponId: couponId,
      code: result.deleted_code,
    });
  } catch (err: any) {
    const status = err?.statusCode === 401 || err?.statusCode === 403 ? err.statusCode : 500;
    if (status === 500) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_COUPON_DELETE_UNEXPECTED_FAILURE',
        message: 'The Admin coupon-deletion endpoint failed unexpectedly.',
        route: '/api/admin/coupons/[id]',
        requestId,
        details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
      });
    }
    return secureJsonResponse(
      { error: status === 500 ? 'Unable to delete coupon.' : (err.message || 'Access denied.') },
      { status },
      requestId,
    );
  }
}
