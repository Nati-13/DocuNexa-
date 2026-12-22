import { NextRequest, NextResponse } from 'next/server';
import { requireAdminPermission } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { logAdminAction } from '@/lib/admin/audit';
import { getTicketDetailWithMessages } from '@/lib/support';
import { calculateTicketSla } from '@/lib/support/sla';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
import { isMissingSupportTicketsTableError } from '@/lib/support/dbErrors';
import { guardApiRequest } from '@/lib/security/apiGuard';
import type { SupportStatus, SupportPriority, Database } from '@/lib/supabase/types';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-support-ticket-detail',
    maxRequests: 60,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const { profile: adminProfile } = await requireAdminPermission('support.view');
    const { id: ticketId } = await params;

    if (!ticketId) {
      return NextResponse.json({ error: 'Ticket ID is required' }, { status: 400 });
    }

    const result = await getTicketDetailWithMessages({
      ticketId,
      isAdmin: true,
      requestId,
    });

    if (result.statusCode === 503 && !result.legacyFallbackEligible) {
      return NextResponse.json({ error: 'Support ticket details are temporarily unavailable.' }, { status: 503 });
    }

    if (result.error || !result.ticket) {
      // Read historical submissions written by the pre-canonical audit-log
      // fallback. This is read-only compatibility; new tickets use support_tickets.
      const admin = createAdminSupabaseClient();
      const { data: legacyRows, error: legacyLookupError } = await admin
        .from('admin_audit_logs')
        .select('id, metadata, reason, created_at')
        .eq('action', 'support_ticket_submitted')
        .filter('metadata->>id', 'eq', ticketId)
        .limit(1);

      if (legacyLookupError) {
        await recordSystemError({
          source: 'database',
          severity: 'error',
          code: 'ADMIN_SUPPORT_LEGACY_TICKET_LOOKUP_FAILED',
          message: 'The legacy Admin support-ticket compatibility lookup failed.',
          route: '/api/admin/support/[id]',
          requestId,
          userId: adminProfile.id,
          details: { databaseCode: legacyLookupError.code || 'LEGACY_TICKET_LOOKUP_FAILED' },
        });
        return NextResponse.json({ error: 'Unable to retrieve support ticket details.' }, { status: 503 });
      }

      const legacyRow = legacyRows?.[0];
      if (!legacyRow) {
        return NextResponse.json(
          { error: result.error || 'Support ticket not found.' },
          { status: result.statusCode || 404 }
        );
      }

      const metadata = (legacyRow.metadata || {}) as Record<string, unknown>;
      const createdAt = typeof metadata.submittedAt === 'string' ? metadata.submittedAt : legacyRow.created_at;
      const status = typeof metadata.status === 'string' ? metadata.status : 'open';
      const ticket = {
        id: ticketId,
        ticket_ref: typeof metadata.ticket_ref === 'string'
          ? metadata.ticket_ref
          : typeof metadata.id === 'string' ? metadata.id : legacyRow.id,
        user_id: typeof metadata.userId === 'string' ? metadata.userId : null,
        name: typeof metadata.name === 'string' ? metadata.name : 'Anonymous',
        email: typeof metadata.email === 'string' ? metadata.email : '',
        category: typeof metadata.category === 'string' ? metadata.category : 'Other',
        priority: typeof metadata.priority === 'string' ? metadata.priority : 'normal',
        channel: typeof metadata.channel === 'string' ? metadata.channel : 'web',
        assigned_to: typeof metadata.assigned_to === 'string' ? metadata.assigned_to : null,
        assigned_at: typeof metadata.assigned_at === 'string' ? metadata.assigned_at : null,
        first_human_response_at: typeof metadata.first_human_response_at === 'string'
          ? metadata.first_human_response_at
          : null,
        subject: typeof metadata.subject === 'string' ? metadata.subject : legacyRow.reason || 'Support Request',
        message: typeof metadata.message === 'string' ? metadata.message : '',
        status,
        admin_notes: typeof metadata.admin_notes === 'string' ? metadata.admin_notes : null,
        created_at: createdAt,
        updated_at: legacyRow.created_at,
        sla: calculateTicketSla({
          created_at: createdAt,
          first_human_response_at: typeof metadata.first_human_response_at === 'string'
            ? metadata.first_human_response_at
            : null,
          status,
        }),
      };

      return NextResponse.json({ success: true, ticket });
    }

    return NextResponse.json({
      success: true,
      ticket: result.ticket,
    });
  } catch (err: any) {
    const status = err?.statusCode === 401 || err?.statusCode === 403 ? err.statusCode : 500;
    if (status === 500) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_SUPPORT_TICKET_DETAIL_REQUEST_FAILED',
        message: 'The Admin support-ticket detail endpoint failed unexpectedly.',
        route: '/api/admin/support/[id]',
        requestId,
        details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
      });
    }
    return NextResponse.json(
      { error: status === 500 ? 'Unable to retrieve support ticket details.' : (err.message || 'Access denied.') },
      { status }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['PATCH'],
    maxBodyBytes: 16 * 1024,
    rateLimitAction: 'admin-support-ticket-update',
    maxRequests: 20,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const { profile: adminProfile } = await requireAdminPermission('support.manage');
    const { id: ticketId } = await params;

    if (!ticketId) {
      return NextResponse.json({ error: 'Ticket ID is required' }, { status: 400 });
    }

    const payload = await req.json().catch(() => null);
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
      return NextResponse.json({ error: 'Invalid support ticket update.' }, { status: 400 });
    }
    const body: Record<string, unknown> = payload;
    const newStatus = body.status;
    const newPriority = body.priority;
    const assignedTo = body.assigned_to !== undefined ? body.assigned_to : body.assignedTo;
    const adminNotes = body.adminNotes !== undefined ? body.adminNotes : body.admin_notes;

    const allowedStatuses: SupportStatus[] = ['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'];
    if (newStatus !== undefined && (typeof newStatus !== 'string' || !allowedStatuses.includes(newStatus as SupportStatus))) {
      return NextResponse.json({ error: `Invalid status. Allowed: ${allowedStatuses.join(', ')}` }, { status: 400 });
    }

    const allowedPriorities: SupportPriority[] = ['normal', 'high', 'urgent'];
    if (newPriority !== undefined && (typeof newPriority !== 'string' || !allowedPriorities.includes(newPriority as SupportPriority))) {
      return NextResponse.json({ error: `Invalid priority. Allowed: ${allowedPriorities.join(', ')}` }, { status: 400 });
    }

    if (assignedTo !== undefined && assignedTo !== null && typeof assignedTo !== 'string') {
      return NextResponse.json({ error: 'Invalid assignee.' }, { status: 400 });
    }
    if (adminNotes !== undefined && adminNotes !== null && (typeof adminNotes !== 'string' || adminNotes.length > 5000)) {
      return NextResponse.json({ error: 'Admin notes must be text no longer than 5,000 characters.' }, { status: 400 });
    }
    if (newStatus === undefined && newPriority === undefined && assignedTo === undefined && adminNotes === undefined) {
      return NextResponse.json({ error: 'No support ticket changes were provided.' }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    const nowIso = new Date().toISOString();

    // 1. Fetch current ticket to compare changes. Only a genuine missing
    // canonical table is allowed to use the legacy audit-log compatibility path.
    const { data: existingTicket, error: existingTicketError } = await admin
      .from('support_tickets')
      .select('*')
      .eq('id', ticketId)
      .maybeSingle();

    if (existingTicketError && !isMissingSupportTicketsTableError(existingTicketError)) {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'ADMIN_SUPPORT_TICKET_UPDATE_LOOKUP_FAILED',
        message: 'The Admin support-ticket lookup failed before an update.',
        route: '/api/admin/support/[id]',
        requestId,
        userId: adminProfile.id,
        details: { databaseCode: existingTicketError.code || 'SUPPORT_TICKET_LOOKUP_FAILED' },
      });
      return NextResponse.json({ error: 'Support ticket update is temporarily unavailable.' }, { status: 503 });
    }

    // The live Production schema is older than Staging. Reject fields that
    // do not exist there instead of letting the UI imply that they were saved.
    if (existingTicket) {
      const unsupportedFields: string[] = [];
      if (
        newPriority !== undefined &&
        !('priority' in existingTicket) &&
        newPriority !== 'normal'
      ) unsupportedFields.push('priority');
      if (
        assignedTo !== undefined &&
        !('assigned_to' in existingTicket) &&
        assignedTo !== null &&
        assignedTo !== ''
      ) unsupportedFields.push('assignment');
      if (newStatus === 'waiting_customer' && !('first_human_response_at' in existingTicket)) {
        unsupportedFields.push('waiting_customer status');
      }
      if (unsupportedFields.length > 0) {
        return NextResponse.json(
          { error: `This database schema does not support ${unsupportedFields.join(' and ')} yet. Apply the support-ticket schema migration before changing these fields.` },
          { status: 409 }
        );
      }
    }

    // 2. Prepare updates
    const updates: Database['public']['Tables']['support_tickets']['Update'] = { updated_at: nowIso };
    if (newStatus !== undefined) updates.status = newStatus as SupportStatus;
    if (newPriority !== undefined && existingTicket && 'priority' in existingTicket) {
      updates.priority = newPriority as SupportPriority;
    }
    if (adminNotes !== undefined) updates.admin_notes = adminNotes as string | null;
    if (assignedTo !== undefined && existingTicket && 'assigned_to' in existingTicket) {
      updates.assigned_to = assignedTo ? (assignedTo as string) : null;
      updates.assigned_at = assignedTo ? nowIso : null;
    }

    // 3. Update canonical support_tickets only when the canonical row was read.
    // A real database outage is not permission to switch to the legacy write path.
    let updatedTicket: any = null;
    let canonicalUpdateError: any = null;

    if (existingTicket) {
      try {
        const { data, error } = await admin
          .from('support_tickets')
          .update(updates)
          .eq('id', ticketId)
          .select('*')
          .maybeSingle();

        if (error) canonicalUpdateError = error;
        else if (data) updatedTicket = data;
      } catch (error) {
        canonicalUpdateError = error;
      }

      if (canonicalUpdateError && !isMissingSupportTicketsTableError(canonicalUpdateError)) {
        await recordSystemError({
          source: 'database',
          severity: 'error',
          code: 'ADMIN_SUPPORT_TICKET_UPDATE_PERSISTENCE_FAILED',
          message: 'The canonical Admin support-ticket update failed.',
          route: '/api/admin/support/[id]',
          requestId,
          userId: adminProfile.id,
          details: { databaseCode: canonicalUpdateError.code || 'SUPPORT_TICKET_UPDATE_FAILED' },
        });
        return NextResponse.json({ error: 'Unable to persist the support ticket update.' }, { status: 503 });
      }

      if (!updatedTicket && !canonicalUpdateError) {
        return NextResponse.json({ error: 'Support ticket not found.' }, { status: 404 });
      }
    }

    // 4. Update the legacy fallback record only when it exists, and verify persistence.
    let fallbackLookupError: unknown = null;
    let fallbackRecordFound = false;
    if (!updatedTicket) {
      try {
        const { data: existingRows, error: lookupError } = await admin
          .from('admin_audit_logs')
          .select('id, metadata')
          .eq('action', 'support_ticket_submitted')
          .filter('metadata->>id', 'eq', ticketId)
          .limit(1);

        if (lookupError) {
          fallbackLookupError = lookupError;
        } else if (existingRows && existingRows.length > 0) {
          fallbackRecordFound = true;
          const row = existingRows[0];
          const currentMeta = (row.metadata as Record<string, any>) || {};
          const updatedMeta = {
            ...currentMeta,
            status: newStatus !== undefined ? newStatus : currentMeta.status || 'open',
            priority: newPriority !== undefined ? newPriority : currentMeta.priority || 'normal',
            assigned_to: assignedTo !== undefined ? (assignedTo || null) : currentMeta.assigned_to,
            assigned_at: assignedTo !== undefined ? (assignedTo ? nowIso : null) : currentMeta.assigned_at,
            admin_notes: adminNotes !== undefined ? adminNotes : currentMeta.admin_notes,
            updated_at: nowIso,
          };
          const { data: updatedRow, error: fallbackUpdateError } = await admin
            .from('admin_audit_logs')
            .update({ metadata: updatedMeta })
            .eq('id', row.id)
            .select('id, metadata')
            .maybeSingle();

          if (fallbackUpdateError) {
            fallbackLookupError = fallbackUpdateError;
          } else if (updatedRow) {
            updatedTicket = {
              id: ticketId,
              ...(updatedRow.metadata as Record<string, unknown>),
            };
          }
        }
      } catch (error) {
        fallbackLookupError = error;
      }
    }

    if (!updatedTicket) {
      if (fallbackLookupError) {
        await recordSystemError({
          source: 'database',
          severity: 'error',
          code: 'ADMIN_SUPPORT_LEGACY_TICKET_UPDATE_FAILED',
          message: 'The legacy Admin support-ticket lookup or update failed.',
          route: '/api/admin/support/[id]',
          requestId,
          userId: adminProfile.id,
          details: {
            databaseCode: (fallbackLookupError as any)?.code || 'LEGACY_TICKET_UPDATE_FAILED',
          },
        });
        return NextResponse.json({ error: 'Unable to persist the support ticket update.' }, { status: 503 });
      }
      if (fallbackRecordFound) {
        return NextResponse.json({ error: 'Unable to persist the support ticket update.' }, { status: 503 });
      }
      return NextResponse.json({ error: 'Support ticket not found.' }, { status: 404 });
    }

    // 5. Emit granular audit logs for each changed attribute
    if (newStatus && (!existingTicket || existingTicket.status !== newStatus)) {
      await logAdminAction({
        adminUserId: adminProfile.id,
        action: 'support_ticket_status_updated',
        metadata: {
          ticketId,
          previousStatus: existingTicket?.status || null,
          newStatus,
        },
      });
    }

    if (newPriority && existingTicket && 'priority' in existingTicket && existingTicket.priority !== newPriority) {
      await logAdminAction({
        adminUserId: adminProfile.id,
        action: 'support_ticket_priority_updated',
        metadata: {
          ticketId,
          previousPriority: existingTicket?.priority || 'normal',
          newPriority,
        },
      });
    }

    if (assignedTo !== undefined && existingTicket && 'assigned_to' in existingTicket && existingTicket.assigned_to !== assignedTo) {
      await logAdminAction({
        adminUserId: adminProfile.id,
        action: 'support_ticket_assigned',
        metadata: {
          ticketId,
          previousAssignedTo: existingTicket?.assigned_to || null,
          newAssignedTo: assignedTo || null,
        },
      });
    }

    if (adminNotes !== undefined && (!existingTicket || existingTicket.admin_notes !== adminNotes)) {
      await logAdminAction({
        adminUserId: adminProfile.id,
        action: 'support_ticket_note_added',
        metadata: {
          ticketId,
        },
      });
    }

    // General audit action
    await logAdminAction({
      adminUserId: adminProfile.id,
      action: 'support_ticket_updated',
      metadata: {
        ticketId,
        status: newStatus,
        priority: newPriority,
        assignedTo,
        adminNotesChanged: adminNotes !== undefined,
      },
    });

    return NextResponse.json({
      success: true,
      ticket: updatedTicket,
      message: 'Support ticket updated successfully.',
    });
  } catch (err: any) {
    const status = err?.statusCode === 401 || err?.statusCode === 403 ? err.statusCode : 500;
    if (status === 500) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_SUPPORT_TICKET_UPDATE_UNEXPECTED_FAILURE',
        message: 'The Admin support-ticket update endpoint failed unexpectedly.',
        route: '/api/admin/support/[id]',
        requestId,
        details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
      });
    }
    return NextResponse.json(
      { error: status === 500 ? 'Unable to update the support ticket.' : (err.message || 'Access denied.') },
      { status }
    );
  }
}
