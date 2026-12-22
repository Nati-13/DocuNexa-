import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { Json } from '@/lib/supabase/types';

export interface AuditLogParams {
  adminUserId: string;
  action:
    | 'coupon_created'
    | 'coupon_updated'
    | 'coupon_deactivated'
    | 'coupon_reactivated'
    | 'coupon_deleted'
    | 'manual_grant_ad_free'
    | 'manual_revoke_ad_free'
    | 'payment_reviewed'
    | 'payment_manually_approved'
    | 'payment_manually_rejected'
    | 'user_suspended'
    | 'user_restored'
    | 'user_password_recovery_initiated'
    | 'account_unlocked_by_admin'
    | 'admin_password_changed'
    | 'tool_access_mode_updated'
    | 'support_ticket_submitted'
    | 'support_ticket_updated'
    | 'support_ticket_status_updated'
    | 'support_ticket_priority_updated'
    | 'support_ticket_assigned'
    | 'support_agent_reply_sent'
    | 'support_ticket_note_added'
    | 'ip_access_mode_updated'
    | 'ip_access_rule_created'
    | 'ip_access_rule_disabled'
    | 'sub_admin_created'
    | 'sub_admin_updated'
    | 'sub_admin_removed';
  targetUserId?: string | null;
  targetPaymentId?: string | null;
  targetCouponId?: string | null;
  metadata?: Record<string, any>;
  reason?: string | null;
}

/**
 * Keep raw credentials and direct contact identifiers out of durable audit metadata.
 * Recurse through arrays/objects because update payloads may nest user-supplied values.
 */
function redactAuditText(value: string): string {
  return value
    .replace(/[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}/g, '[REDACTED_EMAIL]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi, 'Bearer [REDACTED]')
    .replace(/\b(?:sb_secret_|sk_live_|sk_test_)[A-Za-z0-9_-]{8,}/g, '[REDACTED_CREDENTIAL]')
    .replace(/\beyJ[A-Za-z0-9_-]{16,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED_TOKEN]')
    .replace(/(password|secret|api[_-]?key|access[_-]?token)\s*[:=]\s*[^\s,;]+/gi, '$1=[REDACTED]')
    .slice(0, 1000);
}

function sanitizeAuditValue(value: unknown, depth: number, seen: WeakSet<object>): Json {
  if (typeof value === 'string') return redactAuditText(value);
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean' || value === null) return value;
  if (depth >= 8) return '[MAX_DEPTH]';

  if (Array.isArray(value)) {
    if (seen.has(value)) return '[CIRCULAR]';
    seen.add(value);
    const sanitized = value
      .slice(0, 100)
      .map((item) => sanitizeAuditValue(item, depth + 1, seen));
    seen.delete(value);
    return sanitized;
  }

  if (value && typeof value === 'object') {
    return sanitizeMetadata(value as Record<string, unknown>, depth, seen);
  }

  return null;
}

function sanitizeMetadata(
  metadata?: Record<string, unknown>,
  depth = 0,
  seen = new WeakSet<object>(),
): Json {
  if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) return {};
  if (depth >= 8) return '[MAX_DEPTH]';
  if (seen.has(metadata)) return '[CIRCULAR]';

  seen.add(metadata);
  const sanitized: Record<string, Json> = Object.create(null);
  const forbiddenPatterns = [/secret/i, /key/i, /password/i, /token/i, /credential/i, /auth/i];

  for (const [key, value] of Object.entries(metadata).slice(0, 100)) {
    const isSensitive = forbiddenPatterns.some((pattern) => pattern.test(key));
    const safeKey = redactAuditText(key).slice(0, 100) || '[empty-key]';
    sanitized[safeKey] = isSensitive ? '[REDACTED]' : sanitizeAuditValue(value, depth + 1, seen);
  }

  seen.delete(metadata);
  return sanitized as Json;
}
/**
 * Records an immutable administrative audit event into public.admin_audit_logs.
 * Returns { success: boolean; error?: string } to allow callers to verify durable persistence.
 */
export async function logAdminAction(params: AuditLogParams): Promise<{ success: boolean; error?: string }> {
  try {
    const admin = createAdminSupabaseClient();
    const cleanMeta = sanitizeMetadata(params.metadata);

    const { error } = await admin.from('admin_audit_logs').insert({
      admin_user_id: params.adminUserId,
      action: params.action,
      target_user_id: params.targetUserId || null,
      target_payment_id: params.targetPaymentId || null,
      target_coupon_id: params.targetCouponId || null,
      metadata: cleanMeta,
      reason: params.reason ? redactAuditText(params.reason) : null,
      created_at: new Date().toISOString(),
    });

    if (error) {
      const errorCode = typeof error.code === 'string' && /^[A-Z0-9_]{3,80}$/.test(error.code)
        ? error.code
        : 'AUDIT_INSERT_FAILED';
      console.error('[Admin Audit Log Error]:', errorCode);
      return { success: false, error: 'Administrative audit persistence is unavailable.' };
    }

    return { success: true };
  } catch {
    console.error('[Admin Audit Log Error]: unexpected persistence exception');
    return { success: false, error: 'Administrative audit persistence is unavailable.' };
  }
}
