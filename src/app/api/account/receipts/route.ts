import { NextRequest } from 'next/server';
import { getCurrentProfile, createAdminSupabaseClient } from '@/lib/supabase/server';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'account_receipts_list',
    maxRequests: 30,
    windowSeconds: 60,
    failClosedOnUnavailable: true,
  });
  if (errorResponse) return errorResponse;

  const user = await getCurrentProfile();
  if (!user) {
    return secureJsonResponse({ error: 'Authentication required' }, { status: 401 }, requestId);
  }

  try {
    const adminSupabase = createAdminSupabaseClient();
    const { data, error } = await adminSupabase
      .from('payment_receipts')
      .select('id, receipt_number, order_id, receipt_status, currency, amount_exact, payment_method, network, issued_at')
      .eq('user_id', user.id)
      .order('issued_at', { ascending: false });

    if (error) {
      await recordSystemError({
        source: 'database',
        code: 'ACCOUNT_RECEIPTS_LIST_FAILED',
        message: error.message || 'Receipt list database query failed.',
        route: '/api/account/receipts',
        requestId,
        userId: user.id,
      });
      return secureJsonResponse({ error: 'Unable to load receipts.' }, { status: 503 }, requestId);
    }

    return secureJsonResponse({ receipts: data || [] }, { status: 200 }, requestId);
  } catch (cause) {
    await recordSystemError({
      source: 'api',
      code: 'ACCOUNT_RECEIPTS_LIST_UNAVAILABLE',
      message: cause instanceof Error ? cause.message : 'Receipt list endpoint failed.',
      route: '/api/account/receipts',
      requestId,
      userId: user.id,
    });
    return secureJsonResponse({ error: 'Unable to load receipts.' }, { status: 503 }, requestId);
  }
}
