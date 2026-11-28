import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { guardApiRequest } from '@/lib/security/apiGuard';
import { calculateTicketSla, SLA_REMINDER_DISCLAIMER } from '@/lib/support/sla';
import type { SupportStatus, SupportCategory, SupportPriority } from '@/lib/supabase/types';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { errorResponse } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-support-get',
    maxRequests: 60,
    windowSeconds: 60,
  });

  if (errorResponse) {
    return errorResponse;
  }

  try {
    await requireAdmin();
    const admin = createAdminSupabaseClient();

    const searchParams = req.nextUrl.searchParams;
    const search = (searchParams.get('search') || '').trim();
    const status = searchParams.get('status');
    const priority = searchParams.get('priority');
    const channel = searchParams.get('channel');
    const assignedTo = searchParams.get('assigned_to');
    const slaFilter = searchParams.get('sla');
    const category = searchParams.get('category');

    let rawTickets: any[] = [];
    let source: 'tickets' | 'audit_logs' = 'tickets';

    // 1. Try querying support_tickets table
    try {
      let query = admin
        .from('support_tickets')
        .select('*')
        .order('created_at', { ascending: false });

      if (status && status !== 'all') {
        query = query.eq('status', status as SupportStatus);
      }

      if (priority && priority !== 'all') {
        query = query.eq('priority', priority as SupportPriority);
      }

      if (channel && channel !== 'all') {
        query = query.eq('channel', channel as 'web' | 'widget' | 'telegram');
      }

      if (assignedTo && assignedTo !== 'all') {
        if (assignedTo === 'unassigned') {
          query = query.is('assigned_to', null);
        } else {
          query = query.eq('assigned_to', assignedTo);
        }
      }

      if (category && category !== 'all') {
        query = query.eq('category', category as SupportCategory);
      }

      if (search) {
        query = query.or(`subject.ilike.%${search}%,email.ilike.%${search}%,name.ilike.%${search}%`);
      }

      const { data, error } = await query;

      if (!error && Array.isArray(data)) {
        rawTickets = data;
        source = 'tickets';
      }
    } catch {
      // Fallback
    }

    // 2. Fallback: Query admin_audit_logs if support_tickets query yielded nothing / failed
    if (rawTickets.length === 0 && source !== 'tickets') {
      let auditQuery = admin
        .from('admin_audit_logs')
        .select('*')
        .eq('action', 'support_ticket_submitted')
        .order('created_at', { ascending: false });

      const { data: auditLogs, error: auditErr } = await auditQuery;

      if (auditErr) {
        return NextResponse.json({ error: auditErr.message }, { status: 500 });
      }

      const fallbackTickets = (auditLogs || []).map((log: any) => {
        const meta = log.metadata || {};
        return {
          id: meta.id || log.id,
          ticket_ref: meta.ticket_ref || meta.id || log.id,
          user_id: meta.userId || log.admin_user_id || null,
          name: meta.name || 'Anonymous',
          email: meta.email || '',
          category: meta.category || 'Other',
          priority: meta.priority || 'normal',
          channel: meta.channel || 'web',
          assigned_to: meta.assigned_to || null,
          assigned_at: meta.assigned_at || null,
          first_human_response_at: meta.first_human_response_at || null,
          subject: meta.subject || log.reason || 'Support Request',
          message: meta.message || '',
          status: meta.status || 'open',
          admin_notes: meta.admin_notes || null,
          created_at: meta.submittedAt || log.created_at,
          updated_at: log.created_at,
        };
      });

      let filtered = fallbackTickets;
      if (status && status !== 'all') {
        filtered = filtered.filter((t) => t.status === status);
      }
      if (priority && priority !== 'all') {
        filtered = filtered.filter((t) => t.priority === priority);
      }
      if (channel && channel !== 'all') {
        filtered = filtered.filter((t) => t.channel === channel);
      }
      if (assignedTo && assignedTo !== 'all') {
        if (assignedTo === 'unassigned') {
          filtered = filtered.filter((t) => !t.assigned_to);
        } else {
          filtered = filtered.filter((t) => t.assigned_to === assignedTo);
        }
      }
      if (category && category !== 'all') {
        filtered = filtered.filter((t) => t.category === category);
      }
      if (search) {
        const sLower = search.toLowerCase();
        filtered = filtered.filter(
          (t) =>
            t.subject.toLowerCase().includes(sLower) ||
            t.email.toLowerCase().includes(sLower) ||
            t.name.toLowerCase().includes(sLower)
        );
      }
      rawTickets = filtered;
      source = 'audit_logs';
    }

    // 3. Enrich with SLA calculations
    const enrichedTickets = rawTickets.map((t) => {
      const sla = calculateTicketSla(t);
      return {
        ...t,
        sla,
      };
    });

    // 4. Compute metrics across all enriched tickets (before SLA filter)
    const metrics = {
      total: enrichedTickets.length,
      open: enrichedTickets.filter((t) => t.status === 'open').length,
      in_progress: enrichedTickets.filter((t) => t.status === 'in_progress').length,
      waiting_customer: enrichedTickets.filter((t) => t.status === 'waiting_customer').length,
      resolved_closed: enrichedTickets.filter((t) => t.status === 'resolved' || t.status === 'closed').length,
      approaching_sla: enrichedTickets.filter((t) => t.sla.status === 'approaching_target').length,
      overdue_sla: enrichedTickets.filter((t) => t.sla.status === 'overdue').length,
      disclaimer: SLA_REMINDER_DISCLAIMER,
    };

    // 5. Apply SLA filter if requested
    let resultTickets = enrichedTickets;
    if (slaFilter && slaFilter !== 'all') {
      resultTickets = resultTickets.filter((t) => t.sla.status === slaFilter);
    }

    return NextResponse.json({
      success: true,
      source,
      tickets: resultTickets,
      metrics,
    });
  } catch (err: any) {
    const s = err.statusCode || 500;
    return NextResponse.json(
      { error: err.message || 'Error fetching support tickets' },
      { status: s }
    );
  }
}
