import { createServerSupabaseClient, createAdminSupabaseClient } from '@/lib/supabase/server';
import { getToolBySlug } from '@/config/tools';
import { getClientIp, hashClientIdentifier, isRateLimited, readInMemoryRateLimitBucket } from '@/lib/security/rateLimit';
import { getToolDailyRunLimit, getToolWorkloadClass, ToolQuotaTier } from './toolUsagePolicy';

export interface ToolDailyQuota {
  available: boolean;
  toolId: string;
  tier: ToolQuotaTier;
  workload: string;
  limit: number;
  used: number | null;
  remaining: number | null;
  resetAt: string;
}

export interface ToolDailyQuotaDecision {
  allowed: boolean;
  quota: ToolDailyQuota;
  code?: 'TOOL_DAILY_LIMIT_REACHED' | 'TOOL_QUOTA_UNAVAILABLE' | 'TOOL_QUOTA_NOT_CONFIGURED';
  error?: string;
}

function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10);
}

export function secondsUntilUtcMidnight(now: Date = new Date()): number {
  const nextDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((nextDay - now.getTime()) / 1000));
}

function resolveQuotaTier(profile: {
  plan?: string | null;
  subscription_expires_at?: string | null;
  is_lifetime_ad_free?: boolean | null;
} | null, now: Date): ToolQuotaTier {
  if (!profile) return 'free';
  if (profile.is_lifetime_ad_free === true || profile.plan === 'ad_free') return 'lifetime';

  const expiresAt = profile.subscription_expires_at
    ? new Date(profile.subscription_expires_at).getTime()
    : 0;
  const active = Number.isFinite(expiresAt) && expiresAt > now.getTime();
  if (!active) return 'free';

  if (profile.plan === 'weekly_pro' || profile.plan === 'monthly_pro' || profile.plan === 'yearly_pro') {
    return 'pro';
  }
  if (['weekly', 'monthly', 'yearly'].includes(profile.plan || '')) return 'standard';
  return 'free';
}

async function resolveQuotaContext(req: Request, toolIdOrSlug: string, now: Date) {
  const toolId = (toolIdOrSlug || '').trim().toLowerCase();
  const tool = getToolBySlug(toolId);
  const workload = getToolWorkloadClass(toolId);
  if (!tool || tool.isHidden || !workload) {
    return { error: 'Daily usage limits are not configured for this tool.', code: 'TOOL_QUOTA_NOT_CONFIGURED' as const };
  }

  let userId: string | null = null;
  let profile: { plan?: string | null; subscription_expires_at?: string | null; is_lifetime_ad_free?: boolean | null } | null = null;

  try {
    const supabase = await createServerSupabaseClient();
    const { data: authData, error: authError } = await supabase.auth.getUser();
    if (!authError && authData?.user) {
      userId = authData.user.id;
      const { data, error } = await supabase
        .from('profiles')
        .select('plan, subscription_expires_at, is_lifetime_ad_free')
        .eq('id', userId)
        .maybeSingle();
      if (error) {
        return { error: 'Your subscription could not be verified. Please retry when account services are available.', code: 'TOOL_QUOTA_UNAVAILABLE' as const };
      }
      profile = data || { plan: 'free' };
    }
  } catch {
    // Public tools can be used without signing in. Such requests use the trusted-IP free allowance.
  }

  const tier = resolveQuotaTier(profile, now);
  const limit = getToolDailyRunLimit(toolId, tier);
  const date = utcDay(now);
  const actor = userId ? 'user:' + userId : 'ip:' + getClientIp(req);
  const actorHash = hashClientIdentifier(actor, 'tool-daily:' + toolId + ':' + date);
  const key = 'dnx-tool-day:' + date + ':' + toolId + ':' + actorHash;
  return {
    toolId,
    tier,
    workload,
    limit,
    key,
    resetSeconds: secondsUntilUtcMidnight(now),
    resetAt: new Date(now.getTime() + secondsUntilUtcMidnight(now) * 1000).toISOString(),
  };
}

