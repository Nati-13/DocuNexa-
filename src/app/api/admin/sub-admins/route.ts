import { NextRequest, NextResponse } from 'next/server';
import { requireOwner } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { guardApiRequest } from '@/lib/security/apiGuard';
import { logAdminAction, type AuditLogParams } from '@/lib/admin/audit';
import {
  GRANTABLE_ADMIN_PERMISSIONS,
  normalizeAdminPermissions,
  type AdminPermission,
} from '@/lib/admin/permissionCatalog';

export const dynamic = 'force-dynamic';

const grantableKeys = new Set<string>(
  GRANTABLE_ADMIN_PERMISSIONS.map((item) => item.key)
);

function validatePermissions(value: unknown): AdminPermission[] | null {
  if (!Array.isArray(value) || value.length > GRANTABLE_ADMIN_PERMISSIONS.length) return null;
  if (value.some((permission) => typeof permission !== 'string' || !grantableKeys.has(permission))) return null;
  return normalizeAdminPermissions(value);
}

function failure(error: unknown, fallback: string) {
  const status = (error as { statusCode?: number })?.statusCode || 500;
  const message = status === 401 || status === 403
    ? (error instanceof Error ? error.message : 'Access denied.')
    : fallback;
  return NextResponse.json({ success: false, error: message }, { status });
}

async function recordOwnerAction(input: {
  ownerId: string;
  targetUserId: string;
  action: AuditLogParams['action'];
  metadata: Record<string, unknown>;
  reason: string;
}) {
  const result = await logAdminAction({
    adminUserId: input.ownerId,
    targetUserId: input.targetUserId,
    action: input.action,
    metadata: input.metadata,
    reason: input.reason,
  });
  return Boolean(result?.success);
}

export async function GET(req: NextRequest) {
  const { errorResponse } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'owner-sub-admin-list',
    maxRequests: 30,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    await requireOwner();
    const admin = createAdminSupabaseClient() as any;
    const { data: memberships, error } = await admin
      .from('admin_users')
      .select('user_id, role, permissions, is_active, created_at, created_by, updated_at')
      .eq('role', 'sub_admin')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) throw Object.assign(new Error('Sub-admin records are temporarily unavailable.'), { statusCode: 503 });

    const ids = (memberships || []).map((item: any) => item.user_id);
    const { data: profiles, error: profileError } = ids.length
      ? await admin.from('profiles').select('id, email').in('id', ids)
      : { data: [], error: null };
    if (profileError) throw Object.assign(new Error('Sub-admin profile details are temporarily unavailable.'), { statusCode: 503 });

    const emailById = new Map((profiles || []).map((profile: any) => [profile.id, profile.email]));
    return NextResponse.json({
      success: true,
      subAdmins: (memberships || []).map((item: any) => ({
        userId: item.user_id,
        email: emailById.get(item.user_id) || 'Email unavailable',
        permissions: normalizeAdminPermissions(item.permissions),
        isActive: item.is_active === true,
        createdAt: item.created_at,
        createdBy: item.created_by,
        updatedAt: item.updated_at,
      })),
    }, { headers: { 'Cache-Control': 'no-store, max-age=0' } });
  } catch (error) {
    return failure(error, 'Unable to load sub-admin records.');
  }
}

export async function POST(req: NextRequest) {
  const { errorResponse } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 8 * 1024,
    rateLimitAction: 'owner-sub-admin-create',
    maxRequests: 10,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const { profile: owner } = await requireOwner();
    const body = await req.json().catch(() => null);
    const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    const permissions = validatePermissions(body?.permissions);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !permissions || permissions.length === 0) {
      return NextResponse.json({ success: false, error: 'Enter a valid email and select at least one permitted access right.' }, { status: 400 });
    }

    const admin = createAdminSupabaseClient() as any;
    const { data: profile, error: profileError } = await admin
      .from('profiles')
      .select('id, email')
      .ilike('email', email)
      .maybeSingle();
    if (profileError) throw Object.assign(new Error('User lookup is temporarily unavailable.'), { statusCode: 503 });
    if (!profile?.id || String(profile.email || '').toLowerCase() !== email) {
      return NextResponse.json({
        success: false,
        error: 'This person must first register and verify their email with DocuNexa. No unverified account was created.',
      }, { status: 404 });
    }

    const { data: authResult, error: authError } = await admin.auth.admin.getUserById(profile.id);
    if (authError || !authResult?.user?.email_confirmed_at ||
        String(authResult.user.email || '').toLowerCase() !== email) {
      return NextResponse.json({ success: false, error: 'The selected account must have a verified email before administrator access can be granted.' }, { status: 409 });
    }

    const { data: existing, error: existingError } = await admin
      .from('admin_users')
      .select('user_id, role')
      .eq('user_id', profile.id)
      .maybeSingle();
    if (existingError) throw Object.assign(new Error('Administrator membership lookup is temporarily unavailable.'), { statusCode: 503 });
    if (existing) {
      return NextResponse.json({
        success: false,
        error: existing.role === 'owner'
          ? 'This account is already an Owner.'
          : 'This account is already a Sub-admin. Edit its permissions instead.',
      }, { status: 409 });
    }

    const { error: insertError } = await admin.from('admin_users').insert({
      user_id: profile.id,
      role: 'sub_admin',
      permissions,
      is_active: true,
      created_by: owner.id,
      updated_at: new Date().toISOString(),
    });
    if (insertError) throw Object.assign(new Error('Sub-admin access could not be saved.'), { statusCode: 503 });

    const audited = await recordOwnerAction({
      ownerId: owner.id,
      targetUserId: profile.id,
      action: 'sub_admin_created',
      metadata: { permissions },
      reason: 'Owner granted Sub-admin access to a verified account.',
    });
    if (!audited) {
      return NextResponse.json({ success: false, error: 'Access was created, but the audit entry could not be verified. Review the Admin audit log.' }, { status: 503 });
    }
    return NextResponse.json({ success: true, userId: profile.id, email, permissions }, { status: 201 });
  } catch (error) {
    return failure(error, 'Unable to create Sub-admin access.');
  }
}

