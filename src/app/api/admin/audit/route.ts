import { NextRequest, NextResponse } from 'next/server';
import { requireAdminPermission } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-audit',
    maxRequests: 60,
    windowSeconds: 60,
  });

  if (errorResponse) {
    return errorResponse;
  }

  try {
    await requireAdminPermission('audit.view');
    const admin = createAdminSupabaseClient();

    const searchParams = req.nextUrl.searchParams;
    const action = searchParams.get('action');
    const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
    const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '30', 10)));
    const offset = (page - 1) * limit;

    let query = admin
      .from('admin_audit_logs')
      .select('*', { count: 'exact' });

    if (action && action !== 'all') {
      query = query.eq('action', action);
    }

    query = query.order('created_at', { ascending: false }).range(offset, offset + limit - 1);

    const { data: logs, count: totalCount, error } = await query;
    if (error) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'ADMIN_AUDIT_QUERY_FAILED',
        message: 'The Admin audit-log database query failed.',
        route: '/api/admin/audit',
        requestId,
        details: { databaseCode: error.code || 'AUDIT_QUERY_FAILED' },
      });
      return secureJsonResponse({ error: 'Unable to load audit logs.' }, { status: 503 }, requestId);
    }

    return NextResponse.json({
      success: true,
      logs: logs || [],
      pagination: {
        page,
        limit,
        total: totalCount || 0,
        totalPages: Math.ceil((totalCount || 0) / limit),
      },
    });
  } catch (err: any) {
    const s = err.statusCode || 500;
    if (s !== 401 && s !== 403) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_AUDIT_REQUEST_FAILED',
        message: 'The Admin audit-log endpoint failed unexpectedly.',
        route: '/api/admin/audit',
        requestId,
      });
    }
    return secureJsonResponse(
      { error: s === 401 || s === 403 ? (err.message || 'Access denied.') : 'Unable to load audit logs.' },
      { status: s },
      requestId
    );
  }
}
