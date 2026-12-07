import { NextRequest, NextResponse } from 'next/server';
import { getCurrentProfile, createAdminSupabaseClient } from '@/lib/supabase/server';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { SupabasePrivateReceiptStorageAdapter } from '@/lib/receipts/storage';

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

  if (error || !receipt || receipt.user_id !== user.id) {
    return secureJsonResponse({ error: 'Receipt not found' }, { status: 404 }, requestId);
  }

  const storage = new SupabasePrivateReceiptStorageAdapter(adminSupabase);
  const pdfBytes = await storage.getPdf(receipt.pdf_storage_path);
  if (!pdfBytes) {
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
