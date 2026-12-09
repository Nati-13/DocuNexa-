import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
import { logAdminAction } from '@/lib/admin/audit';
import { isMissingSupportTicketsTableError } from './dbErrors';
import { enqueueTelegramOutboxMessage } from '@/lib/telegram/outbox';
import { escapeHtml } from '@/lib/telegram/bot';
import {
  SUPPORT_CATEGORIES,
  SUPPORT_PRIORITIES,
  SUPPORT_STATUSES,
  SupportTicketInput,
  SupportValidationResult,
  SupportMessageInput,
  SupportMessageValidationResult,
  validateSupportTicketInput,
  validateSupportMessageInput,
  isValidEmail,
} from './constants';
import {
  calculateTicketSla,
  TicketSlaResult,
  DEFAULT_SLA_TARGET_HOURS,
  DEFAULT_SLA_WARNING_HOURS,
  SLA_REMINDER_DISCLAIMER,
} from './sla';
import type { SupportStatus, SupportPriority, SupportCategory, Database } from '@/lib/supabase/types';

export {
  SUPPORT_CATEGORIES,
  SUPPORT_PRIORITIES,
  SUPPORT_STATUSES,
  validateSupportTicketInput,
  validateSupportMessageInput,
  isValidEmail,
  calculateTicketSla,
  DEFAULT_SLA_TARGET_HOURS,
  DEFAULT_SLA_WARNING_HOURS,
  SLA_REMINDER_DISCLAIMER,
};

export type {
  SupportTicketInput,
  SupportValidationResult,
  SupportMessageInput,
  SupportMessageValidationResult,
  TicketSlaResult,
};

export interface UnifiedTicketView {
  id: string;
  ticket_ref: string;
  user_id: string | null;
  name: string;
  email: string | null;
  category: SupportCategory;
  priority: SupportPriority;
  status: SupportStatus;
  subject: string;
  message: string;
  channel: 'web' | 'widget' | 'telegram';
  assigned_to: string | null;
  assigned_agent_name?: string | null;
  assigned_agent_email?: string | null;
  assigned_at: string | null;
  first_human_response_at: string | null;
  admin_notes: string | null;
  created_at: string;
  updated_at: string;
  sla: TicketSlaResult;
  conversation?: {
    id: string;
    messages: Array<{
      id: string;
      conversation_id: string;
      sender_role: 'customer' | 'agent' | 'system' | 'ai';
      sender_channel: 'web' | 'widget' | 'telegram';
      message_text: string;
      created_at: string;
    }>;
  };
}

/**
 * Persists a support request into Supabase.
 * Creates canonical ticket record, conversation container, and initial customer message.
 */
