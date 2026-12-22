import { NextRequest, NextResponse } from 'next/server';
import { requireAdminPermission } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { PaymentOrderStatus, PaymentNetwork } from '@/lib/supabase/types';
import { formatPaymentAmount } from '@/lib/payments/format';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { buildLiteralSearchPattern } from '@/lib/security/search';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export const dynamic = 'force-dynamic';

async function adminPaymentsUnavailable(input: {
  requestId: string;
  code: string;
  message: string;
  databaseCode?: string;
}): Promise<NextResponse> {
  await recordSystemError({
    source: 'database',
    severity: 'error',
    code: input.code,
    message: input.message,
    route: '/api/admin/payments',
    requestId: input.requestId,
    details: input.databaseCode ? { databaseCode: input.databaseCode } : undefined,
  });
  return secureJsonResponse(
    { error: 'Payment records are temporarily unavailable. Please retry.' },
    { status: 503 },
    input.requestId,
  );
}

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-payments',
    maxRequests: 60,
    windowSeconds: 60,
  });

  if (errorResponse) {
    return errorResponse;
  }

  try {
    await requireAdminPermission('payments.view');
    const admin = createAdminSupabaseClient();

    const searchParams = req.nextUrl.searchParams;
    const search = (searchParams.get('search') || '').trim();
    const status = searchParams.get('status');
    const network = searchParams.get('network');
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');
    const page = Math.min(1000, Math.max(1, Number.parseInt(searchParams.get('page') || '1', 10) || 1));
    const limit = Math.min(100, Math.max(1, Number.parseInt(searchParams.get('limit') || '20', 10) || 20));
    const offset = (page - 1) * limit;

    const makeBaseQuery = (select = '*, profiles:user_id (id, email)', head = false): any => {
      let query = admin
        .from('payment_orders')
        .select(select, { count: 'exact', head });

      if (status && status !== 'all') query = query.eq('status', status as PaymentOrderStatus);
      if (network && network !== 'all') query = query.eq('network', network as PaymentNetwork);

      if (startDate) {
        const start = new Date(startDate);
        if (Number.isNaN(start.getTime())) throw new Error('Invalid startDate filter.');
        query = query.gte('created_at', start.toISOString());
      }

      if (endDate) {
        const end = new Date(endDate);
        if (Number.isNaN(end.getTime())) throw new Error('Invalid endDate filter.');
        end.setHours(23, 59, 59, 999);
        query = query.lte('created_at', end.toISOString());
      }

      return query.order('created_at', { ascending: false });
    };

    let orders: any[] = [];
    let totalCount = 0;
    const searchPattern = buildLiteralSearchPattern(search);

    if (searchPattern) {
      // Keep form input in ordinary ilike parameter values. Do not interpolate it
      // into PostgREST .or() filter grammar, where commas/parentheses are syntax.
      const [orderMatches, transactionMatches, overlap] = await Promise.all([
        makeBaseQuery().ilike('order_id', searchPattern).range(0, offset + limit - 1),
        makeBaseQuery().ilike('tx_id', searchPattern).range(0, offset + limit - 1),
        makeBaseQuery('id', true)
          .ilike('order_id', searchPattern)
          .ilike('tx_id', searchPattern),
      ]);

      if (orderMatches.error || transactionMatches.error || overlap.error) {
        return adminPaymentsUnavailable({
          requestId,
          code: 'ADMIN_PAYMENT_SEARCH_QUERY_FAILED',
          message: 'One or more Admin payment-search queries failed.',
          databaseCode: orderMatches.error?.code || transactionMatches.error?.code || overlap.error?.code || 'PAYMENT_SEARCH_FAILED',
        });
      }

      const unique = new Map<string, any>();
      for (const order of [...(orderMatches.data || []), ...(transactionMatches.data || [])]) {
        unique.set(order.id, order);
      }
      const merged = [...unique.values()].sort((a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
      orders = merged.slice(offset, offset + limit);
      totalCount = Math.max(0, (orderMatches.count || 0) + (transactionMatches.count || 0) - (overlap.count || 0));
    } else {
      const { data, count, error } = await makeBaseQuery().range(offset, offset + limit - 1);
      if (error) {
        return adminPaymentsUnavailable({
          requestId,
          code: 'ADMIN_PAYMENT_LIST_QUERY_FAILED',
          message: 'The Admin payment list query failed.',
          databaseCode: error.code || 'PAYMENT_LIST_QUERY_FAILED',
        });
      }
      orders = data || [];
      totalCount = count || 0;
    }

    const formattedOrders = (orders || []).map((o: any) => ({
      id: o.id,
      orderId: o.order_id,
      userId: o.user_id,
      userEmail: o.profiles?.email || 'Unknown User',
      product: o.product,
      originalAmountUsd: formatPaymentAmount(o.original_amount_usd || '2.00'),
      couponCode: o.coupon_code || null,
      discountType: o.discount_type || null,
      discountAmountUsdt: formatPaymentAmount(o.discount_amount_usdt || '0.0000'),
      finalAmountUsdt: formatPaymentAmount(o.final_amount_usdt || o.payment_amount_usdt),
      paymentAmountUsdt: formatPaymentAmount(o.payment_amount_usdt),
      receivedAmount: o.received_amount ? formatPaymentAmount(o.received_amount) : null,
      status: o.status,
      network: o.network,
      currency: o.currency,
      destinationAddress: o.destination_address,
      txId: o.tx_id || null,
      bybitDepositId: o.bybit_deposit_id || null,
      confirmations: o.confirmations || null,
      failureReason: o.failure_reason || null,
      createdAt: o.created_at,
      expiresAt: o.expires_at,
      detectedAt: o.detected_at,
      confirmedAt: o.confirmed_at,
    }));

    return NextResponse.json({
      success: true,
      payments: formattedOrders,
      pagination: {
        page,
        limit,
        total: totalCount || 0,
        totalPages: Math.ceil((totalCount || 0) / limit),
      },
    });
  } catch (err: any) {
    const status = err?.statusCode === 401 || err?.statusCode === 403 ? err.statusCode : 500;
    if (status === 500) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_PAYMENT_LIST_UNEXPECTED_FAILURE',
        message: 'The Admin payment-list endpoint failed unexpectedly.',
        route: '/api/admin/payments',
        requestId,
        details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
      });
    }
    return secureJsonResponse(
      { error: status === 500 ? 'Unable to load payment records.' : (err.message || 'Access denied.') },
      { status },
      requestId,
    );
  }
}
