import { NextRequest } from 'next/server';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { getCurrentProfile } from '@/lib/supabase/server';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
import { getTicketDetailWithMessages } from '@/lib/support';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'support-ticket-detail',
    maxRequests: 60,
    windowSeconds: 60,
  });

  if (errorResponse) {
    return errorResponse;
  }

  try {
    const { id: ticketId } = await params;
    if (!ticketId) {
      return secureJsonResponse({ error: 'Ticket ID is required.' }, { status: 400 }, requestId);
    }

    const profile = await getCurrentProfile().catch(() => null);
    if (!profile?.id) {
      return secureJsonResponse(
        { error: 'Authentication required to view ticket details.' },
        { status: 401 },
        requestId
      );
    }

    const result = await getTicketDetailWithMessages({
      ticketId,
      customerUserId: profile.id,
      isAdmin: false,
      requestId,
    });

    if (result.error || !result.ticket) {
      return secureJsonResponse(
        { error: result.error || 'Failed to retrieve ticket.' },
        { status: result.statusCode || 404 },
        requestId
      );
    }

    return secureJsonResponse(
      {
        success: true,
        ticket: result.ticket,
      },
      { status: 200 },
      requestId
    );
  } catch (err: any) {
    await recordSystemError({
      source: 'api',
      code: 'SUPPORT_TICKET_DETAIL_FAILED',
      message: 'The customer support ticket detail request failed.',
      route: '/api/support/[id]',
      requestId,
    });
    return secureJsonResponse({ error: 'Unable to retrieve ticket details.' }, { status: 500 }, requestId);
  }
}
