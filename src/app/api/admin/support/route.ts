import { NextRequest, NextResponse } from 'next/server';
import { requireAdminPermission } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { guardApiRequest } from '@/lib/security/apiGuard';
import { calculateTicketSla, SLA_REMINDER_DISCLAIMER } from '@/lib/support/sla';
import { buildLiteralSearchPattern } from '@/lib/security/search';
import { isMissingSupportTicketsTableError } from '@/lib/support/dbErrors';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-support-get',
    maxRequests: 60,
    windowSeconds: 60,
  });

  if (errorResponse) {
    return errorResponse;
  }

  let canonicalTicketQueryError: unknown = null;

  try {
    await requireAdminPermission('support.view');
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

    // 1. Try querying support_tickets. All user-entered search text is passed
    // as a bound ilike value, never concatenated into PostgREST filter syntax.
    try {
      const makeTicketQuery = (): any => {
        let query = admin
          .from('support_tickets')
          .select('*')
          .order('created_at', { ascending: false });

        // Only use columns guaranteed by the original Production support schema.
        // Newer fields are normalized and filtered after retrieval.
        return query;
      };

      const pattern = buildLiteralSearchPattern(search);
      if (pattern) {
        const matches = await Promise.all(
          (['subject', 'email', 'name'] as const).map((column) =>
            makeTicketQuery().ilike(column, pattern)
          )
        );
        const failed = matches.find((result) => result.error);
        if (failed) {
          canonicalTicketQueryError = failed.error;
          throw new Error('Support ticket search failed.');
        }
        const unique = new Map<string, any>();
        for (const result of matches) {
          for (const ticket of result.data || []) unique.set(ticket.id, ticket);
        }
        rawTickets = [...unique.values()].sort((a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
        );
      } else {
        const { data, error } = await makeTicketQuery();
        if (error) {
          canonicalTicketQueryError = error;
          throw new Error('Support ticket query failed.');
        }
        rawTickets = Array.isArray(data) ? data : [];
      }
      source = 'tickets';

      // Retain visibility of historical intake records created by the old
      // audit-log fallback. New submissions are never written there.
      const { data: legacyAuditLogs, error: legacyAuditLogsError } = await admin
        .from('admin_audit_logs')
        .select('id, metadata, reason, created_at')
        .eq('action', 'support_ticket_submitted')
        .order('created_at', { ascending: false });
      if (legacyAuditLogsError) {
        await recordSystemError({
          source: 'database',
          severity: 'error',
          code: 'ADMIN_SUPPORT_LEGACY_AUDIT_QUERY_FAILED',
          message: 'The Admin support endpoint could not load historical support submissions.',
          route: '/api/admin/support',
          requestId,
          details: { databaseCode: legacyAuditLogsError.code || 'LEGACY_AUDIT_QUERY_FAILED' },
        });
        return NextResponse.json({ error: 'Unable to load support ticket history.' }, { status: 503 });
      }
      const existingTicketIds = new Set(rawTickets.map((ticket) => String(ticket.id)));
      const historicalTickets = (legacyAuditLogs || []).map((log: any) => {
        const metadata = log.metadata || {};
        return {
          id: String(metadata.id || log.id),
          ticket_ref: metadata.ticket_ref || metadata.id || log.id,
          user_id: metadata.userId || null,
          name: metadata.name || 'Anonymous',
          email: metadata.email || '',
          category: metadata.category || 'Other',
          priority: metadata.priority || 'normal',
          channel: metadata.channel || 'web',
          assigned_to: metadata.assigned_to || null,
          assigned_at: metadata.assigned_at || null,
          first_human_response_at: metadata.first_human_response_at || null,
          subject: metadata.subject || log.reason || 'Support Request',
          message: metadata.message || '',
          status: metadata.status || 'open',
          admin_notes: metadata.admin_notes || null,
          created_at: metadata.submittedAt || log.created_at,
          updated_at: log.created_at,
        };
      });
      for (const historicalTicket of historicalTickets) {
        if (!existingTicketIds.has(String(historicalTicket.id))) {
          rawTickets.push(historicalTicket);
        }
      }

      // Normalize rows from the original Production schema to the unified UI
      // shape. Do not query optional columns until their migrations exist.
      rawTickets = rawTickets.map((ticket) => ({
        ...ticket,
        ticket_ref: ticket.ticket_ref || `DNX-${String(ticket.id).slice(0, 8).toUpperCase()}`,
        priority: ticket.priority || 'normal',
        channel: ticket.channel || 'web',
        assigned_to: ticket.assigned_to || null,
        assigned_at: ticket.assigned_at || null,
        first_human_response_at: ticket.first_human_response_at || null,
        admin_notes: ticket.admin_notes || null,
      }));

      // Apply UI filters to the normalized rows so legacy schemas never issue
      // PostgREST filters against columns that have not been migrated yet.
      if (status && status !== 'all') rawTickets = rawTickets.filter((ticket) => ticket.status === status);
      if (priority && priority !== 'all') rawTickets = rawTickets.filter((ticket) => ticket.priority === priority);
      if (channel && channel !== 'all') rawTickets = rawTickets.filter((ticket) => ticket.channel === channel);
      if (assignedTo && assignedTo !== 'all') {
        rawTickets = rawTickets.filter((ticket) =>
          assignedTo === 'unassigned' ? !ticket.assigned_to : ticket.assigned_to === assignedTo
        );
      }
      if (category && category !== 'all') rawTickets = rawTickets.filter((ticket) => ticket.category === category);
    } catch {
      if (!isMissingSupportTicketsTableError(canonicalTicketQueryError)) {
        const databaseError = canonicalTicketQueryError as { code?: string } | null;
        await recordSystemError({
          source: 'database',
          severity: 'error',
          code: 'ADMIN_SUPPORT_CANONICAL_QUERY_FAILED',
          message: 'The Admin support ticket query failed; fallback data was not substituted for an unknown database failure.',
          route: '/api/admin/support',
          requestId,
          details: { databaseCode: databaseError?.code || 'SUPPORT_QUERY_FAILED' },
        });
        return NextResponse.json({ error: 'Unable to load support tickets.' }, { status: 503 });
      }
      source = 'audit_logs';
    }

    // 2. Fallback: Query audit logs only when the canonical support table is unavailable.
    if (rawTickets.length === 0 && source !== 'tickets') {
      let auditQuery = admin
        .from('admin_audit_logs')
        .select('*')
        .eq('action', 'support_ticket_submitted')
        .order('created_at', { ascending: false });

      const { data: auditLogs, error: auditErr } = await auditQuery;

      if (auditErr) {
        await recordSystemError({
          source: 'database',
          severity: 'error',
          code: 'ADMIN_SUPPORT_AUDIT_FALLBACK_FAILED',
          message: 'The Admin support fallback query failed.',
          route: '/api/admin/support',
          requestId,
          details: { databaseCode: auditErr.code || 'AUDIT_FALLBACK_FAILED' },
        });
        return NextResponse.json({ error: 'Unable to load support tickets.' }, { status: 503 });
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
    if (s !== 401 && s !== 403) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_SUPPORT_LIST_REQUEST_FAILED',
        message: 'The Admin support list request failed unexpectedly.',
        route: '/api/admin/support',
        requestId,
      });
    }
    return NextResponse.json(
      { error: s === 401 || s === 403 ? err.message : 'Unable to load support tickets.' },
      { status: s }
    );
  }
}
