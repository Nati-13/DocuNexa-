import { NextRequest, NextResponse } from 'next/server';
import { requireAdminPermission } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { PaymentOrderStatus, PaymentNetwork } from '@/lib/supabase/types';
import { formatPaymentAmount } from '@/lib/payments/format';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
import { buildLiteralSearchPattern } from '@/lib/security/search';

export const dynamic = 'force-dynamic';

async function adminPaymentExportUnavailable(input: {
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
    route: '/api/admin/payments/export',
    requestId: input.requestId,
    details: input.databaseCode ? { databaseCode: input.databaseCode } : undefined,
  });
  return secureJsonResponse(
    { error: 'Payment export data is temporarily unavailable. Please retry.' },
    { status: 503 },
    input.requestId,
  );
}

/**
 * Sanitizes a CSV cell value to strictly conform to RFC 4180
 * and protect against spreadsheet formula injection (CSV Injection / DDE).
 */
function sanitizeCsvCell(val: any): string {
  if (val === null || val === undefined) return '""';
  let str = String(val).trim();

  // Formula injection defense: If string starts with =, +, -, @, \t, or \r, prefix with a single quote
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }

  // RFC 4180: Double quote escaping
  const escaped = str.replace(/"/g, '""');
  return `"${escaped}"`;
}

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-payments-export',
    maxRequests: 20,
    windowSeconds: 60,
  });

  if (errorResponse) {
    return errorResponse;
  }

  try {
    await requireAdminPermission('payments.export');
    const admin = createAdminSupabaseClient();

    const searchParams = req.nextUrl.searchParams;
    const search = (searchParams.get('search') || '').trim();
    const status = searchParams.get('status');
    const network = searchParams.get('network');
    const startDate = searchParams.get('startDate');
    const endDate = searchParams.get('endDate');

    const makeBaseQuery = (): any => {
      let query = admin
        .from('payment_orders')
        .select('*, profiles:user_id (id, email)')
        .order('created_at', { ascending: false });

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
      return query;
    };

    const pattern = buildLiteralSearchPattern(search);
    let rows: any[] = [];
    if (pattern) {
      const [orderMatches, transactionMatches] = await Promise.all([
        makeBaseQuery().ilike('order_id', pattern),
        makeBaseQuery().ilike('tx_id', pattern),
      ]);
      if (orderMatches.error || transactionMatches.error) {
        return adminPaymentExportUnavailable({
          requestId,
          code: 'ADMIN_PAYMENT_EXPORT_SEARCH_FAILED',
          message: 'One or more Admin payment-export search queries failed.',
          databaseCode: orderMatches.error?.code || transactionMatches.error?.code || 'PAYMENT_EXPORT_SEARCH_FAILED',
        });
      }
      const unique = new Map<string, any>();
      for (const row of [...(orderMatches.data || []), ...(transactionMatches.data || [])]) {
        unique.set(row.id, row);
      }
      rows = [...unique.values()].sort((a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    } else {
      const { data, error } = await makeBaseQuery();
      if (error) {
        return adminPaymentExportUnavailable({
          requestId,
          code: 'ADMIN_PAYMENT_EXPORT_QUERY_FAILED',
          message: 'The Admin payment-export query failed.',
          databaseCode: error.code || 'PAYMENT_EXPORT_QUERY_FAILED',
        });
      }
      rows = data || [];
    }

    // CSV Header row
    const headers = [
      'Order ID',
      'User ID',
      'User Email',
      'Plan / Product',
      'Payable USDT',
      'Received USDT',
      'Currency',
      'Network',
      'Status',
      'Created At',
      'Expires At',
      'Confirmed At',
      'Transaction Hash (txID)',
      'Coupon Code',
    ];

    const csvLines = [headers.map(sanitizeCsvCell).join(',')];

    for (const o of rows) {
      const line = [
        sanitizeCsvCell(o.order_id),
        sanitizeCsvCell(o.user_id),
        sanitizeCsvCell(o.profiles?.email || 'Unknown User'),
        sanitizeCsvCell(o.product || 'ad_free'),
        sanitizeCsvCell(formatPaymentAmount(o.payment_amount_usdt)),
        sanitizeCsvCell(formatPaymentAmount(o.received_amount || o.payment_amount_usdt || '0.0000')),
        sanitizeCsvCell(o.currency || 'USDT'),
        sanitizeCsvCell(o.network || 'Polygon'),
        sanitizeCsvCell(o.status),
        sanitizeCsvCell(o.created_at),
        sanitizeCsvCell(o.expires_at),
        sanitizeCsvCell(o.confirmed_at || 'Unconfirmed'),
        sanitizeCsvCell(o.tx_id || 'N/A'),
        sanitizeCsvCell(o.coupon_code || 'None'),
      ];
      csvLines.push(line.join(','));
    }

    const csvContent = csvLines.join('\r\n');
    const today = new Date().toISOString().slice(0, 10);
    const filename = `docunexa-payments-${today}.csv`;

    return new NextResponse(csvContent, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store, max-age=0',
      },
    });
  } catch (err: any) {
    const status = err?.statusCode === 401 || err?.statusCode === 403 ? err.statusCode : 500;
    if (status === 500) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_PAYMENT_EXPORT_UNEXPECTED_FAILURE',
        message: 'The Admin payment-export endpoint failed unexpectedly.',
        route: '/api/admin/payments/export',
        requestId,
        details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
      });
    }
    return secureJsonResponse(
      { error: status === 500 ? 'Unable to export payment records.' : (err.message || 'Access denied.') },
      { status },
      requestId,
    );
  }
}
