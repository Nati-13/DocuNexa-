import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/auth';
import { validateSupportMessageInput, appendTicketMessage } from '@/lib/support';
import type { SupportStatus } from '@/lib/supabase/types';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const { profile: adminProfile } = await requireAdmin();
    const { id: ticketId } = await params;

    if (!ticketId) {
      return NextResponse.json({ error: 'Ticket ID is required' }, { status: 400 });
    }

    const body = await req.json().catch(() => ({}));
    const messageText = body?.message || body?.messageText;
    const status: SupportStatus = body?.status || 'waiting_customer';

    const validation = validateSupportMessageInput({ message: messageText });
    if (!validation.valid || !validation.sanitized) {
      return NextResponse.json(
        { error: validation.error || 'Message cannot be empty.' },
        { status: 400 }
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
    });

    if (!result.success) {
      return NextResponse.json(
        { error: result.error || 'Failed to send reply.' },
        { status: result.statusCode || 500 }
      );
    }

    return NextResponse.json({
      success: true,
      messageId: result.messageId,
      status,
      outboxQueued: result.outboxQueued,
      outboxId: result.outboxId,
      deduplicated: result.deduplicated,
      message: result.outboxQueued
        ? 'Reply saved and queued for Telegram delivery.'
        : 'Reply sent successfully.',
    });
  } catch (err: any) {
    const s = err.statusCode || 500;
    return NextResponse.json(
      { error: err.message || 'Error processing reply' },
      { status: s }
    );
  }
}
