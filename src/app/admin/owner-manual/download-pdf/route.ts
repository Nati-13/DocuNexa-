import { NextRequest } from 'next/server';
import { requireOwner } from '@/lib/admin/auth';
import { renderOwnerOperationsManualPdf } from '@/lib/admin/ownerOperationsManualPdf';

export const dynamic = 'force-dynamic';
export const revalidate = 0;
export const runtime = 'nodejs';

export async function GET(_req: NextRequest): Promise<Response> {
  try {
    // Verify the current server-side Owner membership before reading or rendering
    // the private runbook content. This endpoint is not a public file URL.
    await requireOwner();

    const bytes = await renderOwnerOperationsManualPdf();
    const date = new Date().toISOString().slice(0, 10);
    return new Response(Buffer.from(bytes), {
      status: 200,
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="DocuNexa-Owner-Operations-Recovery-Manual-${date}.pdf"`,
        'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
        'X-Content-Type-Options': 'nosniff',
        'X-Robots-Tag': 'noindex, nofollow, noarchive',
      },
    });
  } catch (error: unknown) {
    const status = typeof error === 'object' && error && 'statusCode' in error
      ? Number((error as { statusCode?: unknown }).statusCode) || 500
      : 500;
    return new Response(
      status === 401 || status === 403
        ? 'Owner authorization is required.'
        : 'The private Owner manual PDF is temporarily unavailable.',
      {
        status,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'private, no-store, max-age=0, must-revalidate',
          'X-Content-Type-Options': 'nosniff',
          'X-Robots-Tag': 'noindex, nofollow, noarchive',
        },
      },
    );
  }
}
