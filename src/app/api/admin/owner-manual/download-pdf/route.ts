import { NextRequest } from 'next/server';
import { requireOwner } from '@/lib/admin/auth';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
import { renderOwnerOperationsManualPdf } from '@/lib/admin/ownerOperationsManualPdf';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const revalidate = 0;

/**
 * Private Owner-only PDF export.
 *
 * Authorization is checked again at the server endpoint; the page's
 * AdminOwnerGate is not treated as authorization for a download request.
 */
export async function GET(req: NextRequest): Promise<Response> {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-owner-manual-pdf',
    maxRequests: 6,
    windowSeconds: 60,
    failClosedOnUnavailable: true,
  });
  if (errorResponse) return errorResponse;

  try {
    await requireOwner();

    const bytes = await renderOwnerOperationsManualPdf();
    return new Response(Buffer.from(bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': 'attachment; filename="DocuNexa-Operations-Recovery-Manual-2026-12-31.pdf"',
        'Cache-Control': 'private, no-store, max-age=0',
        'Pragma': 'no-cache',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex, nofollow, noarchive',
        'Vary': 'Cookie',
        'X-Request-ID': requestId,
      },
    });
  } catch (error: unknown) {
    const status = typeof error === 'object' && error && 'statusCode' in error
      ? Number((error as { statusCode?: unknown }).statusCode) || 500
      : 500;

    if (status !== 401 && status !== 403 && status !== 503) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'OWNER_OPERATIONS_MANUAL_PDF_EXPORT_FAILED',
        message: 'The private Owner operations manual PDF export failed.',
        route: '/api/admin/owner-manual/download-pdf',
        requestId,
        details: { errorType: error instanceof Error ? error.name : 'UNKNOWN' },
      });
    }

    return secureJsonResponse(
      {
        success: false,
        error: status === 401 || status === 403
          ? 'Owner authorization is required.'
          : status === 503
            ? 'Owner authorization is temporarily unavailable.'
            : 'The private Owner manual PDF could not be generated.',
      },
      {
        status,
        headers: {
          'Cache-Control': 'private, no-store, max-age=0',
          'Pragma': 'no-cache',
          'X-Robots-Tag': 'noindex, nofollow, noarchive',
          'Vary': 'Cookie',
        },
      },
      requestId,
    );
  }
}
