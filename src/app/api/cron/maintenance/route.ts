import { NextRequest } from 'next/server';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { processTelegramOutboxBatch, type OutboxProcessSummary } from '@/lib/telegram/outbox';
import { sanitizeTelegramError } from '@/lib/telegram/bot';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import {
  processReceiptEmailOutboxBatch,
  type ReceiptEmailBatchSummary,
} from '@/lib/receipts/emailOutbox';
import {
  processReceiptIssuanceRecoveryBatch,
  type ReceiptIssuanceRecoverySummary,
} from '@/lib/receipts/serverIntegration';

export const dynamic = 'force-dynamic';

/**
 * Validates the cron caller authentication secret.
 * Strictly requires a dedicated CRON_SECRET.
 * ADMIN_SETUP_KEY is strictly forbidden as an authentication fallback.
 */
function verifyCronAuth(req: NextRequest): { authorized: boolean; reason?: string } {
  const cronSecret = process.env.CRON_SECRET?.trim();

  // Fail-closed: Dedicated CRON_SECRET is strictly required
  if (!cronSecret) {
    return {
      authorized: false,
      reason: 'CRON_SECRET is not configured on the server.',
    };
  }

  // 1. Check Authorization: Bearer <secret>
  const authHeader = req.headers.get('authorization');
  if (authHeader) {
    const parts = authHeader.split(' ');
    if (parts.length === 2 && parts[0].toLowerCase() === 'bearer') {
      if (parts[1] === cronSecret) {
        return { authorized: true };
      }
    }
  }

  // 2. Check x-cron-secret header (supported by Vercel Cron and monitoring runners)
  const xCronSecret = req.headers.get('x-cron-secret');
  if (xCronSecret && xCronSecret === cronSecret) {
    return { authorized: true };
  }

  return {
    authorized: false,
    reason: 'Unauthorized: Invalid or missing cron secret.',
  };
}

