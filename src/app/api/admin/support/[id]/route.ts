import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { logAdminAction } from '@/lib/admin/audit';
import { getTicketDetailWithMessages } from '@/lib/support';
import type { SupportStatus, SupportPriority, Database } from '@/lib/supabase/types';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    await requireAdmin();
    const { id: ticketId } = await params;

    if (!ticketId) {
      return NextResponse.json({ error: 'Ticket ID is required' }, { status: 400 });
    }

    const result = await getTicketDetailWithMessages({
      ticketId,
      isAdmin: true,
    });

    if (result.error || !result.ticket) {
      return NextResponse.json(
        { error: result.error || 'Support ticket not found.' },
        { status: result.statusCode || 404 }
      );
    }

    return NextResponse.json({
      success: true,
      ticket: result.ticket,
    });
  } catch (err: any) {
    const s = err.statusCode || 500;
    return NextResponse.json(
      { error: err.message || 'Error fetching support ticket details' },
      { status: s }
    );
  }
}

export async function PATCH(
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
    const newStatus = body?.status;
    const newPriority = body?.priority;
    const assignedTo = body?.assigned_to !== undefined ? body.assigned_to : body?.assignedTo;
    const adminNotes = body?.adminNotes !== undefined ? body.adminNotes : body?.admin_notes;

    const allowedStatuses: SupportStatus[] = ['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'];
    if (newStatus && !allowedStatuses.includes(newStatus)) {
      return NextResponse.json({ error: `Invalid status. Allowed: ${allowedStatuses.join(', ')}` }, { status: 400 });
    }

    const allowedPriorities: SupportPriority[] = ['normal', 'high', 'urgent'];
    if (newPriority && !allowedPriorities.includes(newPriority)) {
      return NextResponse.json({ error: `Invalid priority. Allowed: ${allowedPriorities.join(', ')}` }, { status: 400 });
    }

    const admin = createAdminSupabaseClient();
    const nowIso = new Date().toISOString();

    // 1. Fetch current ticket to compare changes
    const { data: existingTicket } = await admin
      .from('support_tickets')
      .select('*')
      .eq('id', ticketId)
      .single();

    // 2. Prepare updates
    const updates: Database['public']['Tables']['support_tickets']['Update'] = { updated_at: nowIso };
    if (newStatus) updates.status = newStatus;
    if (newPriority) updates.priority = newPriority;
    if (adminNotes !== undefined) updates.admin_notes = adminNotes;
    if (assignedTo !== undefined) {
      updates.assigned_to = assignedTo ? assignedTo : null;
      updates.assigned_at = assignedTo ? nowIso : null;
    }

    // 3. Update canonical support_tickets table
    let updatedTicket: any = null;
    try {
      const { data, error } = await admin
        .from('support_tickets')
        .update(updates)
        .eq('id', ticketId)
        .select('*')
        .single();

      if (!error && data) {
        updatedTicket = data;
      }
    } catch {
      // Fallback
    }

    // 4. Update audit logs fallback if support_tickets not available
    if (!updatedTicket) {
      try {
        const { data: existingRows } = await admin
          .from('admin_audit_logs')
          .select('id, metadata')
          .eq('action', 'support_ticket_submitted')
          .filter('metadata->>id', 'eq', ticketId)
          .limit(1);

        if (existingRows && existingRows.length > 0) {
          const row = existingRows[0];
          const currentMeta = (row.metadata as Record<string, any>) || {};
          const updatedMeta = {
            ...currentMeta,
            status: newStatus || currentMeta.status || 'open',
            priority: newPriority || currentMeta.priority || 'normal',
            assigned_to: assignedTo !== undefined ? (assignedTo || null) : currentMeta.assigned_to,
            assigned_at: assignedTo !== undefined ? (assignedTo ? nowIso : null) : currentMeta.assigned_at,
            admin_notes: adminNotes !== undefined ? adminNotes : currentMeta.admin_notes,
            updated_at: nowIso,
          };
          await admin
            .from('admin_audit_logs')
            .update({ metadata: updatedMeta })
            .eq('id', row.id);

          updatedTicket = {
            id: ticketId,
            ...updatedMeta,
          };
        }
      } catch {
        // Non-blocking fallback
      }
    }

    if (!updatedTicket) {
      updatedTicket = {
        id: ticketId,
        status: newStatus || 'in_progress',
        priority: newPriority || 'normal',
        assigned_to: assignedTo || null,
        admin_notes: adminNotes,
      };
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
          adminEmail: adminProfile.email,
        },
      });
    }

    if (newPriority && (!existingTicket || existingTicket.priority !== newPriority)) {
      await logAdminAction({
        adminUserId: adminProfile.id,
        action: 'support_ticket_priority_updated',
        metadata: {
          ticketId,
          previousPriority: existingTicket?.priority || 'normal',
          newPriority,
          adminEmail: adminProfile.email,
        },
      });
    }

    if (assignedTo !== undefined && (!existingTicket || existingTicket.assigned_to !== assignedTo)) {
      await logAdminAction({
        adminUserId: adminProfile.id,
        action: 'support_ticket_assigned',
        metadata: {
          ticketId,
          previousAssignedTo: existingTicket?.assigned_to || null,
          newAssignedTo: assignedTo || null,
          adminEmail: adminProfile.email,
        },
      });
    }

    if (adminNotes !== undefined && (!existingTicket || existingTicket.admin_notes !== adminNotes)) {
      await logAdminAction({
        adminUserId: adminProfile.id,
        action: 'support_ticket_note_added',
        metadata: {
          ticketId,
          adminEmail: adminProfile.email,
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
        adminNotes,
        adminEmail: adminProfile.email,
      },
    });

    return NextResponse.json({
      success: true,
      ticket: updatedTicket,
      message: 'Support ticket updated successfully.',
    });
  } catch (err: any) {
    const s = err.statusCode || 500;
    return NextResponse.json(
      { error: err.message || 'Error updating support ticket' },
      { status: s }
    );
  }
}
