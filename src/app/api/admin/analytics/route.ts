import { NextRequest, NextResponse } from 'next/server';
import { requireAdminPermission } from '@/lib/admin/auth';
import { getAnalyticsSummary } from '@/lib/analytics/tracker';
import { guardApiRequest } from '@/lib/security/apiGuard';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-analytics',
    maxRequests: 60,
    windowSeconds: 60,
  });

  if (errorResponse) {
    return errorResponse;
  }

  try {
    await requireAdminPermission('analytics.view');

    const searchParams = req.nextUrl.searchParams;
    const rangeParam = searchParams.get('range') || '30d';

    let rangeDays = 30;
    if (rangeParam === '7d') rangeDays = 7;
    else if (rangeParam === '90d') rangeDays = 90;
    else if (rangeParam === 'all') rangeDays = 365;

    const summary = await getAnalyticsSummary(rangeDays);

    return NextResponse.json({
      success: true,
      range: rangeParam,
      rangeDays,
      ...summary,
    });
  } catch (err: any) {
    const status = err?.statusCode === 401 || err?.statusCode === 403 ? err.statusCode : (err?.statusCode || 500);
    if (status !== 401 && status !== 403) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_ANALYTICS_REQUEST_FAILED',
        message: 'The Admin analytics endpoint failed unexpectedly.',
        route: '/api/admin/analytics',
        requestId,
      });
    }
    return NextResponse.json(
      { error: status === 401 || status === 403 ? (err.message || 'Access denied.') : 'Unable to load analytics.' },
      { status }
    );
  }
}