export async function PATCH(req: NextRequest) {
  const { errorResponse } = await guardApiRequest(req, {
    allowedMethods: ['PATCH'],
    maxBodyBytes: 8 * 1024,
    rateLimitAction: 'owner-sub-admin-update',
    maxRequests: 30,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const { profile: owner } = await requireOwner();
    const body = await req.json().catch(() => null);
    const userId = typeof body?.userId === 'string' ? body.userId : '';
    const hasPermissions = Object.prototype.hasOwnProperty.call(body || {}, 'permissions');
    const hasActive = Object.prototype.hasOwnProperty.call(body || {}, 'isActive');
    const permissions = hasPermissions ? validatePermissions(body.permissions) : undefined;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId) ||
        (!hasPermissions && !hasActive) ||
        (hasPermissions && !permissions) ||
        (hasActive && typeof body.isActive !== 'boolean')) {
      return NextResponse.json({ success: false, error: 'Invalid Sub-admin update.' }, { status: 400 });
    }

    const admin = createAdminSupabaseClient() as any;
    const { data: current, error: lookupError } = await admin
      .from('admin_users')
      .select('user_id, role, permissions, is_active')
      .eq('user_id', userId)
      .maybeSingle();
    if (lookupError) throw Object.assign(new Error('Sub-admin lookup is temporarily unavailable.'), { statusCode: 503 });
    if (!current || current.role !== 'sub_admin') {
      return NextResponse.json({ success: false, error: 'Sub-admin membership not found. Owner accounts cannot be modified here.' }, { status: 404 });
    }

    const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (hasPermissions) update.permissions = permissions;
    if (hasActive) update.is_active = body.isActive;
    const { error: updateError } = await admin
      .from('admin_users')
      .update(update)
      .eq('user_id', userId)
      .eq('role', 'sub_admin');
    if (updateError) throw Object.assign(new Error('Sub-admin access could not be updated.'), { statusCode: 503 });

    const audited = await recordOwnerAction({
      ownerId: owner.id,
      targetUserId: userId,
      action: 'sub_admin_updated',
      metadata: {
        permissions: hasPermissions ? permissions : normalizeAdminPermissions(current.permissions),
        isActive: hasActive ? body.isActive : current.is_active,
      },
      reason: 'Owner updated Sub-admin permissions or active status.',
    });
    if (!audited) {
      return NextResponse.json({ success: false, error: 'Access was updated, but the audit entry could not be verified. Review the Admin audit log.' }, { status: 503 });
    }
    return NextResponse.json({ success: true, userId, permissions: hasPermissions ? permissions : normalizeAdminPermissions(current.permissions), isActive: hasActive ? body.isActive : current.is_active });
  } catch (error) {
    return failure(error, 'Unable to update Sub-admin access.');
  }
}

export async function DELETE(req: NextRequest) {
  const { errorResponse } = await guardApiRequest(req, {
    allowedMethods: ['DELETE'],
    maxBodyBytes: 4 * 1024,
    rateLimitAction: 'owner-sub-admin-remove',
    maxRequests: 10,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const { profile: owner } = await requireOwner();
    const body = await req.json().catch(() => null);
    const userId = typeof body?.userId === 'string' ? body.userId : '';
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId)) {
      return NextResponse.json({ success: false, error: 'A valid Sub-admin user ID is required.' }, { status: 400 });
    }

    const admin = createAdminSupabaseClient() as any;
    const { data: membership, error: lookupError } = await admin
      .from('admin_users')
      .select('user_id, role')
      .eq('user_id', userId)
      .maybeSingle();
    if (lookupError) throw Object.assign(new Error('Administrator lookup is temporarily unavailable.'), { statusCode: 503 });
    if (!membership || membership.role !== 'sub_admin') {
      return NextResponse.json({ success: false, error: 'Only an existing Sub-admin membership can be removed here.' }, { status: 404 });
    }

    const { error: deleteError } = await admin
      .from('admin_users')
      .delete()
      .eq('user_id', userId)
      .eq('role', 'sub_admin');
    if (deleteError) throw Object.assign(new Error('Sub-admin access could not be removed.'), { statusCode: 503 });

    const audited = await recordOwnerAction({
      ownerId: owner.id,
      targetUserId: userId,
      action: 'sub_admin_removed',
      metadata: {},
      reason: 'Owner removed Sub-admin privileges. The user account itself was preserved.',
    });
    if (!audited) {
      return NextResponse.json({ success: false, error: 'Sub-admin access was removed, but the audit entry could not be verified.' }, { status: 503 });
    }
    return NextResponse.json({ success: true, userId, message: 'Sub-admin privileges removed. The underlying user account is unchanged.' });
  } catch (error) {
    return failure(error, 'Unable to remove Sub-admin access.');
  }
}
