import { NextRequest, NextResponse } from 'next/server';
import { requireAdminPermission } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { guardApiRequest } from '@/lib/security/apiGuard';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-support-agents',
    maxRequests: 60,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const { profile: currentAdmin } = await requireAdminPermission('support.team.manage');
    const admin = createAdminSupabaseClient();

    // An unavailable staff directory must not masquerade as a one-person team.
    const { data: adminRows, error: adminRowsError } = await admin
      .from('admin_users')
      .select('user_id');

    if (adminRowsError) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'ADMIN_SUPPORT_AGENT_DIRECTORY_FAILED',
        message: 'The Admin support-agent directory query failed.',
        route: '/api/admin/support/agents',
        requestId,
        details: { databaseCode: adminRowsError.code || 'ADMIN_DIRECTORY_QUERY_FAILED' },
      });
      return NextResponse.json({ error: 'Support-agent directory is temporarily unavailable.' }, { status: 503 });
    }

    let staffList: Array<{ id: string; email: string; name: string }> = [];
    const userIds = [...new Set((adminRows || []).map((r: any) => r.user_id).filter(Boolean))];

    if (userIds.length > 0) {
      const { data: profiles, error: profilesError } = await admin
        .from('profiles')
        .select('id, email')
        .in('id', userIds);

      if (profilesError) {
        await recordSystemError({
          source: 'database',
          severity: 'error',
          code: 'ADMIN_SUPPORT_AGENT_PROFILES_FAILED',
          message: 'The Admin support-agent profile lookup failed.',
          route: '/api/admin/support/agents',
          requestId,
          details: { databaseCode: profilesError.code || 'AGENT_PROFILES_QUERY_FAILED' },
        });
        return NextResponse.json({ error: 'Support-agent directory is temporarily unavailable.' }, { status: 503 });
      }

      if (!Array.isArray(profiles) || profiles.length !== userIds.length) {
        await recordSystemError({
          source: 'database',
          severity: 'critical',
          code: 'ADMIN_SUPPORT_AGENT_PROFILES_INCOMPLETE',
          message: 'The Admin support-agent directory returned fewer profiles than registered staff IDs.',
          route: '/api/admin/support/agents',
          requestId,
          details: { expectedCount: userIds.length, returnedCount: profiles?.length || 0 },
        });
        return NextResponse.json({ error: 'Support-agent directory is incomplete. Please retry.' }, { status: 503 });
      }

      staffList = profiles.map((p: any) => ({
        id: p.id,
        email: p.email || '',
        name: p.email ? p.email.split('@')[0] : 'Admin Agent',
      }));
    } else {
      // Preserve the explicit single-admin fallback only when the durable admin
      // directory successfully reports no rows.
      staffList = [{
        id: currentAdmin.id,
        email: currentAdmin.email || '',
        name: currentAdmin.email ? currentAdmin.email.split('@')[0] : 'Current Admin',
      }];
    }

    return NextResponse.json({
      success: true,
      agents: staffList,
    });
  } catch (err: any) {
    const status = err?.statusCode === 401 || err?.statusCode === 403 ? err.statusCode : 500;
    if (status === 500) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_SUPPORT_AGENT_DIRECTORY_EXCEPTION',
        message: 'The Admin support-agent directory failed unexpectedly.',
        route: '/api/admin/support/agents',
        requestId,
        details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
      });
    }
    return NextResponse.json(
      { error: status === 500 ? 'Unable to load support-agent directory.' : (err.message || 'Access denied.') },
      { status }
    );
  }
}
