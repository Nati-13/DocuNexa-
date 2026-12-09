'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  CircleCheck,
  Clock3,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';

type MonitorEvent = {
  id: string;
  source: string;
  severity: 'warning' | 'error' | 'critical';
  error_code: string;
  message: string;
  route: string | null;
  request_id: string | null;
  environment: string;
  occurrence_count: number;
  first_seen_at: string;
  last_seen_at: string;
  status: 'open' | 'acknowledged' | 'resolved';
  resolved_at: string | null;
};

type MonitorData = {
  heartbeat: {
    status: 'healthy' | 'degraded' | 'unhealthy';
    checked_at: string;
    response_ms: number;
    environment: string;
    deployment_id: string | null;
  } | null;
  databaseStatus: 'healthy' | 'degraded';
  errors: MonitorEvent[];
};

function formatDate(value?: string | null): string {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Not recorded' : date.toLocaleString();
}

export function SystemMonitor() {
  const [data, setData] = useState<MonitorData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [updatingId, setUpdatingId] = useState<string | null>(null);

  const refresh = useCallback(async (quiet = false) => {
    if (quiet) setRefreshing(true);
    else setLoading(true);
    setError(null);

    try {
      const response = await fetch('/api/admin/monitoring', {
        method: 'GET',
        cache: 'no-store',
        credentials: 'same-origin',
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || 'Monitoring data is unavailable.');
      }
      setData(payload as MonitorData);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Monitoring data is unavailable.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const interval = window.setInterval(() => void refresh(true), 30_000);
    return () => window.clearInterval(interval);
  }, [refresh]);

  const updateStatus = async (eventId: string, status: 'acknowledged' | 'resolved' | 'open') => {
    setUpdatingId(eventId);
    try {
      const response = await fetch('/api/admin/monitoring', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ eventId, status }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || 'Unable to update error status.');
      }
      await refresh(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update error status.');
    } finally {
      setUpdatingId(null);
    }
  };

  const events = data?.errors || [];
  const openCount = events.filter((event) => event.status === 'open').length;
  const acknowledgedCount = events.filter((event) => event.status === 'acknowledged').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-brand">Operations</p>
          <h1 className="text-2xl font-bold text-ink">Errors &amp; system health</h1>
          <p className="mt-1 text-sm text-muted">
            Sanitized runtime reports and a live Admin-console/database heartbeat
          </p>
        </div>
        <button
          type="button"
          onClick={() => void refresh(true)}
          disabled={refreshing || loading}
          className="inline-flex items-center justify-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-xs font-semibold text-ink hover:bg-paper disabled:opacity-50"
        >
          <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-md border border-rose-300 bg-rose-50 p-3 text-sm text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200 flex flex-wrap items-center justify-between gap-3">
          <span>
            {error}
            {data && ' The last successful sample remains visible; it may be stale.'}
          </span>
          <button type="button" onClick={() => void refresh()} className="font-bold underline">Retry</button>
        </div>
      )}

      {loading ? (
        <div className="rounded-md border border-border bg-surface p-6 text-sm text-muted">Checking monitoring services…</div>
      ) : !data ? (
        <div role="alert" className="rounded-md border border-rose-300 bg-rose-50 dark:bg-rose-950/30 p-6 text-sm text-rose-800 dark:text-rose-200 space-y-3">
          <p>Monitoring data is unavailable. Health and error counts are not being reported as zero.</p>
          <button type="button" onClick={() => void refresh()} className="rounded-md border border-border px-3 py-1.5 text-xs font-bold text-ink">
            Retry monitoring check
          </button>
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="rounded-md border border-border bg-surface p-4">
              <div className="flex items-center gap-2 text-muted"><Activity size={16} /><span className="text-xs font-semibold">Admin heartbeat</span></div>
              <p className="mt-3 text-xl font-bold text-ink capitalize">{data?.heartbeat?.status || 'unknown'}</p>
              <p className="mt-1 text-xs text-muted">Last check: {formatDate(data?.heartbeat?.checked_at)}</p>
            </div>
            <div className="rounded-md border border-border bg-surface p-4">
              <div className="flex items-center gap-2 text-muted"><CheckCircle2 size={16} /><span className="text-xs font-semibold">Database probe</span></div>
              <p className="mt-3 text-xl font-bold text-ink capitalize">{data?.databaseStatus || 'unknown'}</p>
              <p className="mt-1 text-xs text-muted">Response: {data?.heartbeat?.response_ms ?? '—'} ms</p>
            </div>
            <div className="rounded-md border border-border bg-surface p-4">
              <div className="flex items-center gap-2 text-muted"><ShieldAlert size={16} /><span className="text-xs font-semibold">Unresolved errors</span></div>
              <p className="mt-3 text-xl font-bold text-ink tabular-nums">{openCount + acknowledgedCount}</p>
              <p className="mt-1 text-xs text-muted">{openCount} open · {acknowledgedCount} acknowledged</p>
            </div>
          </div>

          <div className="rounded-md border border-border bg-surface">
            <div className="flex items-center justify-between border-b border-border px-4 py-3">
              <div>
                <h2 className="font-bold text-ink">Application error tracker</h2>
                <p className="mt-1 text-xs text-muted">Client-side errors are reported without transmitting form values, document text, or stack traces</p>
              </div>
              <span className="text-xs text-muted">{events.length} recent events</span>
            </div>

            {events.length === 0 ? (
              <div className="flex items-center gap-3 p-6 text-sm text-muted">
                <CircleCheck size={18} className="text-emerald-600" />
                No recorded application errors in the monitoring table
              </div>
            ) : (
              <div className="divide-y divide-border">
                {events.map((event) => (
                  <div key={event.id} className="space-y-3 p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs font-bold text-ink">{event.error_code}</span>
                      <span className="rounded px-2 py-0.5 text-[10px] font-bold uppercase" style={{ backgroundColor: event.severity === 'critical' ? '#fee2e2' : event.severity === 'error' ? '#fef3c7' : '#f1f5f9', color: '#334155' }}>{event.severity}</span>
                      <span className="rounded border border-border px-2 py-0.5 text-[10px] uppercase text-muted">{event.status}</span>
                      <span className="ml-auto text-[11px] text-muted">{event.occurrence_count} occurrence(s)</span>
                    </div>
                    <p className="text-sm text-ink">{event.message}</p>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted">
                      <span>Source: {event.source}</span>
                      <span>Route: {event.route || 'Not recorded'}</span>
                      <span>Environment: {event.environment}</span>
                      <span>Last seen: {formatDate(event.last_seen_at)}</span>
                    </div>
                    {event.status !== 'resolved' && (
                      <div className="flex flex-wrap gap-2">
                        {event.status === 'open' && (
                          <button
                            type="button"
                            disabled={updatingId === event.id}
                            onClick={() => void updateStatus(event.id, 'acknowledged')}
                            className="rounded-md border border-border px-3 py-1.5 text-xs font-semibold text-ink hover:bg-paper disabled:opacity-50"
                          >
                            Acknowledge
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={updatingId === event.id}
                          onClick={() => void updateStatus(event.id, 'resolved')}
                          className="rounded-md bg-brand px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-50"
                        >
                          {updatingId === event.id ? 'Saving…' : 'Mark resolved'}
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="rounded-md border border-border bg-paper p-4 text-xs leading-relaxed text-muted">
            <div className="mb-1 flex items-center gap-2 font-semibold text-ink"><Clock3 size={14} />Heartbeat scope</div>
            The heartbeat is generated while an authorized Admin has this monitoring page open. It verifies the Admin API and a live database query every 30 seconds; it is not a separate always-on background worker and does not prove every third-party service is healthy.
          </div>
        </>
      )}
    </div>
  );
}
