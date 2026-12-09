import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/auth';
import { logAdminAction } from '@/lib/admin/audit';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { guardApiRequest } from '@/lib/security/apiGuard';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 4 * 1024,
    rateLimitAction: 'admin-user-status',
    maxRequests: 30,
    windowSeconds: 60,
    failClosedOnUnavailable: true,
  });

  if (errorResponse) {
    return errorResponse;
  }

  try {
    const { profile: adminProfile } = await requireAdmin();
    const { id: targetUserId } = await params;

    if (!targetUserId) {
      return NextResponse.json({ error: 'User ID is required' }, { status: 400 });
    }

    const payload = await req.json().catch(() => null);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return NextResponse.json({ error: 'Invalid account status request.' }, { status: 400 });
    }
    const body = payload as Record<string, unknown>;
    const action = body.action;
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    const confirmed = body.confirm === true;

    if (action !== 'suspend' && action !== 'restore') {
      return NextResponse.json(
        { error: "Invalid action. Must be 'suspend' or 'restore'." },
        { status: 400 }
      );
    }

    if (!confirmed) {
      return NextResponse.json(
        { error: 'Explicit confirmation is required for account status changes.' },
        { status: 400 }
      );
    }

    if (reason.length < 5 || reason.length > 1000) {
      return NextResponse.json(
        { error: 'A documented justification between 5 and 1,000 characters is required.' },
        { status: 400 }
      );
    }

    // Safety check: Prevent admin from suspending themselves.
    if (adminProfile.id === targetUserId && action === 'suspend') {
      return NextResponse.json(
        { error: 'Administrators cannot suspend their own active administrative account.' },
        { status: 400 }
      );
    }

    const admin = createAdminSupabaseClient();
    const { data: targetUser, error: fetchErr } = await admin
      .from('profiles')
      .select('id, email, is_suspended')
      .eq('id', targetUserId)
      .maybeSingle();

    if (fetchErr) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'ADMIN_USER_STATUS_LOOKUP_FAILED',
        message: 'The Admin user-status lookup failed.',
        route: '/api/admin/users/[id]/status',
        requestId,
        userId: adminProfile.id,
        details: { databaseCode: fetchErr.code || 'USER_LOOKUP_FAILED' },
      });
      return NextResponse.json({ error: 'Unable to verify the target account.' }, { status: 503 });
    }

    if (!targetUser) {
      return NextResponse.json({ error: 'Target user not found.' }, { status: 404 });
    }

    const shouldSuspend = action === 'suspend';
    const nowIso = new Date().toISOString();

    // Persist the profile flag and confirm that a row was actually changed.
    const { data: updatedProfile, error: updateErr } = await admin
      .from('profiles')
      .update({
        is_suspended: shouldSuspend,
        updated_at: nowIso,
      })
      .eq('id', targetUserId)
      .select('id')
      .maybeSingle();

    if (updateErr || !updatedProfile) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'ADMIN_USER_STATUS_PROFILE_UPDATE_FAILED',
        message: 'The Admin user-status profile update was not confirmed.',
        route: '/api/admin/users/[id]/status',
        requestId,
        userId: adminProfile.id,
        details: { databaseCode: updateErr?.code || (updatedProfile ? 'UNKNOWN' : 'ZERO_ROWS_UPDATED') },
      });
      return NextResponse.json({ error: 'The account profile status could not be confirmed.' }, { status: 503 });
    }

    // Supabase Auth returns failures in { error }; they are not guaranteed to throw.
    let authBanError: { code?: string } | null = null;
    try {
      const { error } = await admin.auth.admin.updateUserById(targetUserId, {
        ban_duration: shouldSuspend ? '876600h' : 'none',
      });
      if (error) authBanError = error;
    } catch {
      authBanError = { code: 'AUTH_BAN_SYNC_EXCEPTION' };
    }

    if (authBanError) {
      await recordSystemError({
        source: 'api',
        severity: 'critical',
        code: 'ADMIN_USER_AUTH_BAN_SYNC_FAILED',
        message: 'The account profile status was saved, but Supabase Auth did not confirm the matching ban-state update.',
        route: '/api/admin/users/[id]/status',
        requestId,
        userId: adminProfile.id,
        details: { targetUserId, action, authCode: authBanError.code || 'AUTH_BAN_SYNC_FAILED' },
      });
      return NextResponse.json({
        success: false,
        partial: true,
        isSuspended: shouldSuspend,
        error: 'The profile status was saved, but Supabase Auth did not confirm the matching access restriction. Do not treat this action as complete; retry or verify the Auth account state.',
      }, { status: 503 });
    }

    const auditResult = await logAdminAction({
      adminUserId: adminProfile.id,
      action: shouldSuspend ? 'user_suspended' : 'user_restored',
      targetUserId,
      reason,
      metadata: {
        targetEmail: targetUser.email,
        adminEmail: adminProfile.email,
        action,
      },
    });

    if (!auditResult.success) {
      await recordSystemError({
        source: 'database',
        severity: 'critical',
        code: 'ADMIN_USER_STATUS_AUDIT_FAILED',
        message: 'The account status and Auth restriction were updated, but the administrative audit event was not confirmed.',
        route: '/api/admin/users/[id]/status',
        requestId,
        userId: adminProfile.id,
        details: { targetUserId, action },
      });
      return NextResponse.json({
        success: false,
        partial: true,
        isSuspended: shouldSuspend,
        error: 'The account status was updated, but its audit event was not saved. Administrator follow-up is required.',
      }, { status: 503 });
    }

    return NextResponse.json({
      success: true,
      message: `User ${targetUser.email} has been successfully ${shouldSuspend ? 'suspended' : 'restored'}.`,
      status: shouldSuspend ? 'suspended' : 'active',
      isSuspended: shouldSuspend,
    });
  } catch {
    await recordSystemError({
      source: 'api',
      severity: 'error',
      code: 'ADMIN_USER_STATUS_REQUEST_FAILED',
      message: 'The Admin user-status request failed unexpectedly.',
      route: '/api/admin/users/[id]/status',
    });
    return NextResponse.json(
      { error: 'Unable to complete the account status change.' },
      { status: 500 }
    );
  }
}
