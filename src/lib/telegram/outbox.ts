/**
 * DocuNexa 2.0 — Telegram Outbox Queue & Worker Engine
 * Handles durable queuing, leasing with fencing tokens, and delivery finalization.
 */

import { createAdminSupabaseClient } from '@/lib/supabase/server';
import {
  sendTelegramMessage,
  copyTelegramMessage,
  verifyTelegramBotIdentity,
  assertTelegramEnvironmentMatch,
  sanitizeTelegramError,
} from './bot';
import {
  extractSupabaseProjectRef,
  PRODUCTION_SUPABASE_PROJECT_REF,
  STAGING_SUPABASE_PROJECT_REF,
} from '@/lib/supabase/envGuard';

export { sanitizeTelegramError };

export interface EnqueueTelegramOutboxParams {
  idempotencyKey: string;
  chatId: number | string;
  actionType: 'send_message' | 'copy_message' | string;
  payload: Record<string, any>;
  updateId?: string | number | null;
  ticketId?: string | null;
}

export interface EnqueueTelegramOutboxResult {
  success: boolean;
  outboxId?: string;
  deduplicated?: boolean;
  error?: string;
}

export interface ProcessOutboxOptions {
  batchSize?: number;
  leaseSeconds?: number;
  maxExecutionTimeMs?: number;
}

export interface OutboxProcessSummary {
  leased: number;
  sent: number;
  failed: number;
  deadLettered: number;
  skipped: number;
  uncertainDeliveries?: number;
  workerError?: string | null;
  details: Array<{
    id: string;
    chatId: number;
    actionType: string;
    status: 'sent' | 'failed' | 'dead_letter' | 'uncertain';
    error?: string;
  }>;
}

/**
 * Enqueues an outbound Telegram message durably into public.telegram_outbox.
 * Idempotency is enforced by the unique idempotency_key constraint.
 */
export async function enqueueTelegramOutboxMessage(
  params: EnqueueTelegramOutboxParams
): Promise<EnqueueTelegramOutboxResult> {
  const cleanKey = String(params.idempotencyKey || '').trim();
  if (!cleanKey) {
    return { success: false, error: 'idempotencyKey is required for outbox queuing.' };
  }

  const numericChatId = Number(params.chatId);
  if (!numericChatId || Number.isNaN(numericChatId)) {
    return { success: false, error: 'Valid numeric chatId is required.' };
  }

  try {
    const admin = createAdminSupabaseClient();
    const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
    const projectRef = extractSupabaseProjectRef(rawUrl) || 'unknown';
    const isProd = projectRef === PRODUCTION_SUPABASE_PROJECT_REF;
    const originMeta = {
      project_ref: projectRef,
      environment: isProd ? 'production' : 'staging',
      bot_username: isProd ? 'docunexa_bot' : 'DocuNexa_Staging_Support_bot',
      enqueued_at: new Date().toISOString(),
    };

    const insertPayload: any = {
      idempotency_key: cleanKey,
      chat_id: numericChatId,
      action_type: params.actionType || 'send_message',
      payload: {
        ...(params.payload || {}),
        _origin: originMeta,
      },
      update_id: params.updateId ? String(params.updateId) : null,
      ticket_id: params.ticketId || null,
      status: 'pending',
    };

    const { data, error } = await admin
      .from('telegram_outbox')
      .insert(insertPayload)
      .select('id')
      .single();

    if (error) {
      // Postgres error 23505: Unique constraint violation (duplicate webhook or replay)
      if (error.code === '23505') {
        const { data: existing } = await admin
          .from('telegram_outbox')
          .select('id')
          .eq('idempotency_key', cleanKey)
          .maybeSingle();

        return {
          success: true,
          outboxId: existing?.id,
          deduplicated: true,
        };
      }
      return { success: false, error: error.message };
    }

    return {
      success: true,
      outboxId: data?.id,
      deduplicated: false,
    };
  } catch (err: any) {
    return {
      success: false,
      error: sanitizeTelegramError(err?.message || 'Error enqueuing outbox message.'),
    };
  }
}

/**
 * Leases and processes a batch of outbound Telegram messages.
 * Uses atomic leasing with delivery fencing tokens to protect against concurrent worker collisions.
 */
