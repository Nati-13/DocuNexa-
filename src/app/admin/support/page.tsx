'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  LifeBuoy,
  Search,
  CheckCircle2,
  Clock,
  AlertCircle,
  AlertTriangle,
  Loader2,
  X,
  Mail,
  Send,
  ExternalLink,
  RefreshCw,
  Bot,
  BellRing,
  RotateCcw,
  Sparkles,
  ShieldCheck,
  Radio,
  UserCheck,
  UserPlus,
  MessageSquare,
  Flame,
  Info,
} from 'lucide-react';
import { TELEGRAM_BOT_HANDLE, TELEGRAM_BOT_URL } from '@/lib/telegram/constants';

interface Agent {
  id: string;
  name: string;
  email: string;
}

interface MessageItem {
  id: string;
  sender_role: 'customer' | 'agent' | 'system' | 'ai';
  sender_channel: 'web' | 'widget' | 'telegram';
  message_text: string;
  created_at: string;
}

export default function AdminSupportInboxPage() {
  const [tickets, setTickets] = useState<any[]>([]);
  const [metrics, setMetrics] = useState<any>(null);
  const [agents, setAgents] = useState<Agent[]>([]);
  const [agentsError, setAgentsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [slaFilter, setSlaFilter] = useState('all');
  const [channelFilter, setChannelFilter] = useState('all');
  const [categoryFilter, setCategoryFilter] = useState('all');

  // Selected ticket for modal
  const [selectedTicket, setSelectedTicket] = useState<any | null>(null);
  const [ticketDetailsLoading, setTicketDetailsLoading] = useState(false);
  const [ticketDetailsError, setTicketDetailsError] = useState<string | null>(null);
  const [conversationMessages, setConversationMessages] = useState<MessageItem[]>([]);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [replyStatus, setReplyStatus] = useState<string>('waiting_customer');

  // Ticket editing state
  const [updating, setUpdating] = useState(false);
  const [updateStatus, setUpdateStatus] = useState<string>('open');
  const [updatePriority, setUpdatePriority] = useState<string>('normal');
  const [updateAssignedTo, setUpdateAssignedTo] = useState<string>('');
  const [adminNotes, setAdminNotes] = useState<string>('');
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Telegram Integration State
  const [tgData, setTgData] = useState<any>(null);
  const [tgLoading, setTgLoading] = useState(false);
  const [tgActionLoading, setTgActionLoading] = useState<string | null>(null);
  const [actionAlert, setActionAlert] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [showTgConsole, setShowTgConsole] = useState(false);

  const fetchTelegramDiagnostics = useCallback(async () => {
    setTgLoading(true);
    try {
      const res = await fetch('/api/admin/support/telegram');
      if (res.ok) {
        const data = await res.json();
        setTgData(data);
      }
    } catch {
      // Non-blocking
    } finally {
      setTgLoading(false);
    }
  }, []);

  const fetchAgents = useCallback(async () => {
    setAgentsError(null);
    try {
      const res = await fetch('/api/admin/support/agents');
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Unable to load the support-agent directory.');
      setAgents(data.agents || []);
    } catch (error: any) {
      setAgentsError(error?.message || 'Unable to load the support-agent directory.');
    }
  }, []);

  const handleTelegramAction = async (action: string, payload: any = {}) => {
    setTgActionLoading(action);
    setActionAlert(null);
    try {
      const res = await fetch('/api/admin/support/telegram', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, ...payload }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || `Failed to execute ${action}`);
      }
      setActionAlert({ type: 'success', message: data.message || 'Action executed successfully.' });
      fetchTelegramDiagnostics();
    } catch (err: any) {
      setActionAlert({ type: 'error', message: err.message || 'Operation failed.' });
    } finally {
      setTgActionLoading(null);
    }
  };

  const fetchTickets = useCallback(async () => {
    setLoading(true);
    setListError(null);
    try {
      const params = new URLSearchParams();
      if (search.trim()) params.set('search', search.trim());
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (priorityFilter !== 'all') params.set('priority', priorityFilter);
      if (slaFilter !== 'all') params.set('sla', slaFilter);
      if (channelFilter !== 'all') params.set('channel', channelFilter);
      if (categoryFilter !== 'all') params.set('category', categoryFilter);

      const res = await fetch('/api/admin/support?' + params.toString());
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || 'Unable to load support tickets. Please retry.');
      setTickets(data.tickets || []);
      if (data.metrics) {
        setMetrics(data.metrics);
      }
    } catch (error: any) {
      setListError(error?.message || 'Unable to load support tickets. Please retry.');
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, priorityFilter, slaFilter, channelFilter, categoryFilter]);

  useEffect(() => {
    fetchTickets();
    fetchAgents();
    fetchTelegramDiagnostics();
  }, [fetchTickets, fetchAgents, fetchTelegramDiagnostics]);

  const handleOpenTicket = async (t: any) => {
    setSelectedTicket(t);
    setUpdateStatus(t.status || 'open');
    setUpdatePriority(t.priority || 'normal');
    setUpdateAssignedTo(t.assigned_to || '');
    setAdminNotes(t.admin_notes || '');
    setActionSuccess(null);
    setActionError(null);
    setTicketDetailsError(null);
    setConversationMessages([]);
    setReplyText('');
    setReplyStatus('waiting_customer');

    // Fetch complete ticket details including conversation thread. A summary
    // response is not presented as a complete conversation if this read fails.
    setTicketDetailsLoading(true);
    try {
      const res = await fetch(`/api/admin/support/${t.id}`);
      const fullData = await res.json().catch(() => null);
      if (!res.ok || !fullData?.ticket) {
        throw new Error(fullData?.error || 'Unable to load the complete ticket conversation. Please retry.');
      }
      setSelectedTicket(fullData.ticket);
      setUpdateStatus(fullData.ticket.status || 'open');
      setUpdatePriority(fullData.ticket.priority || 'normal');
      setUpdateAssignedTo(fullData.ticket.assigned_to || '');
      setAdminNotes(fullData.ticket.admin_notes || '');
      setConversationMessages(fullData.ticket.conversation?.messages || []);
    } catch (error: any) {
      setTicketDetailsError(error?.message || 'Unable to load the complete ticket conversation. Please retry.');
    } finally {
      setTicketDetailsLoading(false);
    }
  };

  const handleSaveTicket = async () => {
    if (!selectedTicket) return;
    setUpdating(true);
    setActionSuccess(null);
    setActionError(null);

    try {
      const res = await fetch(`/api/admin/support/${selectedTicket.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          status: updateStatus,
          priority: updatePriority,
          assigned_to: updateAssignedTo || null,
          adminNotes: adminNotes.trim(),
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || 'Failed to update ticket');
      }

      setActionSuccess('Ticket updated successfully.');
      fetchTickets();
      setTimeout(() => {
        setActionSuccess(null);
      }, 3000);
    } catch (err: any) {
      setActionError(err.message || 'Error updating ticket.');
    } finally {
      setUpdating(false);
    }
  };

  const handleSendReply = async () => {
    if (!selectedTicket || !replyText.trim()) return;
    setSendingReply(true);
    setActionSuccess(null);
    setActionError(null);

    try {
      const res = await fetch(`/api/admin/support/${selectedTicket.id}/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: replyText.trim(),
          status: replyStatus,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to send reply');
      }

      setActionSuccess('Human agent reply recorded & conversation updated.');
      setReplyText('');
      setUpdateStatus(replyStatus);

      // Refresh ticket details
      const detailRes = await fetch(`/api/admin/support/${selectedTicket.id}`);
      if (detailRes.ok) {
        const full = await detailRes.json();
        if (full.ticket) {
          setSelectedTicket(full.ticket);
          if (full.ticket.conversation?.messages) {
            setConversationMessages(full.ticket.conversation.messages);
          }
        }
      }
      fetchTickets();
    } catch (err: any) {
      setActionError(err.message || 'Error sending reply.');
    } finally {
      setSendingReply(false);
    }
  };

  const renderSlaBadge = (sla: any) => {
    if (!sla) return null;
    switch (sla.status) {
      case 'overdue':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 font-bold text-[10px]">
            <AlertCircle size={10} /> Overdue ({Math.abs(sla.remainingHours)}h late)
          </span>
        );
      case 'approaching_target':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300 font-bold text-[10px]">
            <AlertTriangle size={10} /> SLA Warning ({sla.remainingHours}h left)
          </span>
        );
      case 'within_target':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 font-bold text-[10px]">
            <Clock size={10} /> Within SLA ({sla.remainingHours}h left)
          </span>
        );
      case 'responded':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-sky-100 dark:bg-sky-950/80 text-sky-700 dark:text-sky-300 font-bold text-[10px]">
            <CheckCircle2 size={10} /> Responded
          </span>
        );
      case 'closed':
        return (
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-[10px]">
            Closed
          </span>
        );
      default:
        return null;
    }
  };

  const renderPriorityBadge = (priority: string) => {
    switch (priority) {
      case 'urgent':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 font-bold text-[10px]">
            <Flame size={10} /> Urgent
          </span>
        );
      case 'high':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300 font-bold text-[10px]">
            High
          </span>
        );
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-medium text-[10px]">
            Normal
          </span>
        );
    }
  };

  return (
    <div className="space-y-6">
      {/* Title Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink flex items-center gap-2">
            <LifeBuoy className="text-brand" /> Human Support Dashboard
          </h1>
          <p className="text-xs sm:text-sm text-muted mt-1">
            Unified human agent inbox, ticket assignment, SLA monitoring, and chronological conversation threads.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          <button
            onClick={() => setShowTgConsole(!showTgConsole)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-paper border border-border text-ink font-semibold text-xs hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors cursor-pointer"
          >
            <Bot size={13} className="text-sky-500" />
            {showTgConsole ? 'Hide Telegram Diagnostics' : 'Show Telegram Diagnostics'}
          </button>

          <a
            href={tgData?.status?.url || TELEGRAM_BOT_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-sky-500/10 border border-sky-500/20 text-sky-600 dark:text-sky-400 font-bold text-xs hover:bg-sky-500/20 transition-colors cursor-pointer"
          >
            <Send size={12} className="rotate-45" /> Telegram Bot <ExternalLink size={11} />
          </a>
        </div>
      </div>

      {/* SLA Policy Disclosure Banner */}
      <div className="p-3 rounded-md bg-sky-500/10 border border-sky-500/20 text-sky-800 dark:text-sky-200 text-xs flex items-center gap-2.5">
        <Info size={16} className="shrink-0 text-sky-600 dark:text-sky-400" />
        <div className="flex-1">
          <span className="font-bold">Human Support SLA Policy:</span> Target first human response is within 24 hours. Tickets trigger an amber warning threshold at 18 hours.
          <span className="block text-[11px] opacity-80 mt-0.5">
            Notice: SLA status is calculated dynamically from database timestamps. Automated background reminders are inactive.
          </span>
        </div>
      </div>

      {/* Action Result Banner */}
      {actionAlert && (
        <div
          className={`p-3.5 rounded-md text-xs font-semibold border flex items-center justify-between gap-2 animate-fade-in ${
            actionAlert.type === 'error'
              ? 'bg-rose-500/10 border-rose-500/30 text-rose-600 dark:text-rose-400'
              : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-600 dark:text-emerald-400'
          }`}
        >
          <div className="flex items-center gap-2">
            {actionAlert.type === 'error' ? <AlertCircle size={15} /> : <CheckCircle2 size={15} />}
            <span>{actionAlert.message}</span>
          </div>
          <button
            onClick={() => setActionAlert(null)}
            className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Optional Telegram Diagnostics Collapsible Console */}
      {showTgConsole && (
        <div className="p-5 rounded-md bg-surface border border-border shadow-sm space-y-4 animate-fade-in">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-border pb-3">
            <div className="flex items-center gap-2">
              <Bot className="text-sky-500" size={20} />
              <h2 className="text-sm font-bold text-ink">
                Telegram Bot Health & Outbox Diagnostics
              </h2>
              {tgLoading && <Loader2 size={13} className="animate-spin text-muted" />}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                onClick={() =>
                  handleTelegramAction('sync_webhook', {
                    url: `${window.location.origin}/api/telegram/webhook`,
                  })
                }
                disabled={tgActionLoading !== null}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-paper border border-border text-ink font-semibold text-xs hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors disabled:opacity-50 cursor-pointer"
              >
                {tgActionLoading === 'sync_webhook' ? <Loader2 size={12} className="animate-spin text-brand" /> : <RefreshCw size={12} />}
                Sync Webhook
              </button>

              <button
                onClick={() => handleTelegramAction('sync_commands')}
                disabled={tgActionLoading !== null}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-brand-50 dark:bg-brand-950/60 border border-brand-200/60 text-brand-700 font-semibold text-xs disabled:opacity-50 cursor-pointer"
              >
                {tgActionLoading === 'sync_commands' ? <Loader2 size={12} className="animate-spin text-brand" /> : <Sparkles size={12} />}
                Sync Commands
              </button>

              <button
                onClick={() => handleTelegramAction('test_notification')}
                disabled={tgActionLoading !== null}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-50 dark:bg-sky-950/60 border border-sky-200 text-sky-700 font-semibold text-xs disabled:opacity-50 cursor-pointer"
              >
                {tgActionLoading === 'test_notification' ? <Loader2 size={12} className="animate-spin text-sky-500" /> : <BellRing size={12} />}
                Send Test Ping
              </button>

              <button
                onClick={() => handleTelegramAction('retry_failed')}
                disabled={tgActionLoading !== null}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-50 dark:bg-amber-950/60 border border-amber-200 text-amber-700 font-semibold text-xs disabled:opacity-50 cursor-pointer"
              >
                {tgActionLoading === 'retry_failed' ? <Loader2 size={12} className="animate-spin text-amber-500" /> : <RotateCcw size={12} />}
                Retry Outbox
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded-md bg-paper border border-border">
              <span className="text-[10px] font-bold text-muted uppercase">Bot Token</span>
              <div className="font-bold mt-1">
                {tgData?.status?.configured ? (
                  <span className="text-emerald-600 flex items-center gap-1"><ShieldCheck size={13} /> Active</span>
                ) : (
                  <span className="text-rose-500 flex items-center gap-1"><AlertCircle size={13} /> Missing</span>
                )}
              </div>
            </div>
            <div className="p-3 rounded-md bg-paper border border-border">
              <span className="text-[10px] font-bold text-muted uppercase">Owner Chat</span>
              <div className="font-bold mt-1">
                {tgData?.status?.ownerConfigured ? (
                  <span className="text-emerald-600 flex items-center gap-1"><CheckCircle2 size={13} /> Configured</span>
                ) : (
                  <span className="text-amber-500 flex items-center gap-1"><AlertCircle size={13} /> Unset</span>
                )}
              </div>
            </div>
            <div className="p-3 rounded-md bg-paper border border-border">
              <span className="text-[10px] font-bold text-muted uppercase">Webhook Secret</span>
              <div className="font-bold mt-1">
                {tgData?.status?.webhookSecretConfigured ? (
                  <span className="text-emerald-600 flex items-center gap-1"><ShieldCheck size={13} /> Active</span>
                ) : (
                  <span className="text-rose-500 flex items-center gap-1"><AlertCircle size={13} /> Unset</span>
                )}
              </div>
            </div>
            <div className="p-3 rounded-md bg-paper border border-border">
              <span className="text-[10px] font-bold text-muted uppercase">Live Webhook</span>
              <div className="font-bold mt-1">
                {tgData?.webhookInfo?.configured ? (
                  <span className="text-emerald-600 flex items-center gap-1"><Radio size={13} className="animate-pulse" /> Registered</span>
                ) : (
                  <span className="text-muted flex items-center gap-1"><AlertCircle size={13} /> Not Set</span>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="p-3.5 rounded-md bg-surface border border-border shadow-xs space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-muted">
            Total Tickets
          </span>
          <p className="text-2xl font-black text-ink font-mono">
            {metrics?.total ?? tickets.length}
          </p>
        </div>

        <div className="p-3.5 rounded-md bg-surface border border-border shadow-xs space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-500">
            Open
          </span>
          <p className="text-2xl font-black text-ink font-mono">
            {metrics?.open ?? tickets.filter((t) => t.status === 'open').length}
          </p>
        </div>

        <div className="p-3.5 rounded-md bg-surface border border-border shadow-xs space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-500">
            Waiting Customer
          </span>
          <p className="text-2xl font-black text-ink font-mono">
            {metrics?.waiting_customer ?? tickets.filter((t) => t.status === 'waiting_customer').length}
          </p>
        </div>

        <div className="p-3.5 rounded-md bg-surface border border-border shadow-xs space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-amber-600 dark:text-amber-400 flex items-center gap-1">
            <Clock size={12} /> SLA &lt;18h Warning
          </span>
          <p className="text-2xl font-black text-amber-600 dark:text-amber-400 font-mono">
            {metrics?.approaching_sla ?? tickets.filter((t) => t.sla?.status === 'approaching_target').length}
          </p>
        </div>

        <div className="p-3.5 rounded-md bg-surface border border-border shadow-xs space-y-1">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-rose-600 dark:text-rose-400 flex items-center gap-1">
            <AlertCircle size={12} /> SLA &gt;24h Overdue
          </span>
          <p className="text-2xl font-black text-rose-600 dark:text-rose-400 font-mono">
            {metrics?.overdue_sla ?? tickets.filter((t) => t.sla?.status === 'overdue').length}
          </p>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="flex flex-col sm:flex-row flex-wrap gap-2.5">
        <div className="relative flex-1 min-w-[200px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search tickets by subject, email, or name..."
            className="w-full pl-8 pr-3 py-1.5 rounded-md text-xs bg-surface border border-border text-ink focus:outline-none focus:ring-2 focus:ring-brand"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-md text-xs bg-surface border border-border text-ink focus:outline-none focus:ring-2 focus:ring-brand"
        >
          <option value="all">All Statuses</option>
          <option value="open">Open</option>
          <option value="in_progress">In Progress</option>
          <option value="waiting_customer">Waiting on Customer</option>
          <option value="resolved">Resolved</option>
          <option value="closed">Closed</option>
        </select>

        <select
          value={priorityFilter}
          onChange={(e) => setPriorityFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-md text-xs bg-surface border border-border text-ink focus:outline-none focus:ring-2 focus:ring-brand"
        >
          <option value="all">All Priorities</option>
          <option value="urgent">Urgent</option>
          <option value="high">High</option>
          <option value="normal">Normal</option>
        </select>

        <select
          value={slaFilter}
          onChange={(e) => setSlaFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-md text-xs bg-surface border border-border text-ink focus:outline-none focus:ring-2 focus:ring-brand"
        >
          <option value="all">All SLA States</option>
          <option value="overdue">Overdue (&gt;24h)</option>
          <option value="approaching_target">Approaching (18-24h)</option>
          <option value="within_target">Within Target (&lt;18h)</option>
          <option value="responded">Responded</option>
          <option value="closed">Closed</option>
        </select>

        <select
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-md text-xs bg-surface border border-border text-ink focus:outline-none focus:ring-2 focus:ring-brand"
        >
          <option value="all">All Channels</option>
          <option value="web">Website Form</option>
          <option value="widget">Chat Widget</option>
          <option value="telegram">Telegram</option>
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          className="px-2.5 py-1.5 rounded-md text-xs bg-surface border border-border text-ink focus:outline-none focus:ring-2 focus:ring-brand"
        >
          <option value="all">All Categories</option>
          <option value="Account">Account</option>
          <option value="Payments">Payments</option>
          <option value="PDF Tools">PDF Tools</option>
          <option value="Coupon">Coupon</option>
          <option value="Bug Report">Bug Report</option>
          <option value="Other">Other</option>
        </select>
      </div>

      {agentsError && (
        <div role="alert" className="mb-3 p-3 rounded-md border border-amber-300 bg-amber-50 text-xs text-amber-800 dark:bg-amber-950/30 dark:text-amber-300">
          Support-agent directory unavailable: {agentsError}
          <button type="button" onClick={() => fetchAgents()} className="ml-2 underline font-semibold">Retry</button>
        </div>
      )}

      {/* Tickets Table */}
      <div className="rounded-md bg-surface border border-border overflow-hidden shadow-xs">
        {listError ? (
          <div role="alert" className="p-8 text-center space-y-3">
            <p className="text-xs text-rose-600 dark:text-rose-400">{listError}</p>
            <button type="button" onClick={() => fetchTickets()} className="px-3 py-1.5 rounded-md border border-border text-xs font-semibold text-ink hover:bg-paper">
              Retry
            </button>
          </div>
        ) : loading ? (
          <div className="p-12 text-center space-y-2">
            <Loader2 className="animate-spin text-brand mx-auto" size={24} />
            <p className="text-xs text-muted">Loading support tickets...</p>
          </div>
        ) : tickets.length === 0 ? (
          <div className="p-12 text-center text-muted text-xs">
            No support tickets found matching the filter criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs whitespace-nowrap">
              <thead className="border-b border-border bg-paper text-muted font-semibold">
                <tr>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Priority</th>
                  <th className="py-2.5 px-3">SLA Status</th>
                  <th className="py-2.5 px-3">Submitter</th>
                  <th className="py-2.5 px-3">Subject</th>
                  <th className="py-2.5 px-3">Channel</th>
                  <th className="py-2.5 px-3">Assigned To</th>
                  <th className="py-2.5 px-3">Created</th>
                  <th className="py-2.5 px-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border text-ink">
                {tickets.map((t) => {
                  const assignedAgent = agents.find((a) => a.id === t.assigned_to);

                  return (
                    <tr key={t.id} className="hover:bg-slate-50 dark:hover:bg-surface/40">
                      <td className="py-2.5 px-3">
                        {t.status === 'open' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-100 dark:bg-rose-950/80 text-rose-700 dark:text-rose-300 font-bold text-[10px]">
                            <AlertCircle size={10} /> Open
                          </span>
                        ) : t.status === 'in_progress' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950/80 text-amber-700 dark:text-amber-300 font-bold text-[10px]">
                            <Clock size={10} /> In Progress
                          </span>
                        ) : t.status === 'waiting_customer' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-purple-100 dark:bg-purple-950/80 text-purple-700 dark:text-purple-300 font-bold text-[10px]">
                            <MessageSquare size={10} /> Waiting Customer
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-950/80 text-emerald-700 dark:text-emerald-300 font-bold text-[10px]">
                            <CheckCircle2 size={10} /> {t.status === 'closed' ? 'Closed' : 'Resolved'}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3">
                        {renderPriorityBadge(t.priority || 'normal')}
                      </td>
                      <td className="py-2.5 px-3">
                        {renderSlaBadge(t.sla)}
                      </td>
                      <td className="py-2.5 px-3">
                        <div>
                          <p className="font-semibold text-ink">{t.name}</p>
                          <p className="text-[10px] text-muted font-mono">{t.email}</p>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 max-w-[220px] truncate font-medium text-ink">
                        {t.subject}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-paper text-ink font-semibold text-[10px] uppercase">
                          {t.channel || 'web'}
                        </span>
                      </td>
                      <td className="py-2.5 px-3">
                        {assignedAgent ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-ink">
                            <UserCheck size={12} className="text-brand" /> {assignedAgent.name}
                          </span>
                        ) : (
                          <span className="text-[11px] text-muted italic flex items-center gap-1">
                            <UserPlus size={11} /> Unassigned
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-muted text-[11px]">
                        {new Date(t.created_at).toLocaleDateString()}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          onClick={() => handleOpenTicket(t)}
                          className="px-2.5 py-1 rounded-md bg-brand-50 dark:bg-brand-950/60 border border-brand-200/60 dark:border-brand-900/60 text-brand-700 dark:text-brand-300 font-bold text-[11px] hover:bg-brand-100 transition-colors cursor-pointer"
                        >
                          Review &amp; Reply
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Review Ticket & Conversation Thread Modal */}
      {selectedTicket && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-ink/50 backdrop-blur-xs animate-fade-in">
          <div className="relative w-full max-w-3xl bg-surface border border-border rounded-lg p-6 shadow-xl space-y-5 max-h-[92vh] overflow-y-auto">
            <button
              onClick={() => setSelectedTicket(null)}
              className="absolute top-5 right-5 p-1.5 text-muted hover:text-ink rounded-full cursor-pointer"
            >
              <X size={18} />
            </button>

            {/* Header / Ticket Summary */}
            <div className="space-y-1.5 pr-8">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 font-mono text-[11px] font-bold">
                  {selectedTicket.ticket_ref || `DNX-${selectedTicket.id?.slice(0, 8).toUpperCase()}`}
                </span>
                {renderPriorityBadge(selectedTicket.priority || updatePriority)}
                {renderSlaBadge(selectedTicket.sla)}
                <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-paper text-muted text-[10px] font-semibold uppercase">
                  Channel: {selectedTicket.channel || 'web'}
                </span>
              </div>
              <h2 className="text-lg font-bold text-ink">
                {selectedTicket.subject}
              </h2>
            </div>

            {/* Submitter & SLA Meta Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-3.5 rounded-md bg-paper text-xs">
              <div>
                <span className="text-[10px] font-bold uppercase text-muted block">Submitter</span>
                <span className="font-semibold text-ink">{selectedTicket.name}</span>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-muted block">Email</span>
                <a href={`mailto:${selectedTicket.email}`} className="font-mono text-brand hover:underline">
                  {selectedTicket.email}
                </a>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-muted block">Category</span>
                <span className="font-semibold text-ink">{selectedTicket.category}</span>
              </div>
              <div>
                <span className="text-[10px] font-bold uppercase text-muted block">Submitted</span>
                <span className="text-muted">
                  {new Date(selectedTicket.created_at).toLocaleString()}
                </span>
              </div>
            </div>

            {/* Conversation History Timeline */}
            <div className="space-y-3">
              <h3 className="text-xs font-bold text-ink flex items-center gap-1.5">
                <MessageSquare size={14} className="text-brand" />
                Chronological Conversation Thread
                {ticketDetailsLoading && <Loader2 size={12} className="animate-spin text-muted" />}
              </h3>

              {ticketDetailsError && (
                <div role="alert" className="p-3 rounded-md border border-rose-300 bg-rose-50 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">
                  {ticketDetailsError}
                  <button
                    type="button"
                    onClick={() => handleOpenTicket(selectedTicket)}
                    className="ml-2 underline font-semibold"
                  >
                    Retry
                  </button>
                </div>
              )}
              <div className="space-y-2.5 max-h-[220px] overflow-y-auto p-3 rounded-md bg-paper border border-border">
                {/* Initial submitter message */}
                <div className="p-3 rounded-md bg-surface border border-border/80 text-xs space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-muted">
                    <span className="font-bold text-ink flex items-center gap-1">
                      <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
                      Customer: {selectedTicket.name} ({selectedTicket.channel || 'web'})
                    </span>
                    <span>{new Date(selectedTicket.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                  </div>
                  <p className="text-ink whitespace-pre-wrap leading-relaxed">
                    {selectedTicket.message}
                  </p>
                </div>

                {/* Additional messages from thread */}
                {conversationMessages.map((msg) => {
                  const isAgent = msg.sender_role === 'agent';
                  const isSystem = msg.sender_role === 'system';

                  return (
                    <div
                      key={msg.id}
                      className={`p-3 rounded-md text-xs space-y-1 ${
                        isAgent
                          ? 'bg-brand-50/60 dark:bg-brand-950/40 border border-brand-200/60 dark:border-brand-900/40 ml-4'
                          : isSystem
                          ? 'bg-slate-100 dark:bg-slate-800/60 border border-slate-200 italic'
                          : 'bg-surface border border-border/80 mr-4'
                      }`}
                    >
                      <div className="flex items-center justify-between text-[10px] text-muted">
                        <span className="font-bold text-ink flex items-center gap-1">
                          <span className={`w-2 h-2 rounded-full ${isAgent ? 'bg-brand-500' : isSystem ? 'bg-slate-400' : 'bg-emerald-500'}`}></span>
                          {isAgent ? 'Human Support Agent' : isSystem ? 'System Event' : `Customer (${msg.sender_channel})`}
                        </span>
                        <span>{new Date(msg.created_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                      </div>
                      <p className="text-ink whitespace-pre-wrap leading-relaxed">
                        {msg.message_text}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Human Agent Reply Form */}
            <div className="p-3.5 rounded-md bg-paper border border-border space-y-2.5">
              <label className="block text-xs font-bold text-ink">
                Reply to Customer (Human Agent):
              </label>
              <textarea
                rows={3}
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                placeholder="Type your response to the user here. This will be added to the conversation thread and update ticket status..."
                className="w-full px-3 py-2 rounded-md bg-surface border border-border text-ink text-xs focus:outline-none focus:ring-2 focus:ring-brand"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs">
                  <span className="text-[11px] text-muted">Status after reply:</span>
                  <select
                    value={replyStatus}
                    onChange={(e) => setReplyStatus(e.target.value)}
                    className="px-2 py-1 rounded-md bg-surface border border-border text-xs text-ink"
                  >
                    <option value="waiting_customer">Waiting on Customer</option>
                    <option value="in_progress">In Progress</option>
                    <option value="resolved">Resolved</option>
                  </select>
                </div>

                <button
                  type="button"
                  disabled={sendingReply || !replyText.trim()}
                  onClick={handleSendReply}
                  className="px-3.5 py-1.5 rounded-md bg-brand-600 hover:bg-brand-500 text-white font-bold text-xs transition-all disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                >
                  {sendingReply ? <Loader2 size={12} className="animate-spin" /> : <Send size={12} />}
                  Send Reply
                </button>
              </div>
            </div>

            {/* Ticket Management Controls (Status, Priority, Assignment, Notes) */}
            <div className="space-y-3 pt-2 border-t border-border text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="space-y-1">
                  <label className="block font-bold text-ink">Status:</label>
                  <select
                    value={updateStatus}
                    onChange={(e) => setUpdateStatus(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-md bg-paper border border-border text-ink font-medium focus:outline-none focus:ring-2 focus:ring-brand"
                  >
                    <option value="open">Open</option>
                    <option value="in_progress">In Progress</option>
                    <option value="waiting_customer">Waiting on Customer</option>
                    <option value="resolved">Resolved</option>
                    <option value="closed">Closed</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block font-bold text-ink">Priority:</label>
                  <select
                    value={updatePriority}
                    onChange={(e) => setUpdatePriority(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-md bg-paper border border-border text-ink font-medium focus:outline-none focus:ring-2 focus:ring-brand"
                  >
                    <option value="normal">Normal</option>
                    <option value="high">High</option>
                    <option value="urgent">Urgent</option>
                  </select>
                </div>

                <div className="space-y-1">
                  <label className="block font-bold text-ink">Assigned Agent:</label>
                  <select
                    value={updateAssignedTo}
                    onChange={(e) => setUpdateAssignedTo(e.target.value)}
                    className="w-full px-2.5 py-1.5 rounded-md bg-paper border border-border text-ink font-medium focus:outline-none focus:ring-2 focus:ring-brand"
                  >
                    <option value="">Unassigned</option>
                    {agents.map((ag) => (
                      <option key={ag.id} value={ag.id}>
                        {ag.name} ({ag.email})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="space-y-1">
                <label className="block font-bold text-ink">Internal Staff Notes:</label>
                <textarea
                  rows={2}
                  value={adminNotes}
                  onChange={(e) => setAdminNotes(e.target.value)}
                  placeholder="Private internal notes regarding customer history, refund approvals, or bug investigations..."
                  className="w-full px-2.5 py-1.5 rounded-md bg-paper border border-border text-ink font-medium focus:outline-none focus:ring-2 focus:ring-brand"
                />
              </div>

              {actionSuccess && (
                <div className="p-2.5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-2">
                  <CheckCircle2 size={14} /> {actionSuccess}
                </div>
              )}

              {actionError && (
                <div className="p-2.5 rounded-md bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 text-xs font-bold flex items-center gap-2">
                  <AlertCircle size={14} /> {actionError}
                </div>
              )}

              <div className="flex items-center justify-between pt-2">
                <a
                  href={`mailto:${selectedTicket.email}?subject=Re: ${encodeURIComponent(selectedTicket.subject)}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-paper hover:bg-slate-200 dark:hover:bg-slate-700 text-ink font-semibold transition-colors cursor-pointer"
                >
                  <Mail size={12} /> External Email
                </a>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setSelectedTicket(null)}
                    className="px-3 py-1.5 rounded-md text-muted hover:bg-paper font-medium cursor-pointer"
                  >
                    Close
                  </button>
                  <button
                    type="button"
                    disabled={updating}
                    onClick={handleSaveTicket}
                    className="px-4 py-1.5 rounded-md bg-brand-600 hover:bg-brand-500 text-white font-bold transition-all disabled:opacity-50 flex items-center gap-1.5 cursor-pointer"
                  >
                    {updating ? <Loader2 size={12} className="animate-spin" /> : null}
                    Save Ticket Changes
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
