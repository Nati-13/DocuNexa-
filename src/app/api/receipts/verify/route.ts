import { NextRequest } from 'next/server';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { verifyPublicReceipt } from '@/lib/receipts/receiptService';
import { SupabasePrivateReceiptStorageAdapter } from '@/lib/receipts/storage';
import type { PaymentReceiptRecord } from '@/lib/receipts/types';

export const dynamic = 'force-dynamic';

function loadConfiguredPublicKeys(): Record<string, string> {
  const raw = process.env.DOCUNEXA_RECEIPT_PUBLIC_KEYS_JSON?.trim();
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'receipt_verify',
    maxRequests: 30,
    windowSeconds: 60,
    failClosedOnUnavailable: true,
  });
  if (errorResponse) return errorResponse;

  const id = req.nextUrl.searchParams.get('id')?.trim() || '';
  const token = req.nextUrl.searchParams.get('token')?.trim() || '';

  const publicKeysById = loadConfiguredPublicKeys();
  if (Object.keys(publicKeysById).length === 0) {
    return secureJsonResponse(
      {
        outcome: 'temporarily_unverifiable',
        authentic: false,
        receiptNumber: null,
        status: null,
        issuedAt: null,
        message: 'Receipt verification infrastructure is not enabled.',
      },
      { status: 503 },
      requestId
    );
  }

  try {
    const adminSupabase = createAdminSupabaseClient();
    const storage = new SupabasePrivateReceiptStorageAdapter(adminSupabase);
    const result = await verifyPublicReceipt(id, token, {
      publicKeysById,
      storage,
      repo: {
        async findByOrderId() {
          return null;
        },
        async listByUserId() {
          return [];
        },
        async insertReceipt() {
          throw new Error('READ_ONLY');
        },
        async updateLifecycleStatus() {
          throw new Error('READ_ONLY');
        },
        async findByReceiptNumber(receiptNumber: string) {
          const { data, error } = await (adminSupabase as any)
            .from('payment_receipts')
            .select('*')
            .eq('receipt_number', receiptNumber)
            .maybeSingle();
          if (error) throw error;
          return (data as PaymentReceiptRecord | null) || null;
        },
      },
    });

    const status =
      result.outcome === 'temporarily_unverifiable'
        ? 503
        : result.outcome === 'invalid_not_found'
          ? 404
          : 200;

    return secureJsonResponse(result, { status }, requestId);
  } catch {
    return secureJsonResponse(
      {
        outcome: 'temporarily_unverifiable',
        authentic: false,
        receiptNumber: null,
        status: null,
        issuedAt: null,
        message: 'Receipt verification is temporarily unavailable.',
      },
      { status: 503 },
      requestId
    );
  }
}
