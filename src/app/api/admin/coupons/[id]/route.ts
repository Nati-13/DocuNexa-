import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/auth';
import { logAdminAction } from '@/lib/admin/audit';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { calculateCouponDiscount, validateApplicablePlanIds } from '@/lib/coupons';
import { Database } from '@/lib/supabase/types';

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { profile: adminProfile } = await requireAdmin();
    const { id: couponId } = await params;

    if (!couponId) {
      return NextResponse.json({ error: 'Coupon ID is required' }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    const { data: existingCoupon, error: fetchErr } = await admin
      .from('coupons')
      .select('*')
      .eq('id', couponId)
      .single();

    if (fetchErr || !existingCoupon) {
      return NextResponse.json({ error: 'Coupon not found' }, { status: 404 });
    }

    const body = await req.json().catch(() => ({}));
    const updates: Database['public']['Tables']['coupons']['Update'] = {};
    const auditActions: string[] = [];

    // Active state toggle
    if (body.active !== undefined) {
      const newActive = Boolean(body.active);
      if (newActive !== existingCoupon.active) {
        updates.active = newActive;
        auditActions.push(newActive ? 'coupon_reactivated' : 'coupon_deactivated');
      }
    }

    // Expiration update
    if (body.expiresAt !== undefined) {
      const newExpiresAt = body.expiresAt ? new Date(body.expiresAt).toISOString() : null;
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
      const maxR = body.maxRedemptions !== null && body.maxRedemptions !== ''
        ? parseInt(body.maxRedemptions, 10)
        : null;
      if (maxR !== null && (isNaN(maxR) || maxR <= 0)) {
        return NextResponse.json(
          { error: 'Max redemptions must be a positive integer or null.' },
          { status: 400 }
        );
      }
      updates.max_redemptions = maxR;
    }

    // Per-user limit update
    if (body.maxRedemptionsPerUser !== undefined) {
      const perUser = parseInt(body.maxRedemptionsPerUser, 10);
      if (isNaN(perUser) || perUser <= 0) {
        return NextResponse.json(
          { error: 'Max redemptions per user must be a positive integer.' },
          { status: 400 }
        );
      }
      updates.max_redemptions_per_user = perUser;
    }

    // Max unique users update
    const rawMaxUniqueUsers = body.maxUniqueUsers !== undefined ? body.maxUniqueUsers : body.max_unique_users;
    if (rawMaxUniqueUsers !== undefined) {
      const maxU = rawMaxUniqueUsers !== null && rawMaxUniqueUsers !== ''
        ? parseInt(rawMaxUniqueUsers, 10)
        : null;
      if (maxU !== null && (isNaN(maxU) || maxU <= 0)) {
        return NextResponse.json(
          { error: 'Maximum unique users must be a positive integer or null.' },
          { status: 400 }
        );
      }
      updates.max_unique_users = maxU;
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
      return NextResponse.json({ error: updateErr?.message || 'Failed to update coupon.' }, { status: 500 });
    }

    const primaryAction = auditActions[0] || 'coupon_updated';

    await logAdminAction({
      adminUserId: adminProfile.id,
      action: primaryAction as any,
      targetCouponId: couponId,
      metadata: {
        code: updatedCoupon.code,
        changes: updates,
        adminEmail: adminProfile.email,
      },
    });

    return NextResponse.json({
      success: true,
      coupon: updatedCoupon,
      message: `Coupon ${updatedCoupon.code} updated successfully.`,
    });
  } catch (err: any) {
    const s = err.statusCode || 500;
    return NextResponse.json(
      { error: err.message || 'Error updating coupon' },
      { status: s }
    );
  }
}

export async function DELETE(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { profile: adminProfile } = await requireAdmin();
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
      console.error('admin_delete_coupon_atomic RPC error:', rpcErr);
      if (
        rpcErr.code === '22P02' ||
        String(rpcErr.message || '').toLowerCase().includes('invalid input syntax for type uuid')
      ) {
        return NextResponse.json(
          { error: 'Invalid coupon ID format.', code: 'INVALID_COUPON_ID' },
          { status: 400 }
        );
      }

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
      return NextResponse.json(
        { error: 'Invalid response from coupon deletion service.', code: 'INVALID_RPC_RESPONSE' },
        { status: 500 }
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
    const s = err.statusCode || 500;
    return NextResponse.json(
      { error: err.message || 'Error deleting coupon' },
      { status: s }
    );
  }
}
