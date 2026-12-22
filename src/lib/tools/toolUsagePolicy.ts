import { getPublicTools } from '@/config/tools';

export type ToolWorkloadClass = 'light' | 'standard' | 'conversion' | 'heavy';
export type ToolQuotaTier = 'free' | 'standard' | 'pro' | 'lifetime';

export interface ToolDailyQuotaView {
  available: boolean;
  toolId: string;
  tier: ToolQuotaTier | null;
  workload: string;
  limit: number;
  used: number | null;
  remaining: number | null;
  resetAt: string;
  message?: string;
}


export const DAILY_TOOL_RUN_LIMITS: Record<ToolQuotaTier, Record<ToolWorkloadClass, number>> = {
  free: { light: 15, standard: 5, conversion: 3, heavy: 1 },
  standard: { light: 60, standard: 25, conversion: 15, heavy: 8 },
  pro: { light: 120, standard: 60, conversion: 30, heavy: 15 },
  lifetime: { light: 60, standard: 25, conversion: 15, heavy: 8 },
};

const TOOL_WORKLOAD_CLASS: Record<string, ToolWorkloadClass> = {
  'pdf-unit-cutter': 'standard',
  'split-pdf': 'standard',
  'merge-pdf': 'standard',
  'remove-pages': 'standard',
  'extract-pages': 'standard',
  'organize-pdf': 'standard',
  'scan-to-pdf': 'conversion',
  'compress-pdf': 'standard',
  'repair-pdf': 'standard',
  'ocr-pdf': 'heavy',
  'jpg-to-pdf': 'conversion',
  'word-to-pdf': 'conversion',
  'powerpoint-to-pdf': 'conversion',
  'excel-to-pdf': 'conversion',
  'html-to-pdf': 'conversion',
  'pdf-to-jpg': 'heavy',
  'pdf-to-word': 'conversion',
  'pdf-to-powerpoint': 'conversion',
  'pdf-to-excel': 'conversion',
  'pdf-to-pdfa': 'conversion',
  'rotate-pdf': 'standard',
  'add-page-numbers': 'standard',
  'add-watermark': 'standard',
  'crop-pdf': 'standard',
  'edit-pdf': 'standard',
  'pdf-forms': 'standard',
  'protect-pdf': 'standard',
  'unlock-pdf': 'standard',
  'sign-pdf': 'standard',
  'compare-pdf': 'heavy',
  'ai-summarizer': 'standard',
  'translate-pdf': 'standard',
  'pdf-to-markdown': 'standard',
  'batch-pdf-processing': 'heavy',
  'ai-pdf-translator': 'standard',
  'ai-humanizer': 'light',
  'ai-writing-detector': 'light',
  'chat-with-pdf': 'standard',
  'secure-pdf-redaction': 'heavy',
  'pdf-metadata-editor': 'standard',
  'flatten-pdf': 'standard',
  'pdf-accessibility-checker': 'standard',
  'extract-images-from-pdf': 'heavy',
};


/**
 * Supabase Auth returns AuthSessionMissingError when a visitor is a legitimate
 * anonymous guest. Treat only that specific condition as guest access; timeouts,
 * configuration errors, and other auth failures must not downgrade an account
 * to an IP-based Free quota.
 */
export function isMissingSupabaseSessionError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const candidate = error as { name?: unknown; code?: unknown; message?: unknown };
  if (candidate.name === 'AuthSessionMissingError' || candidate.code === 'AuthSessionMissingError') {
    return true;
  }
  return typeof candidate.message === 'string' && /^auth session missing!?$/i.test(candidate.message.trim());
}

export function secondsUntilUtcMidnight(now: Date = new Date()): number {
  const nextDay = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((nextDay - now.getTime()) / 1000));
}

export function resolveQuotaTier(profile: {
  plan?: string | null;
  subscription_expires_at?: string | null;
  is_lifetime_ad_free?: boolean | null;
} | null, now: Date = new Date()): ToolQuotaTier {
  if (!profile) return 'free';

  const expiresAt = profile.subscription_expires_at
    ? new Date(profile.subscription_expires_at).getTime()
    : 0;
  const active = Number.isFinite(expiresAt) && expiresAt > now.getTime();
  const isProPlan = profile.plan === 'weekly_pro' || profile.plan === 'monthly_pro' || profile.plan === 'yearly_pro';

  // An active paid Pro upgrade takes precedence over a grandfathered lifetime
  // ad-free flag. When Pro expires, the permanent lifetime entitlement resumes.
  if (active && isProPlan) return 'pro';
  if (profile.is_lifetime_ad_free === true || profile.plan === 'ad_free') return 'lifetime';
  if (!active) return 'free';
  if (['weekly', 'monthly', 'yearly'].includes(profile.plan || '')) return 'standard';
  return 'free';
}

export function getToolWorkloadClass(toolId: string): ToolWorkloadClass | null {
  return TOOL_WORKLOAD_CLASS[toolId] || null;
}

export function getToolDailyRunLimit(toolId: string, tier: ToolQuotaTier): number {
  const workload = getToolWorkloadClass(toolId);
  if (!workload) return 0;
  return DAILY_TOOL_RUN_LIMITS[tier][workload];
}

export function getDailyRunLimitSummary(tier: ToolQuotaTier): string {
  const limits = DAILY_TOOL_RUN_LIMITS[tier];
  const perDay = (count: number) => `${count} run${count === 1 ? '' : 's'}/day`;
  return `Per-tool daily run limits — Light text: ${perDay(limits.light)} · Standard PDF: ${perDay(limits.standard)} · Conversions: ${perDay(limits.conversion)} · Resource-intensive: ${perDay(limits.heavy)} (each tool has its own allowance; resets at 00:00 UTC)`;
}

export function getToolQuotaPolicyCoverage(): { publicTools: number; missing: string[]; extra: string[] } {
  const publicIds = getPublicTools().map((tool) => tool.id);
  const missing = publicIds.filter((id) => !TOOL_WORKLOAD_CLASS[id]);
  const extra = Object.keys(TOOL_WORKLOAD_CLASS).filter((id) => !publicIds.includes(id));
  return { publicTools: publicIds.length, missing, extra };
}