export async function processTelegramOutboxBatch(
  options?: ProcessOutboxOptions
): Promise<OutboxProcessSummary> {
  const startTime = Date.now();
  const maxExecutionTimeMs = options?.maxExecutionTimeMs ?? 20_000;
  const batchSize = Math.min(Math.max(options?.batchSize ?? 10, 1), 100);
  const leaseSeconds = Math.min(Math.max(options?.leaseSeconds ?? 30, 5), 300);

  const summary: OutboxProcessSummary = {
    leased: 0,
    sent: 0,
    failed: 0,
    deadLettered: 0,
    skipped: 0,
    uncertainDeliveries: 0,
    workerError: null,
    details: [],
  };

  try {
    const admin = createAdminSupabaseClient();
    if (!admin || typeof (admin as any).rpc !== 'function') {
      summary.workerError = 'Database client not available.';
      return summary;
    }

    // Security Gate 1 & 2: Verify active Bot Identity and Environment Pairing at runtime
    const botIdentityRes = await verifyTelegramBotIdentity();
    if (!botIdentityRes.ok || !botIdentityRes.identity) {
      const err = sanitizeTelegramError(botIdentityRes.error || 'Failed to verify Telegram bot identity');
      console.error('[outbox] Environment guard failed:', err);
      summary.workerError = err;
      return summary;
    }

    const envMatch = assertTelegramEnvironmentMatch(botIdentityRes.identity.username);
    if (!envMatch.valid) {
      const err = sanitizeTelegramError(envMatch.error || 'Telegram environment mismatch');
      console.error('[outbox] Environment guard failed:', err);
      summary.workerError = err;
      return summary;
    }

    const { data: leasedBatch, error: leaseErr } = await admin.rpc('lease_telegram_outbox_batch', {
      p_batch_size: batchSize,
      p_lease_seconds: leaseSeconds,
    });

    if (leaseErr) {
      const msg = sanitizeTelegramError(leaseErr.message);
      console.error('[outbox] Lease error:', msg);
      summary.workerError = `Failed to lease outbox batch: ${msg}`;
      return summary;
    }

    if (!leasedBatch || !Array.isArray(leasedBatch) || leasedBatch.length === 0) {
      return summary;
    }

    summary.leased = leasedBatch.length;

    for (const item of leasedBatch) {
      // Check execution timeout to prevent serverless function termination mid-lease
      if (Date.now() - startTime > maxExecutionTimeMs) {
        summary.skipped++;
        continue;
      }

      const outboxId = item.id;
      const chatId = Number(item.chat_id);
      const actionType = item.action_type;
      const fencingToken = item.delivery_fencing_token;
      const payload = (typeof item.payload === 'string' ? JSON.parse(item.payload) : item.payload) || {};
      const origin = payload._origin;

      // Security Gate 3: Quarantine legacy unstamped messages without verifiable origin metadata
      if (!origin || typeof origin !== 'object' || !origin.project_ref) {
        const quarantineErr = 'Quarantined: legacy outbox message lacks verifiable environment origin metadata';
        await admin.rpc('finalize_telegram_outbox_delivery', {
          p_outbox_id: outboxId,
          p_delivery_token: fencingToken,
          p_status: 'dead_letter',
          p_last_error: quarantineErr,
          p_retry_delay_seconds: 0,
        });
        summary.deadLettered++;
        summary.details.push({
          id: outboxId,
          chatId,
          actionType,
          status: 'dead_letter',
          error: quarantineErr,
        });
        continue;
      }

      // Security Gate 4: Quarantine cross-environment contamination
      if (origin.project_ref !== envMatch.projectRef || origin.environment !== envMatch.environment) {
        const mismatchErr = `Quarantined: message origin (${origin.project_ref}) does not match active environment (${envMatch.projectRef})`;
        await admin.rpc('finalize_telegram_outbox_delivery', {
          p_outbox_id: outboxId,
          p_delivery_token: fencingToken,
          p_status: 'dead_letter',
          p_last_error: mismatchErr,
          p_retry_delay_seconds: 0,
        });
        summary.deadLettered++;
        summary.details.push({
          id: outboxId,
          chatId,
          actionType,
          status: 'dead_letter',
          error: mismatchErr,
        });
        continue;
      }

      // Clean payload: strip _origin metadata before passing to Telegram API
      const cleanPayload = { ...payload };
      delete cleanPayload._origin;

      let sendOk = false;
      let rawError = '';
      let isRateLimit = false;
      let retryDelaySeconds = 30;

      try {
        if (actionType === 'send_message') {
          const text = cleanPayload.text || '';
          const opts = {
            reply_to_message_id: cleanPayload.reply_to_message_id,
            parse_mode: cleanPayload.parse_mode ?? 'HTML',
            reply_markup: cleanPayload.reply_markup,
            disable_web_page_preview: cleanPayload.disable_web_page_preview,
          };
          const res = await sendTelegramMessage(chatId, text, opts);
          sendOk = res.ok;
          if (!sendOk) {
            rawError = res.description || 'Failed to deliver Telegram message';
            if (res.errorCode === 429 || /too many requests/i.test(rawError)) {
              isRateLimit = true;
              retryDelaySeconds = 60;
            }
          }
        } else if (actionType === 'copy_message') {
          const fromChatId = cleanPayload.from_chat_id;
          const messageId = cleanPayload.message_id;
          const opts = {
            reply_to_message_id: cleanPayload.reply_to_message_id,
          };
          const res = await copyTelegramMessage(chatId, fromChatId, messageId, opts);
          sendOk = res.ok;
          if (!sendOk) {
            rawError = res.description || 'Failed to copy Telegram message';
          }
        } else {
          rawError = `Unsupported outbox action_type: ${actionType}`;
        }
      } catch (dispatchErr: any) {
        sendOk = false;
        rawError = dispatchErr?.message || 'Unexpected dispatcher error';
      }

      if (sendOk) {
        let finErr: any = null;
        let recoverySucceeded = false;
        const maxFinalizeAttempts = 3;

        for (let attempt = 1; attempt <= maxFinalizeAttempts; attempt++) {
          const { error } = await admin.rpc('finalize_telegram_outbox_delivery', {
            p_outbox_id: outboxId,
            p_delivery_token: fencingToken,
            p_status: 'sent',
            p_last_error: null,
            p_retry_delay_seconds: 30,
          });

          if (!error) {
            finErr = null;
            recoverySucceeded = attempt > 1;
            break;
          }
          finErr = error;
          if (attempt < maxFinalizeAttempts) {
            await new Promise((r) => setTimeout(r, 100 * attempt));
          }
        }

        if (!finErr) {
          summary.sent++;
          summary.details.push({ id: outboxId, chatId, actionType, status: 'sent' });
          if (recoverySucceeded) {
            console.warn(`[outbox] Finalization recovered on retry for outbox ID ${outboxId}`);
          }
        } else {
          const sanitizedMsg = sanitizeTelegramError(finErr.message);
          const errorMsg = `CRITICAL: Telegram dispatch succeeded for outbox ID ${outboxId}, but database finalization failed after ${maxFinalizeAttempts} attempts: ${sanitizedMsg}`;
          console.error('[outbox]', errorMsg);

          summary.uncertainDeliveries = (summary.uncertainDeliveries || 0) + 1;
          summary.failed++;
          summary.workerError = summary.workerError
            ? `${summary.workerError} | ${errorMsg}`
            : errorMsg;
          summary.details.push({
            id: outboxId,
            chatId,
            actionType,
            status: 'uncertain',
            error: errorMsg,
          });
        }
      } else {
        const sanitizedErr = sanitizeTelegramError(rawError);

        // Check for permanent rejections (e.g. user blocked bot, chat not found)
        const isPermanent =
          /blocked by the user/i.test(sanitizedErr) ||
          /chat not found/i.test(sanitizedErr) ||
          /user is deactivated/i.test(sanitizedErr) ||
          /chat was deleted/i.test(sanitizedErr);

        const targetStatus: 'dead_letter' | 'failed' = isPermanent ? 'dead_letter' : 'failed';

        const { data: finData, error: finErr } = await admin.rpc('finalize_telegram_outbox_delivery', {
          p_outbox_id: outboxId,
          p_delivery_token: fencingToken,
          p_status: targetStatus,
          p_last_error: sanitizedErr,
          p_retry_delay_seconds: isRateLimit ? 60 : retryDelaySeconds,
        });

        const finPayload = finData as Record<string, any> | null;
        if (finPayload?.status === 'dead_letter' || targetStatus === 'dead_letter') {
          summary.deadLettered++;
          summary.details.push({
            id: outboxId,
            chatId,
            actionType,
            status: 'dead_letter',
            error: sanitizedErr,
          });
        } else {
          summary.failed++;
          summary.details.push({
            id: outboxId,
            chatId,
            actionType,
            status: 'failed',
            error: sanitizedErr,
          });
        }
      }
    }
  } catch (err: any) {
    const msg = sanitizeTelegramError(err?.message || 'Outbox batch unexpected error');
    console.error('[outbox] Batch processing unexpected error:', msg);
    summary.workerError = msg;
  }

  return summary;
}
