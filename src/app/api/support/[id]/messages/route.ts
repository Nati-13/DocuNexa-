import { NextRequest } from 'next/server';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { getCurrentProfile } from '@/lib/supabase/server';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
import { validateSupportMessageInput, appendTicketMessage } from '@/lib/support';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 32 * 1024,
    rateLimitAction: 'support-ticket-message-submit',
    maxRequests: 15,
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
        { error: 'Authentication required to post message.' },
        { status: 401 },
        requestId
      );
    }

    const body = await req.json().catch(() => ({}));
    const validation = validateSupportMessageInput(body);

    if (!validation.valid || !validation.sanitized) {
      return secureJsonResponse(
        { error: validation.error || 'Invalid message content.' },
        { status: 400 },
        requestId
      );
    }

    const appendResult = await appendTicketMessage({
      ticketId,
      messageText: validation.sanitized.messageText,
      senderRole: 'customer',
      senderChannel: 'web',
      customerUserId: profile.id,
      userEmail: profile.email,
      requestId,
    });

    if (!appendResult.success) {
      return secureJsonResponse(
        { error: appendResult.error || 'Failed to send message.' },
        { status: appendResult.statusCode || 400 },
        requestId
      );
    }

    return secureJsonResponse(
      {
        success: true,
        messageId: appendResult.messageId,
      },
      { status: 200 },
      requestId
    );
  } catch (err: any) {
    await recordSystemError({
      source: 'api',
      code: 'SUPPORT_MESSAGE_SUBMIT_FAILED',
      message: err instanceof Error ? err.message : 'Support message submission failed.',
      route: '/api/support/[id]/messages',
      requestId,
    });
    return secureJsonResponse({ error: 'Unable to process the support message.' }, { status: 500 }, requestId);
  }
}
