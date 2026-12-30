import { NextRequest } from 'next/server';
import { createHash, timingSafeEqual } from 'node:crypto';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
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
 * Compares secrets without exposing equality through string-comparison timing.
 * Hashes both variable-length inputs to a fixed-size digest before the
 * constant-time comparison (timingSafeEqual requires equal-length buffers).
 */
export function timingSafeSecretEquals(candidate: string, expected: string): boolean {
  const candidateDigest = createHash('sha256').update(candidate, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(candidateDigest, expectedDigest);
}

/**
 * Validates the cron caller authentication secret.
 * Strictly requires a dedicated CRON_SECRET (never accepts ADMIN_SETUP_KEY).
 */
function verifyReceiptCronAuth(req: NextRequest): { authorized: boolean; reason?: string } {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    return {
      authorized: false,
      reason: 'CRON_SECRET is not configured on the server.',
    };
  }

  const authHeader = req.headers.get('authorization');
  if (authHeader) {
    const parts = authHeader.split(' ');
    if (parts.length === 2 && parts[0].toLowerCase() === 'bearer' && timingSafeSecretEquals(parts[1], cronSecret)) {
      return { authorized: true };
    }
  }

  const xCronSecret = req.headers.get('x-cron-secret');
  if (xCronSecret && timingSafeSecretEquals(xCronSecret, cronSecret)) {
    return { authorized: true };
  }

  return {
    authorized: false,
    reason: 'Unauthorized: Invalid or missing cron secret.',
  };
}

async function handleReceiptCron(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET', 'POST'],
    rateLimitAction: 'cron-receipts',
    maxRequests: 60,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  const authResult = verifyReceiptCronAuth(req);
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
  const admin = createAdminSupabaseClient();

  let receiptIssuanceSummary: ReceiptIssuanceRecoverySummary = {
    disabled: true,
    reconciledMissingJobs: 0,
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

  try {
    receiptIssuanceSummary = await processReceiptIssuanceRecoveryBatch(admin, {
      batchSize: 10,
      leaseSeconds: 30,
      lookbackHours: 168,
    });
  } catch {
    receiptIssuanceSummary.workerError = 'Receipt issuance recovery failed.';
    await recordSystemError({
      source: 'database',
      severity: 'critical',
      code: 'RECEIPT_CRON_ISSUANCE_FAILED',
      message: 'The receipt issuance recovery worker threw an exception.',
      route: '/api/cron/receipts',
      requestId,
    });
  }

  try {
    receiptEmailSummary = await processReceiptEmailOutboxBatch(
      { batchSize: 10, leaseSeconds: 30, maxExecutionTimeMs: 12_000 },
      { adminSupabase: admin }
    );
  } catch {
    receiptEmailSummary.workerError = 'Receipt email outbox processing failed.';
    await recordSystemError({
      source: 'database',
      severity: 'critical',
      code: 'RECEIPT_CRON_EMAIL_OUTBOX_FAILED',
      message: 'The receipt email outbox worker threw an exception.',
      route: '/api/cron/receipts',
      requestId,
    });
  }

  const hasWorkerError = Boolean(receiptIssuanceSummary.workerError || receiptEmailSummary.workerError);
  if (hasWorkerError) {
    await recordSystemError({
      source: 'database',
      severity: 'critical',
      code: 'RECEIPT_CRON_WORKER_FAILED',
      message: 'One or more receipt maintenance workers reported failure.',
      route: '/api/cron/receipts',
      requestId,
      details: {
        issuanceFailed: Boolean(receiptIssuanceSummary.workerError),
        emailFailed: Boolean(receiptEmailSummary.workerError),
        issuanceDeadLettered: receiptIssuanceSummary.deadLettered || 0,
        emailDeadLettered: receiptEmailSummary.deadLettered || 0,
      },
    });
  }

  return secureJsonResponse(
    {
      success: !hasWorkerError,
      timestamp: nowIso,
      executionTimeMs: Date.now() - startTime,
      receiptIssuance: receiptIssuanceSummary,
      receiptEmailOutbox: receiptEmailSummary,
    },
    { status: hasWorkerError ? 500 : 200 },
    requestId
  );
}

export async function GET(req: NextRequest) {
  return handleReceiptCron(req);
}

export async function POST(req: NextRequest) {
  return handleReceiptCron(req);
}
