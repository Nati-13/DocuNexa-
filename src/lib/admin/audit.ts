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
    | 'ip_access_rule_created'
    | 'ip_access_rule_disabled'
    | 'ip_access_mode_updated';
  targetUserId?: string | null;
  targetPaymentId?: string | null;
  targetCouponId?: string | null;
  metadata?: Record<string, any>;
  reason?: string | null;
}

/**
 * Sanitizes metadata to guarantee that no secret keys or credentials are ever recorded into audit logs.
 */
function sanitizeMetadata(metadata?: Record<string, any>): Json {
  if (!metadata || typeof metadata !== 'object') return {};

  const sanitized: Record<string, any> = {};
  const forbiddenPatterns = [/secret/i, /key/i, /password/i, /token/i, /credential/i, /auth/i];

  for (const [k, v] of Object.entries(metadata)) {
    const isSensitive = forbiddenPatterns.some((pattern) => pattern.test(k));
    if (isSensitive) {
      sanitized[k] = '[REDACTED]';
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      sanitized[k] = sanitizeMetadata(v);
    } else {
      sanitized[k] = v;
    }
  }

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
      reason: params.reason || null,
      created_at: new Date().toISOString(),
    });

    if (error) {
      console.error('[Admin Audit Log Error]:', error);
      return { success: false, error: error.message };
    }

    return { success: true };
  } catch (err: any) {
    console.error('[Admin Audit Log Error]:', err);
    return { success: false, error: err?.message || 'Failed to record administrative audit log' };
  }
}
