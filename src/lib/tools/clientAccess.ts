/**
 * DocuNexa — Client-Side Tool Execution Guard
 *
 * Verifies access and consumes one server-authorized daily run before document
 * processing begins. Run allowances are per tool, per actor, and reset at 00:00 UTC.
 */
import type { ToolDailyQuotaView } from './toolUsagePolicy';

export interface ToolAccessVerificationResult {
  allowed: boolean;
  code?: string;
  error?: string;
  toolId?: string;
  dailyQuota?: ToolDailyQuotaView;
}

export async function assertToolExecutionAccess(
  toolIdOrSlug: string
): Promise<ToolAccessVerificationResult> {
  const normalized = (toolIdOrSlug || '').toLowerCase().trim();
  if (!normalized) return { allowed: true };

  try {
    const res = await fetch(`/api/tools/${encodeURIComponent(normalized)}/verify-access`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
    });
    const data = await res.json();

    if (!res.ok || !data.allowed) {
      if (data.dailyQuota && typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('docunexa-tool-usage-updated', { detail: { toolId: normalized } }));
      }
      return {
        allowed: false,
        code: data.code || (res.status === 429 ? 'TOOL_DAILY_LIMIT_REACHED' : 'SIGNUP_REQUIRED'),
        error: data.error || 'Tool access or daily usage could not be verified.',
        toolId: normalized,
        dailyQuota: data.dailyQuota,
      };
    }

    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('docunexa-tool-usage-updated', { detail: { toolId: normalized } }));
    }

    return {
      allowed: true,
      toolId: normalized,
      dailyQuota: data.dailyQuota,
    };
  } catch {
    return {
      allowed: false,
      code: 'VERIFICATION_FAILED',
      error: 'Unable to verify tool access and daily allowance. Your document was not processed. Please refresh and try again.',
      toolId: normalized,
    };
  }
}