export async function persistSupportTicket(
  ticket: SupportTicketInput
): Promise<{ success: boolean; ticketId?: string; ticketRef?: string; error?: string; source?: 'tickets' | 'audit_logs' }> {
  const admin = createAdminSupabaseClient();
  const nowIso = new Date().toISOString();
  const priority = ticket.priority || 'normal';
  const channel = ticket.channel || 'web';

  // Try saving into canonical support_tickets table
  try {
    const { data, error } = await admin
      .from('support_tickets')
      .insert({
        user_id: ticket.userId || null,
        name: ticket.name,
        email: ticket.email,
        category: ticket.category,
        subject: ticket.subject,
        message: ticket.message,
        status: 'open',
        priority,
        channel,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select('id, ticket_ref')
      .single();

    if (!error && data?.id) {
      const ticketId = data.id;
      const ticketRef = data.ticket_ref || `DNX-${ticketId.slice(0, 8).toUpperCase()}`;

      // Automatically create associated conversation container
      try {
        const { data: convData } = await admin
          .from('support_conversations')
          .insert({
            ticket_id: ticketId,
            channel,
            session_id: ticket.userId ? null : `anon-${ticketId}`,
            created_at: nowIso,
            updated_at: nowIso,
          })
          .select('id')
          .single();

        if (convData?.id) {
          // Insert initial customer message in chronological thread
          await admin.from('support_chat_messages').insert({
            conversation_id: convData.id,
            sender_role: 'customer',
            sender_channel: channel,
            message_text: ticket.message,
            created_at: nowIso,
          });
        }
      } catch (cause) {
        await recordSystemError({
          source: 'database',
          severity: 'warning',
          code: 'SUPPORT_CONVERSATION_INITIALIZATION_FAILED',
          message: cause instanceof Error ? cause.message : 'Unable to initialize support conversation.',
          route: '/api/support',
          userId: ticket.userId || null,
        });
      }

      return {
        success: true,
        ticketId,
        ticketRef,
        source: 'tickets',
      };
    }
  } catch (cause) {
    await recordSystemError({
      source: 'database',
      severity: 'warning',
      code: 'SUPPORT_PRIMARY_TICKET_WRITE_FAILED',
      message: cause instanceof Error ? cause.message : 'Canonical support ticket persistence failed.',
      route: '/api/support',
      userId: ticket.userId || null,
    });
    // Continue with the legacy-schema-compatible ticket insert below.
  }

  // Compatibility path for older Production schemas. Keep support content in
  // support_tickets; admin_audit_logs is an audit trail, not a customer-content store.
  try {
    const { data: legacyTicket, error: legacyInsertError } = await admin
      .from('support_tickets')
      .insert({
        user_id: ticket.userId || null,
        name: ticket.name,
        email: ticket.email,
        category: ticket.category,
        subject: ticket.subject,
        message: ticket.message,
        status: 'open',
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select('id')
      .single();

    if (legacyInsertError || !legacyTicket?.id) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'SUPPORT_LEGACY_TICKET_INSERT_FAILED',
        message: legacyInsertError?.message || 'Legacy-compatible support ticket insert returned no row.',
        route: '/api/support',
      });
      return {
        success: false,
        error: 'Failed to save your support request. Please try again later.',
      };
    }

    const legacyTicketId = String(legacyTicket.id);
    return {
      success: true,
      ticketId: legacyTicketId,
      ticketRef: `DNX-${legacyTicketId.slice(0, 8).toUpperCase()}`,
      source: 'tickets',
    };
  } catch (cause) {
    await recordSystemError({
      source: 'database',
      severity: 'error',
      code: 'SUPPORT_LEGACY_TICKET_INSERT_FAILED',
      message: cause instanceof Error ? cause.message : 'Legacy-compatible support ticket insert failed.',
      route: '/api/support',
    });
    return {
      success: false,
      error: 'Failed to save your support request. Please try again later.',
    };
  }
}

/**
 * Appends a message to a ticket's conversation thread.
 * If sender is an agent and this is the first human response, records first_human_response_at.
 */
export async function appendTicketMessage(params: {
  ticketId: string;
  messageText: string;
  senderRole: 'customer' | 'agent' | 'system';
  senderChannel?: 'web' | 'widget' | 'telegram';
  agentUserId?: string;
  userEmail?: string;
  customerUserId?: string | null;
  requestId?: string;
  updateStatus?: SupportStatus;
}): Promise<{
  success: boolean;
  messageId?: string;
  error?: string;
  statusCode?: number;
  outboxQueued?: boolean;
  outboxId?: string;
  deduplicated?: boolean;
}> {
  const admin = createAdminSupabaseClient();
  const nowIso = new Date().toISOString();
  const channel = params.senderChannel || 'web';

  // Customer message writes must carry a verified owner ID. Filter by ownership
  // in the database query itself, not only after loading the target record.
  if (params.senderRole === 'customer' && !params.customerUserId) {
    return { success: false, error: 'Authentication required.', statusCode: 401 };
  }

  let ticketQuery = admin
    .from('support_tickets')
    .select('*')
    .eq('id', params.ticketId);

  if (params.senderRole === 'customer') {
    ticketQuery = ticketQuery.eq('user_id', params.customerUserId!);
  }

  const { data: currentTicket, error: fetchErr } = await ticketQuery.maybeSingle();

  if (fetchErr) {
    await recordSystemError({
      source: 'database',
      severity: 'error',
      code: 'SUPPORT_TICKET_OWNER_LOOKUP_FAILED',
      message: 'The owner-scoped support ticket lookup failed before a message was appended.',
      route: '/api/support/[id]/messages',
      requestId: params.requestId,
      userId: params.customerUserId || params.agentUserId || null,
      details: { databaseCode: fetchErr.code || 'SUPPORT_TICKET_LOOKUP_FAILED' },
    });
    return {
      success: false,
      error: 'Support ticket details are temporarily unavailable. Please retry.',
      statusCode: 503,
    };
  }

  if (!currentTicket) {
    return { success: false, error: 'Ticket not found.', statusCode: 404 };
  }

  // Anti-IDOR check for customer sender
  if (params.senderRole === 'customer' && params.customerUserId) {
    if (currentTicket.user_id !== params.customerUserId) {
      return { success: false, error: 'Access denied. You do not own this ticket.', statusCode: 403 };
    }
  }

  // 2. Locate or create conversation for the ticket
  let convId: string | null = null;
  const { data: convRows, error: conversationLookupError } = await admin
    .from('support_conversations')
    .select('id, channel, telegram_chat_id')
    .eq('ticket_id', params.ticketId)
    .limit(1);

  if (conversationLookupError) {
    await recordSystemError({
      source: 'database',
      severity: 'error',
      code: 'SUPPORT_CONVERSATION_LOOKUP_FAILED',
      message: 'The support conversation lookup failed while appending a message.',
      route: '/api/support/[id]/messages',
      userId: params.customerUserId || params.agentUserId || null,
    });
    return {
      success: false,
      error: 'Support conversation replies are unavailable until the support-chat database migration is applied.',
      statusCode: 503,
    };
  }

  if (convRows && convRows.length > 0) {
    convId = convRows[0].id;
  } else {
    // Create conversation on demand
    const { data: newConv, error: createConversationError } = await admin
      .from('support_conversations')
      .insert({
        ticket_id: params.ticketId,
        channel,
        created_at: nowIso,
        updated_at: nowIso,
      })
      .select('id')
      .single();

    if (createConversationError) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'SUPPORT_CONVERSATION_CREATE_FAILED',
        message: 'A support conversation could not be initialized for a ticket reply.',
        route: '/api/support/[id]/messages',
        userId: params.customerUserId || params.agentUserId || null,
      });
    }

    if (newConv?.id) {
      convId = newConv.id;
    }
  }

  if (!convId) {
    await recordSystemError({
      source: 'database',
      severity: 'error',
      code: 'SUPPORT_CONVERSATION_ID_MISSING',
      message: 'A support conversation could not be resolved for a ticket reply.',
      route: '/api/support/[id]/messages',
      userId: params.customerUserId || params.agentUserId || null,
    });
    return { success: false, error: 'Failed to access or initialize conversation thread for ticket.', statusCode: 500 };
  }

  // 3. Insert message
  const { data: msgData, error: msgErr } = await admin
    .from('support_chat_messages')
    .insert({
      conversation_id: convId,
      sender_role: params.senderRole,
      sender_channel: channel,
      message_text: params.messageText,
      created_at: nowIso,
    })
    .select('id')
    .single();

  if (msgErr || !msgData?.id) {
    await recordSystemError({
      source: 'database',
      severity: 'error',
      code: 'SUPPORT_MESSAGE_INSERT_FAILED',
      message: 'A validated support message could not be persisted.',
      route: '/api/support/[id]/messages',
      userId: params.customerUserId || params.agentUserId || null,
    });
    return {
      success: false,
      error: 'Support conversation storage is unavailable. Please try again later.',
      statusCode: 503,
    };
  }

  // 4. Update ticket lifecycle
  const ticketUpdates: Database['public']['Tables']['support_tickets']['Update'] = { updated_at: nowIso };

  // If human agent replies, record first response if not already recorded and update status
  if (params.senderRole === 'agent') {
    if (!currentTicket.first_human_response_at) {
      ticketUpdates.first_human_response_at = nowIso;
    }
    
    if (params.updateStatus) {
      ticketUpdates.status = params.updateStatus;
    } else if (currentTicket.status !== 'closed' && currentTicket.status !== 'resolved') {
      ticketUpdates.status = 'waiting_customer';
    }

    if (params.agentUserId) {
      await logAdminAction({
        adminUserId: params.agentUserId,
        action: 'support_agent_reply_sent',
        metadata: {
          ticketId: params.ticketId,
          messageId: msgData.id,
          firstHumanResponseRecorded: !currentTicket.first_human_response_at,
          agentEmail: params.userEmail,
        },
      });
    }
  } else if (params.senderRole === 'customer') {
    // Customer reply moves ticket back to in_progress / open if waiting
    if (params.updateStatus) {
      ticketUpdates.status = params.updateStatus;
    } else if (currentTicket.status === 'waiting_customer' || currentTicket.status === 'resolved') {
      ticketUpdates.status = 'in_progress';
    }
  }

  // Reapply the customer ownership predicate to the write itself. The initial
  // owner-scoped read is not a substitute for a scoped mutation.
  let lifecycleUpdateQuery = admin
    .from('support_tickets')
    .update(ticketUpdates)
    .eq('id', params.ticketId);

  if (params.senderRole === 'customer') {
    lifecycleUpdateQuery = lifecycleUpdateQuery.eq('user_id', params.customerUserId!);
  }

  const { data: lifecycleUpdated, error: ticketLifecycleUpdateError } = await lifecycleUpdateQuery
    .select('id')
    .maybeSingle();

  if (ticketLifecycleUpdateError || !lifecycleUpdated) {
    // The message itself is already persisted. Do not tell the client to retry
    // and risk duplicate messages; instead surface the partial failure to Admin.
    await recordSystemError({
      source: 'database',
      severity: 'warning',
      code: 'SUPPORT_TICKET_LIFECYCLE_UPDATE_FAILED',
      message: 'A support message was saved, but its owner-scoped ticket lifecycle update could not be confirmed.',
      route: '/api/support/[id]/messages',
      requestId: params.requestId,
      userId: params.customerUserId || params.agentUserId || null,
      details: { databaseCode: ticketLifecycleUpdateError?.code || (lifecycleUpdated ? null : 'NO_OWNER_SCOPED_ROW_UPDATED') },
    });
  }

  // 5. If human agent replied and ticket originates from Telegram, enqueue into telegram_outbox
  let outboxQueued = false;
  let outboxId: string | undefined = undefined;
  let outboxDeduplicated = false;

  const isTelegramTicket =
    (currentTicket as any)?.channel === 'telegram' ||
    (convRows && convRows[0] && (convRows[0] as any).channel === 'telegram');

  if (params.senderRole === 'agent' && isTelegramTicket) {
    let targetChatId: number | null = null;

    // Check conversation container first
    if (convRows && convRows[0] && (convRows[0] as any).telegram_chat_id) {
      const parsed = Number((convRows[0] as any).telegram_chat_id);
      if (!Number.isNaN(parsed) && parsed !== 0) {
        targetChatId = parsed;
      }
    }

    // Check admin_notes next
    if (!targetChatId && (currentTicket as any)?.admin_notes) {
      try {
        const parsedNotes = JSON.parse((currentTicket as any).admin_notes);
        const noteChatId = Number(parsedNotes.telegram_chat_id || parsedNotes.customer_chat_id);
        if (!Number.isNaN(noteChatId) && noteChatId !== 0) {
          targetChatId = noteChatId;
        }
      } catch {}
    }

    // Fall back to telegram_support_tickets lookup
    if (!targetChatId && (currentTicket as any)?.ticket_ref) {
      try {
        const { data: tgTicket } = await admin
          .from('telegram_support_tickets')
          .select('customer_chat_id')
          .eq('ticket_ref', (currentTicket as any).ticket_ref)
          .maybeSingle();
        if (tgTicket?.customer_chat_id) {
          const parsed = Number(tgTicket.customer_chat_id);
          if (!Number.isNaN(parsed) && parsed !== 0) {
            targetChatId = parsed;
          }
        }
      } catch {}
    }

    if (targetChatId) {
      const ticketRefLabel = (currentTicket as any).ticket_ref || params.ticketId.slice(0, 8);
      const safeReplyText = escapeHtml(params.messageText);
      const formattedHtml = `💬 <b>DocuNexa Support Reply:</b>\n\n${safeReplyText}\n\n<i>Ticket Ref: #${escapeHtml(ticketRefLabel)}</i>`;

      try {
        const outboxRes = await enqueueTelegramOutboxMessage({
          idempotencyKey: `tg_reply_msg_${msgData.id}`,
          chatId: targetChatId,
          actionType: 'send_message',
          payload: {
            text: formattedHtml,
            parse_mode: 'HTML',
            support_message_id: msgData.id,
            ticket_id: params.ticketId,
          },
          ticketId: params.ticketId,
        });

        if (outboxRes.success) {
          outboxQueued = true;
          outboxId = outboxRes.outboxId;
          outboxDeduplicated = Boolean(outboxRes.deduplicated);
        }
      } catch {
        console.error('[tg-reply] Failed to enqueue Telegram outbox reply.');
        await recordSystemError({
          source: 'api',
          severity: 'warning',
          code: 'SUPPORT_TELEGRAM_REPLY_ENQUEUE_FAILED',
          message: 'A human support reply was stored, but the Telegram delivery could not be queued.',
          route: '/api/support/[id]/messages',
          userId: params.agentUserId || null,
        });
      }
    }
  }

  return {
    success: true,
    messageId: msgData.id,
    outboxQueued,
    outboxId,
    deduplicated: outboxDeduplicated,
  };
}

