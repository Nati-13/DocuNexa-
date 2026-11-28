import { NextRequest } from 'next/server';
import { getCurrentProfile, createAdminSupabaseClient } from '@/lib/supabase/server';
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
      return secureJsonResponse({ receipts: [] }, { status: 200 }, requestId);
    }

    return secureJsonResponse({ receipts: data || [] }, { status: 200 }, requestId);
  } catch {
    return secureJsonResponse({ receipts: [] }, { status: 200 }, requestId);
  }
}