async function handleMaintenance(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET', 'POST'],
    rateLimitAction: 'cron-maintenance',
    maxRequests: 120, // Allows 1-2 per minute standard cron plus burst
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  const authResult = verifyCronAuth(req);
  if (!authResult.authorized) {
    const isUnconfigured = authResult.reason?.includes('not configured');
    return secureJsonResponse(
      { error: authResult.reason },
      { status: isUnconfigured ? 500 : 401 },
      requestId
    );
  }

  const startTime = Date.now();
  const nowIso = new Date().toISOString();

  let outboxSummary: OutboxProcessSummary = {
    leased: 0,
    sent: 0,
    failed: 0,
    deadLettered: 0,
    skipped: 0,
    workerError: null,
    details: [],
  };
  let paymentSummary: any = null;
  let challengesExpiredCount = 0;
  let receiptIssuanceSummary: ReceiptIssuanceRecoverySummary = {
    disabled: true,
    leased: 0,
    completed: 0,
    failed: 0,
    deadLettered: 0,
    workerError: null,
  };
  let receiptEmailSummary: ReceiptEmailBatchSummary = {
    disabled: true,
    leased: 0,
    accepted: 0,
    failed: 0,
    deadLettered: 0,
    skipped: 0,
    workerError: null,
  };

  let criticalFailure = false;
  const criticalErrors: string[] = [];

  const admin = createAdminSupabaseClient();

  // Task 1: Process Telegram Outbox Messages (Bounded execution)
  try {
    outboxSummary = await processTelegramOutboxBatch({
      batchSize: 20,
      leaseSeconds: 30,
      maxExecutionTimeMs: 15_000,
    });
    if (outboxSummary.workerError) {
      criticalFailure = true;
      criticalErrors.push(`Outbox worker error: ${outboxSummary.workerError}`);
    }
    if (outboxSummary.uncertainDeliveries && outboxSummary.uncertainDeliveries > 0) {
      criticalFailure = true;
      criticalErrors.push(`Outbox finalization failure: ${outboxSummary.uncertainDeliveries} delivered message(s) unconfirmed in database`);
    }
    if (outboxSummary.deadLettered > 0) {
      criticalFailure = true;
      criticalErrors.push(`Dead-letter alert: ${outboxSummary.deadLettered} permanent delivery failure(s) recorded`);
    }
  } catch (err: any) {
    criticalFailure = true;
    const msg = sanitizeTelegramError(err?.message || 'Outbox batch execution error');
    outboxSummary.workerError = msg;
    criticalErrors.push(`Outbox worker exception: ${msg}`);
  }

  // Task 2: Reconcile and Expire Stale Payments (Atomic Section 11 RPC)
  try {
    const { data: payData, error: payErr } = await admin.rpc('reconcile_and_expire_payments');
    if (!payErr && payData) {
      paymentSummary = typeof payData === 'string' ? JSON.parse(payData) : payData;
      if (paymentSummary.success === false) {
        criticalFailure = true;
        const msg = paymentSummary.error || 'Payment reconciliation returned failure';
        criticalErrors.push(`Payment reconciliation failure: ${msg}`);
      }
    } else {
      criticalFailure = true;
      const errMsg = payErr?.message || 'Payment reconciliation RPC returned null';
      paymentSummary = { success: false, error: errMsg };
      criticalErrors.push(`Payment reconciliation failure: ${errMsg}`);
    }
  } catch (err: any) {
    criticalFailure = true;
    const errMsg = err?.message || 'Payment reconciliation exception';
    paymentSummary = { success: false, error: errMsg };
    criticalErrors.push(`Payment reconciliation exception: ${errMsg}`);
  }

  // Task 3: Expire stale Telegram admin enrollment challenges (non-critical background cleanup)
  try {
    const { data: expiredChallenges, error: chErr } = await admin
      .from('admin_telegram_enrollment_challenges')
      .update({ status: 'expired' })
      .eq('status', 'pending')
      .lt('expires_at', nowIso)
      .select('id');

    if (!chErr && expiredChallenges) {
      challengesExpiredCount = expiredChallenges.length;
    }
  } catch {
    // Non-critical background task
  }

  // Task 4: Recover failed/pending Payment Receipt issuance jobs (fail-closed when disabled)
  try {
    receiptIssuanceSummary = await processReceiptIssuanceRecoveryBatch(admin, {
      batchSize: 10,
      leaseSeconds: 30,
    });
  } catch (err: any) {
    receiptIssuanceSummary.workerError = String(err?.message || 'Receipt issuance recovery error').slice(0, 200);
  }

  // Task 5: Process durable Payment Receipt email outbox (fail-closed when disabled)
  try {
    receiptEmailSummary = await processReceiptEmailOutboxBatch(
      { batchSize: 10, leaseSeconds: 30, maxExecutionTimeMs: 12_000 },
      { adminSupabase: admin }
    );
  } catch (err: any) {
    receiptEmailSummary.workerError = String(err?.message || 'Receipt email outbox error').slice(0, 200);
  }

  const executionTimeMs = Date.now() - startTime;

  if (criticalFailure) {
    return secureJsonResponse(
      {
        success: false,
        error: criticalErrors.join(' | '),
        timestamp: nowIso,
        executionTimeMs,
        outbox: {
          leased: outboxSummary.leased,
          sent: outboxSummary.sent,
          failed: outboxSummary.failed,
          deadLettered: outboxSummary.deadLettered,
          skipped: outboxSummary.skipped,
          uncertainDeliveries: outboxSummary.uncertainDeliveries || 0,
          workerError: outboxSummary.workerError,
        },
        payments: paymentSummary,
        challengesExpired: challengesExpiredCount,
        receiptIssuance: receiptIssuanceSummary,
        receiptEmailOutbox: receiptEmailSummary,
      },
      { status: 500 },
      requestId
    );
  }

  return secureJsonResponse(
    {
      success: true,
      timestamp: nowIso,
      executionTimeMs,
      outbox: outboxSummary,
      payments: paymentSummary,
      challengesExpired: challengesExpiredCount,
      receiptIssuance: receiptIssuanceSummary,
      receiptEmailOutbox: receiptEmailSummary,
    },
    { status: 200 },
    requestId
  );
}

export async function GET(req: NextRequest) {
  return handleMaintenance(req);
}

export async function POST(req: NextRequest) {
  return handleMaintenance(req);
}