/**
 * Retrieves a customer's own tickets with anti-IDOR isolation.
 */
export async function getCustomerTickets(userId: string): Promise<UnifiedTicketView[]> {
  if (!userId) return [];
  const admin = createAdminSupabaseClient();

  const { data: tickets, error } = await admin
    .from('support_tickets')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false });

  if (error || !Array.isArray(tickets)) {
    throw new Error('Customer support tickets could not be loaded.');
  }

  return tickets.map((t: any) => ({
    id: t.id,
    ticket_ref: t.ticket_ref || `DNX-${t.id.slice(0, 8).toUpperCase()}`,
    user_id: t.user_id,
    name: t.name,
    email: t.email,
    category: t.category,
    priority: t.priority || 'normal',
    status: t.status,
    subject: t.subject,
    message: t.message,
    channel: t.channel || 'web',
    assigned_to: t.assigned_to || null,
    assigned_at: t.assigned_at || null,
    first_human_response_at: t.first_human_response_at || null,
    admin_notes: null, // Private to staff; never exposed to customer
    created_at: t.created_at,
    updated_at: t.updated_at,
    sla: calculateTicketSla(t),
  }));
}

/**
 * Retrieves full ticket view with conversation messages.
 * Verifies ownership if customerUserId is passed.
 */
export async function getTicketDetailWithMessages(params: {
  ticketId: string;
  customerUserId?: string | null;
  isAdmin?: boolean;
  requestId?: string;
}): Promise<{
  ticket: UnifiedTicketView | null;
  error?: string;
  statusCode?: number;
  legacyFallbackEligible?: boolean;
}> {
  const admin = createAdminSupabaseClient();

  // 1. Fetch ticket
  let ticketQuery = admin
    .from('support_tickets')
    .select('*')
    .eq('id', params.ticketId);

  // Apply customer ownership before any private ticket row is read.
  if (!params.isAdmin) {
    if (!params.customerUserId) {
      return { ticket: null, error: 'Authentication required.', statusCode: 401 };
    }
    ticketQuery = ticketQuery.eq('user_id', params.customerUserId);
  }

  const { data: ticket, error: ticketErr } = await ticketQuery.maybeSingle();
  if (ticketErr) {
    const legacyFallbackEligible = isMissingSupportTicketsTableError(ticketErr);
    await recordSystemError({
      source: 'database',
      severity: legacyFallbackEligible ? 'warning' : 'error',
      code: legacyFallbackEligible
        ? 'SUPPORT_TICKET_CANONICAL_TABLE_MISSING'
        : 'SUPPORT_TICKET_OWNER_DETAIL_LOOKUP_FAILED',
      message: legacyFallbackEligible
        ? 'The canonical support ticket table is missing; only the Admin legacy compatibility path may be used.'
        : 'The owner-scoped support ticket detail query failed.',
      route: params.isAdmin ? '/api/admin/support/[id]' : '/api/support/[id]',
      requestId: params.requestId,
      userId: params.customerUserId || null,
      details: { databaseCode: ticketErr.code || 'SUPPORT_TICKET_DETAIL_QUERY_FAILED' },
    });
    return {
      ticket: null,
      error: legacyFallbackEligible
        ? 'Canonical support ticket storage is unavailable.'
        : 'Support ticket details are temporarily unavailable.',
      statusCode: 503,
      legacyFallbackEligible,
    };
  }
  if (!ticket) {
    // Same response for unknown and non-owned IDs prevents resource enumeration.
    return { ticket: null, error: 'Ticket not found.', statusCode: 404 };
  }

  // 2. Defense-in-depth ownership assertion after the owner-scoped query.
  if (!params.isAdmin && ticket.user_id !== params.customerUserId) {
    return { ticket: null, error: 'Ticket not found.', statusCode: 404 };
  }

  // 3. Fetch conversation and messages
  let conversation: UnifiedTicketView['conversation'] = undefined;
  const { data: convRows, error: conversationLookupError } = await admin
    .from('support_conversations')
    .select('id')
    .eq('ticket_id', params.ticketId)
    .limit(1);

  if (conversationLookupError) {
    throw new Error('Support conversation details could not be loaded.');
  }

  if (convRows && convRows.length > 0) {
    const convId = convRows[0].id;
    const { data: messages, error: messagesLookupError } = await admin
      .from('support_chat_messages')
      .select('id, conversation_id, sender_role, sender_channel, message_text, created_at')
      .eq('conversation_id', convId)
      .order('created_at', { ascending: true });

    if (messagesLookupError || !Array.isArray(messages)) {
      throw new Error('Support conversation messages could not be loaded.');
    }

    conversation = {
      id: convId,
      messages: messages.map((m: any) => ({
        id: m.id,
        conversation_id: m.conversation_id,
        sender_role: m.sender_role,
        sender_channel: m.sender_channel,
        message_text: m.message_text,
        created_at: m.created_at,
      })),
    };
  }

  // 4. Fetch assigned agent name if present and requester is admin
  let assignedAgentName: string | null = null;
  let assignedAgentEmail: string | null = null;
  if (params.isAdmin && ticket.assigned_to) {
    const { data: agentProfile, error: agentProfileError } = await admin
      .from('profiles')
      .select('email')
      .eq('id', ticket.assigned_to)
      .maybeSingle();

    if (agentProfileError) {
      throw new Error('Assigned support agent details could not be loaded.');
    }

    if (agentProfile && (agentProfile as any).email) {
      assignedAgentEmail = (agentProfile as any).email;
      assignedAgentName = (agentProfile as any).email.split('@')[0];
    }
  }

  const unified: UnifiedTicketView = {
    id: ticket.id,
    ticket_ref: ticket.ticket_ref || `DNX-${ticket.id.slice(0, 8).toUpperCase()}`,
    user_id: ticket.user_id,
    name: ticket.name,
    email: ticket.email,
    category: ticket.category,
    priority: ticket.priority || 'normal',
    status: ticket.status,
    subject: ticket.subject,
    message: ticket.message,
    channel: ticket.channel || 'web',
    assigned_to: ticket.assigned_to || null,
    assigned_agent_name: assignedAgentName,
    assigned_agent_email: assignedAgentEmail,
    assigned_at: ticket.assigned_at || null,
    first_human_response_at: ticket.first_human_response_at || null,
    admin_notes: params.isAdmin ? ticket.admin_notes : null,
    created_at: ticket.created_at,
    updated_at: ticket.updated_at,
    sla: calculateTicketSla(ticket),
    conversation,
  };

  return { ticket: unified };
}