async function readUsageSnapshot(key: string): Promise<{ used: number; resetAt: string } | null> {
  if (process.env.DOCUNEXA_TEST_ENV === 'true') {
    const bucket = readInMemoryRateLimitBucket(key);
    return bucket ? { used: bucket.count, resetAt: new Date(bucket.resetAt).toISOString() } : { used: 0, resetAt: '' };
  }

  try {
    const admin = createAdminSupabaseClient();
    const { data, error } = await (admin as any)
      .from('rate_limits')
      .select('count, reset_at')
      .eq('key', key)
      .maybeSingle();
    if (error) return null;
    if (!data) return { used: 0, resetAt: '' };
    return {
      used: Math.max(0, Number(data.count) || 0),
      resetAt: typeof data.reset_at === 'string' ? data.reset_at : '',
    };
  } catch {
    return null;
  }
}

/** Read-only snapshot for the tool workspace quota display. */
export async function getToolDailyQuotaSnapshot(
  req: Request,
  toolId: string,
  now: Date = new Date()
): Promise<ToolDailyQuota | null> {
  const context = await resolveQuotaContext(req, toolId, now);
  if ('error' in context) return null;
  const snapshot = await readUsageSnapshot(context.key);
  if (!snapshot) {
    return {
      available: false,
      toolId: context.toolId,
      tier: context.tier,
      workload: context.workload,
      limit: context.limit,
      used: null,
      remaining: null,
      resetAt: context.resetAt,
    };
  }
  const used = Math.min(context.limit, snapshot.used);
  return {
    available: true,
    toolId: context.toolId,
    tier: context.tier,
    workload: context.workload,
    limit: context.limit,
    used,
    remaining: Math.max(0, context.limit - used),
    resetAt: snapshot.resetAt || context.resetAt,
  };
}

/**
 * Counts one accepted tool run. Counts an attempted run once the server grants
 * permission to begin processing; retries after a failed processing attempt are
 * counted as additional starts. This is a run quota, not an AI-token quota.
 */
export async function consumeToolDailyQuota(
  req: Request,
  toolId: string,
  now: Date = new Date()
): Promise<ToolDailyQuotaDecision> {
  const context = await resolveQuotaContext(req, toolId, now);
  if ('error' in context) {
    return {
      allowed: false,
      code: context.code,
      error: context.error,
      quota: {
        available: false,
        toolId: toolId.trim().toLowerCase(),
        tier: 'free',
        workload: 'unconfigured',
        limit: 0,
        used: null,
        remaining: null,
        resetAt: new Date(now.getTime() + secondsUntilUtcMidnight(now) * 1000).toISOString(),
      },
    };
  }

  const result = await isRateLimited(context.key, context.limit, context.resetSeconds, {
    failClosedOnUnavailable: true,
  });

  if (result.serviceUnavailable) {
    return {
      allowed: false,
      code: 'TOOL_QUOTA_UNAVAILABLE',
      error: 'Daily usage verification is temporarily unavailable. Your document was not processed. Please retry shortly.',
      quota: {
        available: false,
        toolId: context.toolId,
        tier: context.tier,
        workload: context.workload,
        limit: context.limit,
        used: null,
        remaining: null,
        resetAt: context.resetAt,
      },
    };
  }

  if (result.limited) {
    const snapshot = await readUsageSnapshot(context.key);
    const used = Math.min(context.limit, snapshot?.used ?? context.limit);
    return {
      allowed: false,
      code: 'TOOL_DAILY_LIMIT_REACHED',
      error: `You have reached today's limit of ${context.limit} runs for this tool. Your allowance resets at 00:00 UTC.`,
      quota: {
        available: true,
        toolId: context.toolId,
        tier: context.tier,
        workload: context.workload,
        limit: context.limit,
        used,
        remaining: 0,
        resetAt: snapshot?.resetAt || context.resetAt,
      },
    };
  }

  const snapshot = await readUsageSnapshot(context.key);
  const used = snapshot ? Math.min(context.limit, snapshot.used) : null;
  return {
    allowed: true,
    quota: {
      available: Boolean(snapshot),
      toolId: context.toolId,
      tier: context.tier,
      workload: context.workload,
      limit: context.limit,
      used,
      remaining: used === null ? result.remaining : Math.max(0, context.limit - used),
      resetAt: snapshot?.resetAt || context.resetAt,
    },
  };
}
