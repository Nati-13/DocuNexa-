import { NextRequest } from 'next/server';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';

export const dynamic = 'force-dynamic';

function verifyCronAuth(req: NextRequest): boolean {
  const secret = process.env.CRON_SECRET?.trim();
  if (!secret) return false;

  const authorization = req.headers.get('authorization');
  if (authorization) {
    const parts = authorization.split(' ');
    if (parts.length === 2 && parts[0].toLowerCase() === 'bearer' && parts[1] === secret) {
      return true;
    }
  }

  return req.headers.get('x-cron-secret') === secret;
}

function isMissingMigration(error: any): boolean {
  const code = String(error?.code || '');
  const message = String(error?.message || '');
  return code === '42P01' ||
    code === 'PGRST205' ||
    /ip_access_(rules|match_observations)|does not exist|schema cache/i.test(message);
}

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'cron-ip-access-retention',
    maxRequests: 5,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  if (!verifyCronAuth(req)) {
    const missingSecret = !process.env.CRON_SECRET?.trim();
    return secureJsonResponse(
      { error: missingSecret ? 'CRON_SECRET is not configured.' : 'Unauthorized.' },
      { status: missingSecret ? 500 : 401 },
      requestId,
    );
  }

  const admin = createAdminSupabaseClient() as any;
  const now = Date.now();
  const observationsCutoff = new Date(now - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const rulesCutoff = new Date(now - 90 * 24 * 60 * 60 * 1000).toISOString();

  let observationsDeleted = 0;
  let disabledRulesDeleted = 0;
  let expiredRulesDeleted = 0;

  try {
    const { data, error } = await admin
      .from('ip_access_match_observations')
      .delete()
      .lt('observation_day', observationsCutoff)
      .select('rule_id');
    if (error) {
      if (isMissingMigration(error)) {
        return secureJsonResponse({
          success: true,
          skipped: true,
          reason: 'IP access monitoring migration has not been applied.',
          retentionDays: { observations: 30, disabledRules: 90 },
        }, { status: 200 }, requestId);
      }
      throw error;
    }
    observationsDeleted = Array.isArray(data) ? data.length : 0;

    const [disabledResult, expiredResult] = await Promise.all([
      admin
        .from('ip_access_rules')
        .delete()
        .eq('enabled', false)
        .not('disabled_at', 'is', null)
        .lt('disabled_at', rulesCutoff)
        .select('id'),
      admin
        .from('ip_access_rules')
        .delete()
        .eq('enabled', true)
        .not('expires_at', 'is', null)
        .lt('expires_at', rulesCutoff)
        .select('id'),
    ]);

    if (disabledResult.error || expiredResult.error) {
      const error = disabledResult.error || expiredResult.error;
      if (isMissingMigration(error)) {
        return secureJsonResponse({
          success: true,
          skipped: true,
          reason: 'IP access monitoring migration has not been applied.',
          retentionDays: { observations: 30, disabledRules: 90 },
        }, { status: 200 }, requestId);
      }
      throw error;
    }

    disabledRulesDeleted = Array.isArray(disabledResult.data) ? disabledResult.data.length : 0;
    expiredRulesDeleted = Array.isArray(expiredResult.data) ? expiredResult.data.length : 0;

    return secureJsonResponse({
      success: true,
      timestamp: new Date().toISOString(),
      retentionDays: { observations: 30, disabledRules: 90 },
      deleted: {
        observations: observationsDeleted,
        disabledRules: disabledRulesDeleted,
        expiredRules: expiredRulesDeleted,
      },
    }, { status: 200 }, requestId);
  } catch {
    return secureJsonResponse(
      { error: 'IP access retention cleanup failed.' },
      { status: 503 },
      requestId,
    );
  }
}

export async function POST(req: NextRequest) {
  return GET(req);
}
