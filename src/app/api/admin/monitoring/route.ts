import { NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-monitoring-get',
    maxRequests: 60,
    windowSeconds: 60,
    failClosedOnUnavailable: true,
  });
  if (errorResponse) return errorResponse;

  try {
    const { profile } = await requireAdmin();
    const admin = createAdminSupabaseClient() as any;
    const startedAt = Date.now();

    const { error: databaseError } = await admin
      .from('profiles')
      .select('id')
      .limit(1);

    const responseMs = Math.max(0, Date.now() - startedAt);
    const heartbeatStatus = databaseError ? 'degraded' : 'healthy';
    const now = new Date().toISOString();

    const { error: heartbeatError } = await admin.from('system_heartbeats').upsert({
      component: 'admin-console',
      status: heartbeatStatus,
      checked_at: now,
      response_ms: responseMs,
      environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'unknown',
      deployment_id: process.env.VERCEL_DEPLOYMENT_ID || null,
      details: databaseError ? { databaseCode: databaseError.code || 'DATABASE_CHECK_FAILED' } : {},
    }, { onConflict: 'component' });

    if (databaseError || heartbeatError) {
      await recordSystemError({
        source: 'database',
        severity: 'critical',
        code: 'ADMIN_HEARTBEAT_DATABASE_CHECK_FAILED',
        message: 'The Admin heartbeat could not complete a database health check.',
        route: '/api/admin/monitoring',
        requestId,
        userId: profile.id,
        details: { databaseCode: databaseError?.code || heartbeatError?.code || 'UNKNOWN' },
      });
    }

    const [{ data: heartbeat, error: heartbeatReadError }, { data: errors, error: errorReadError }] = await Promise.all([
      admin.from('system_heartbeats')
        .select('component, status, checked_at, response_ms, environment, deployment_id, details')
        .eq('component', 'admin-console')
        .maybeSingle(),
      admin.from('system_error_events')
        .select('id, source, severity, error_code, message, route, request_id, environment, occurrence_count, first_seen_at, last_seen_at, status, resolved_at')
        .order('last_seen_at', { ascending: false })
        .limit(100),
    ]);

    if (heartbeatReadError || errorReadError) {
      return secureJsonResponse({
        success: false,
        error: 'Monitoring data is not available. Verify that the monitoring migration is applied to this environment.',
        heartbeat: heartbeat || null,
        errors: [],
      }, { status: 503 }, requestId);
    }

    return secureJsonResponse({
      success: true,
      heartbeat: heartbeat || null,
      databaseStatus: databaseError ? 'degraded' : 'healthy',
      errors: errors || [],
    }, { status: 200, headers: { 'Cache-Control': 'no-store, max-age=0' } }, requestId);
  } catch (err: any) {
    const status = err.statusCode || 500;
    return secureJsonResponse({ success: false, error: 'Unable to load Admin monitoring.' }, { status }, requestId);
  }
}

export async function PATCH(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['PATCH'],
    maxBodyBytes: 4 * 1024,
    rateLimitAction: 'admin-monitoring-update',
    maxRequests: 30,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const { profile } = await requireAdmin();
    const body = await req.json().catch(() => ({}));
    const eventId = typeof body?.eventId === 'string' ? body.eventId : '';
    const status = body?.status;

    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(eventId) ||
        !['acknowledged', 'resolved', 'open'].includes(status)) {
      return secureJsonResponse({ success: false, error: 'Invalid monitoring update.' }, { status: 400 }, requestId);
    }

    const admin = createAdminSupabaseClient() as any;
    const now = new Date().toISOString();
    const { data, error } = await admin.from('system_error_events').update({
      status,
      resolved_at: status === 'resolved' ? now : null,
      resolved_by: status === 'resolved' ? profile.id : null,
    }).eq('id', eventId)
      .select('id, status, resolved_at')
      .maybeSingle();

    if (error || !data) {
      return secureJsonResponse({ success: false, error: 'Error event not found or could not be updated.' }, { status: 404 }, requestId);
    }

    return secureJsonResponse({ success: true, event: data }, { status: 200 }, requestId);
  } catch (err: any) {
    const status = err.statusCode || 500;
    return secureJsonResponse({ success: false, error: 'Unable to update monitoring event.' }, { status }, requestId);
  }
}
