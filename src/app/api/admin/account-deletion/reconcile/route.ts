import { NextRequest } from 'next/server';
import { requireAdminPermission } from '@/lib/admin/auth';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { reconcileIncompleteAccountDeletions } from '@/lib/account/accountDeletion';

export const dynamic = 'force-dynamic';

/**
 * Validates whether the caller is authorized via cron secret header.
 */
function isCronAuthorized(req: NextRequest): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) return false;

  const authHeader = req.headers.get('authorization');
  if (authHeader) {
    const parts = authHeader.split(' ');
    if (parts.length === 2 && parts[0].toLowerCase() === 'bearer' && parts[1] === cronSecret) {
      return true;
    }
  }

  const xCronSecret = req.headers.get('x-cron-secret');
  if (xCronSecret && xCronSecret === cronSecret) {
    return true;
  }

  return false;
}

/**
 * Privileged internal administrative / trusted runner endpoint to reconcile
 * incomplete account deletion workflows (e.g. where Supabase Auth deletion
 * succeeded but the final ledger write failed).
 *
 * Strictly protected: requires active administrator session OR verified CRON_SECRET.
 */
export async function POST(req: NextRequest) {
  // 1. Guard method & enforce rate limiting
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 8 * 1024,
    rateLimitAction: 'admin-account-deletion-reconcile',
    maxRequests: 30,
    windowSeconds: 60,
  });

  if (errorResponse) {
    return errorResponse;
  }

  // 2. Enforce strict authorization (Admin session OR Cron Secret)
  let isAuthorized = false;
  if (isCronAuthorized(req)) {
    isAuthorized = true;
  } else {
    try {
      await requireAdminPermission('account.retention.manage');
      isAuthorized = true;
    } catch (err: any) {
      const status = err?.statusCode || 401;
      return secureJsonResponse(
        { error: err.message || 'Unauthorized. Administrator privileges or trusted cron secret required.' },
        { status },
        requestId
      );
    }
  }

  if (!isAuthorized) {
    return secureJsonResponse(
      { error: 'Unauthorized. Administrator privileges or trusted cron secret required.' },
      { status: 401 },
      requestId
    );
  }

  // 3. Parse optional target requestId
  let body: any = {};
  try {
    body = await req.json();
  } catch {
    body = {};
  }

  const targetRequestId = typeof body?.requestId === 'string' ? body.requestId.trim() : undefined;

  // 4. Execute privileged reconciliation
  const summary = await reconcileIncompleteAccountDeletions({
    requestId: targetRequestId,
  });

  return secureJsonResponse(summary, { status: 200 }, requestId);
}
