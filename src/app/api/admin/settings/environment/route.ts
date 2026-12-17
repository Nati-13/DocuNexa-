import { NextRequest } from 'next/server';
import { requireAdminPermission } from '@/lib/admin/auth';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-environment-inspection',
    maxRequests: 30,
    windowSeconds: 60,
    failClosedOnUnavailable: true,
  });
  if (errorResponse) return errorResponse;

  try {
    await requireAdminPermission('settings.environment.view');

    const supabasePublicKey = Boolean(
      process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    );
    const supabaseServerSecret = Boolean(
      process.env.SUPABASE_SECRET_KEY ||
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    const checks = [
      {
        id: 'supabase-url',
        name: 'NEXT_PUBLIC_SUPABASE_URL',
        scope: 'Client & server',
        required: true,
        configured: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL),
        security: 'Public project endpoint',
      },
      {
        id: 'supabase-publishable-key',
        name: 'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY / NEXT_PUBLIC_SUPABASE_ANON_KEY',
        scope: 'Client-safe',
        required: true,
        configured: supabasePublicKey,
        security: 'Public publishable key; RLS must enforce data access',
      },
      {
        id: 'supabase-server-secret',
        name: 'SUPABASE_SECRET_KEY / SUPABASE_SERVICE_ROLE_KEY',
        scope: 'Server-only',
        required: true,
        configured: supabaseServerSecret,
        security: 'Privileged key; never add a NEXT_PUBLIC_ prefix',
      },
      {
        id: 'bybit-api-key',
        name: 'BYBIT_API_KEY',
        scope: 'Server-only',
        required: true,
        configured: Boolean(process.env.BYBIT_API_KEY),
        security: 'Payment-provider credential; never browser-exposed',
      },
      {
        id: 'bybit-api-secret',
        name: 'BYBIT_API_SECRET',
        scope: 'Server-only',
        required: true,
        configured: Boolean(process.env.BYBIT_API_SECRET),
        security: 'Payment-provider secret; never browser-exposed',
      },
      {
        id: 'bybit-deposit-address',
        name: 'BYBIT_USDT_POLYGON_ADDRESS',
        scope: 'Server-authoritative',
        required: true,
        configured: Boolean(process.env.BYBIT_USDT_POLYGON_ADDRESS),
        security: 'Configured Polygon receiving address',
      },
      {
        id: 'bybit-uid',
        name: 'BYBIT_UID',
        scope: 'Server-only',
        required: false,
        configured: Boolean(process.env.BYBIT_UID),
        security: 'Optional account identity cross-check setting',
      },
    ];

    const publicPrivilegedKeys = [
      'NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY',
      'NEXT_PUBLIC_SUPABASE_SECRET_KEY',
      'NEXT_PUBLIC_SUPABASE_ADMIN_KEY',
    ].filter((name) => Boolean(process.env[name]));

    return secureJsonResponse({
      success: true,
      environment: process.env.VERCEL_ENV || process.env.NODE_ENV || 'unknown',
      checkedAt: new Date().toISOString(),
      checks,
      publicPrivilegedKeys,
    }, {
      status: 200,
      headers: { 'Cache-Control': 'no-store, max-age=0' },
    }, requestId);
  } catch (err: any) {
    const status = err?.statusCode === 401 || err?.statusCode === 403 ? err.statusCode : 500;
    if (status === 500) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_ENVIRONMENT_INSPECTION_FAILED',
        message: 'The Admin runtime environment inspection failed unexpectedly.',
        route: '/api/admin/settings/environment',
        requestId,
        details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
      });
    }
    return secureJsonResponse({
      success: false,
      error: status === 500 ? 'Unable to inspect runtime environment configuration.' : (err.message || 'Access denied.'),
    }, { status }, requestId);
  }
}
