import { NextRequest } from 'next/server';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
import { requireAdminPermission } from '@/lib/admin/auth';
import { validateSupportMessageInput, appendTicketMessage } from '@/lib/support';
import type { SupportStatus } from '@/lib/supabase/types';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 16 * 1024,
    rateLimitAction: 'admin-support-ticket-reply',
    maxRequests: 20,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const { profile: adminProfile } = await requireAdminPermission('support.reply');
    const { id: ticketId } = await params;

    if (!ticketId) {
      return secureJsonResponse({ error: 'Ticket ID is required' }, { status: 400 }, requestId);
    }

    const payload = await req.json().catch(() => null);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return secureJsonResponse({ error: 'Invalid support reply request.' }, { status: 400 }, requestId);
    }
    const body: Record<string, unknown> = payload;
    const messageText = body.message || body.messageText;
    const allowedStatuses: SupportStatus[] = ['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'];
    const rawStatus = body.status ?? 'waiting_customer';
    if (typeof rawStatus !== 'string' || !allowedStatuses.includes(rawStatus as SupportStatus)) {
      return secureJsonResponse({ error: 'Invalid support ticket status.' }, { status: 400 }, requestId);
    }
    const status = rawStatus as SupportStatus;

    const validation = validateSupportMessageInput({ message: messageText });
    if (!validation.valid || !validation.sanitized) {
      return secureJsonResponse(
        { error: validation.error || 'Message cannot be empty.' },
        { status: 400 },
        requestId,
      );
    }

    const result = await appendTicketMessage({
      ticketId,
      messageText: validation.sanitized.messageText,
      senderRole: 'agent',
      senderChannel: 'web',
      agentUserId: adminProfile.id,
      userEmail: adminProfile.email,
      updateStatus: status,
      requestId,
    });

    if (!result.success) {
      return secureJsonResponse(
        { error: result.error || 'Failed to send reply.' },
        { status: result.statusCode || 500 },
        requestId,
      );
    }

    return secureJsonResponse({
      success: true,
      messageId: result.messageId,
      status,
      outboxQueued: result.outboxQueued,
      outboxId: result.outboxId,
      deduplicated: result.deduplicated,
      message: result.outboxQueued
        ? 'Reply saved and queued for Telegram delivery.'
        : 'Reply sent successfully.',
    }, { status: 200 }, requestId);
  } catch (err: any) {
    const status = err?.statusCode === 401 || err?.statusCode === 403 ? err.statusCode : 500;
    if (status === 500) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_SUPPORT_TICKET_REPLY_FAILED',
        message: 'The Admin support-ticket reply endpoint failed unexpectedly.',
        route: '/api/admin/support/[id]/reply',
        requestId,
        details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
      });
    }
    return secureJsonResponse(
      { error: status === 500 ? 'Unable to send the support reply.' : (err.message || 'Access denied.') },
      { status },
      requestId,
    );
  }
}
