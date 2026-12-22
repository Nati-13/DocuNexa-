import { NextRequest, NextResponse } from 'next/server';
import { getCurrentProfile, createAdminSupabaseClient } from '@/lib/supabase/server';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { SupabasePrivateReceiptStorageAdapter } from '@/lib/receipts/storage';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ receiptId: string }> }
) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'account_receipt_download',
    maxRequests: 20,
    windowSeconds: 60,
    failClosedOnUnavailable: true,
  });
  if (errorResponse) return errorResponse;

  const user = await getCurrentProfile();
  if (!user) {
    return secureJsonResponse({ error: 'Authentication required' }, { status: 401 }, requestId);
  }

  const { receiptId } = await params;
  if (!receiptId) {
    return secureJsonResponse({ error: 'Invalid receipt ID' }, { status: 400 }, requestId);
  }

  const adminSupabase = createAdminSupabaseClient();
  const { data: rawReceipt, error } = await (adminSupabase as any)
    .from('payment_receipts')
    .select('id, user_id, receipt_number, pdf_storage_path')
    .eq('id', receiptId)
    .eq('user_id', user.id)
    .maybeSingle();

  const receipt = rawReceipt as {
    id: string;
    user_id: string | null;
    receipt_number: string;
    pdf_storage_path: string;
  } | null;

  if (error) {
    await recordSystemError({
      source: 'database',
      severity: 'error',
      code: 'ACCOUNT_RECEIPT_LOOKUP_FAILED',
      message: 'The owner-scoped receipt lookup failed.',
      route: '/api/account/receipts/[receiptId]/download',
      requestId,
      userId: user.id,
      details: { databaseCode: error.code || 'RECEIPT_QUERY_FAILED' },
    });
    return secureJsonResponse({ error: 'Unable to retrieve receipt right now.' }, { status: 503 }, requestId);
  }
  if (!receipt || receipt.user_id !== user.id) {
    return secureJsonResponse({ error: 'Receipt not found' }, { status: 404 }, requestId);
  }

  const storage = new SupabasePrivateReceiptStorageAdapter(adminSupabase);
  let pdfBytes: Uint8Array | null = null;
  try {
    pdfBytes = await storage.getPdf(receipt.pdf_storage_path);
  } catch {
    await recordSystemError({
      source: 'database',
      severity: 'error',
      code: 'ACCOUNT_RECEIPT_STORAGE_READ_FAILED',
      message: 'The private receipt object could not be downloaded from storage.',
      route: '/api/account/receipts/[receiptId]/download',
      requestId,
      userId: user.id,
    });
    return secureJsonResponse({ error: 'Unable to retrieve receipt right now.' }, { status: 503 }, requestId);
  }
  if (!pdfBytes) {
    await recordSystemError({
      source: 'database',
      severity: 'warning',
      code: 'ACCOUNT_RECEIPT_OBJECT_MISSING',
      message: 'A payment receipt record exists but its private PDF object is missing.',
      route: '/api/account/receipts/[receiptId]/download',
      requestId,
      userId: user.id,
    });
    return secureJsonResponse({ error: 'Receipt PDF unavailable' }, { status: 404 }, requestId);
  }

  return new NextResponse(new Uint8Array(pdfBytes), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="DocuNexa-Receipt-${receipt.receipt_number}.pdf"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
