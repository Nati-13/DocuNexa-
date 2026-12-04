'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Plus, RefreshCw, ShieldCheck, ShieldX } from 'lucide-react';

type RuleEffect = 'deny' | 'allow';
type MonitorMode = 'off' | 'dry_run' | 'enforce';

interface IpAccessRule {
  id: string;
  network: string;
  address_family: 4 | 6;
  prefix_length: number;
  effect: RuleEffect;
  reason: string;
  notes: string | null;
  enabled: boolean;
  created_at: string;
  expires_at: string | null;
  disabled_at: string | null;
}

export function IpAccessConsole() {
  const [rules, setRules] = useState<IpAccessRule[]>([]);
  const [mode, setMode] = useState<MonitorMode>('off');
  const [canEnforce, setCanEnforce] = useState(false);
  const [observationsToday, setObservationsToday] = useState(0);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [modeSaving, setModeSaving] = useState(false);
  const [disablingRuleId, setDisablingRuleId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [network, setNetwork] = useState('');
  const [effect, setEffect] = useState<RuleEffect>('deny');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [expiresAt, setExpiresAt] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const response = await fetch('/api/admin/security/ip-access', {
        method: 'GET',
        cache: 'no-store',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data.message || data.error || 'Unable to load IP access rules.');
      }
      setRules(Array.isArray(data.rules) ? data.rules : []);
      setMode(data.mode === 'enforce' ? 'enforce' : data.mode === 'dry_run' ? 'dry_run' : 'off');
      setCanEnforce(data.canEnforce === true);
      setObservationsToday(Number(data.observationsToday) || 0);
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Unable to load IP access rules.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setSaving(true);
    setFeedback(null);
    try {
      const response = await fetch('/api/admin/security/ip-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          network,
          effect,
          reason,
          notes,
          expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || 'Unable to save the rule.');

      setNetwork('');
      setReason('');
      setNotes('');
      setExpiresAt('');
      await load();
      setFeedback({ type: 'success', text: 'IP access rule saved and written to the admin audit log.' });
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Unable to save the rule.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleModeChange = async (nextMode: MonitorMode) => {
    if (nextMode === mode) return;
    setModeSaving(true);
    setFeedback(null);
    try {
      const response = await fetch('/api/admin/security/ip-access', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: nextMode }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || 'Unable to update monitoring mode.');
      setMode(data.mode === 'enforce' ? 'enforce' : data.mode === 'dry_run' ? 'dry_run' : 'off');
      setCanEnforce(data.canEnforce === true);
      await load();
      setFeedback({
        type: 'success',
        text: nextMode === 'enforce'
          ? 'IP access enforcement enabled at the server boundary.'
          : nextMode === 'dry_run'
            ? 'Dry-run monitoring enabled. Matching requests will be observed but never blocked.'
            : 'IP access monitoring paused.',
      });
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Unable to update monitoring mode.',
      });
    } finally {
      setModeSaving(false);
    }
  };

  const handleDisable = async (ruleId: string) => {
    setDisablingRuleId(ruleId);
    setFeedback(null);
    try {
      const response = await fetch('/api/admin/security/ip-access?ruleId=' + encodeURIComponent(ruleId), {
        method: 'DELETE',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.message || data.error || 'Unable to disable the rule.');
      await load();
      setFeedback({ type: 'success', text: 'Rule disabled. The change was added to the admin audit log.' });
    } catch (error) {
      setFeedback({
        type: 'error',
        text: error instanceof Error ? error.message : 'Unable to disable the rule.',
      });
    } finally {
      setDisablingRuleId(null);
    }
  };

  const getRuleStatus = (rule: IpAccessRule) => {
    if (!rule.enabled) return 'Disabled';
    if (rule.expires_at && Date.parse(rule.expires_at) <= Date.now()) return 'Expired';
    return 'Active';
  };

  return (
    <section className="admin-glass-surface space-y-6 rounded-md p-5 sm:p-6" aria-labelledby="ip-access-title">
      <div className="flex flex-col gap-4 border-b border-border/80 pb-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <ShieldX size={18} className="text-brand" />
            <h2 id="ip-access-title" className="text-base font-bold text-ink">IP Access Rules</h2>
            <span className="rounded-full border border-accent/30 bg-accent/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-accent">
              {mode === 'enforce' ? 'Enforcement active' : mode === 'dry_run' ? 'Dry-run active' : 'Monitoring off'}
            </span>
          </div>
          <p className="max-w-2xl text-xs leading-relaxed text-muted">
            Manage exact IPv4/IPv6 addresses and CIDR ranges. Allowlist exceptions take precedence over deny rules.
          </p>
        </div>

        <div className="flex flex-wrap shrink-0 items-center gap-2">
          <span className="text-[11px] font-semibold text-muted">
            {mode === 'enforce' ? 'Enforcement active' : mode === 'dry_run' ? 'Dry-run monitoring' : 'Monitoring off'}
          </span>
          <button type="button" onClick={() => void handleModeChange(mode === 'off' ? 'dry_run' : 'off')}
            disabled={modeSaving || loading} aria-pressed={mode === 'dry_run'}
            className="inline-flex items-center gap-2 rounded-md border border-border bg-surface px-3 py-2 text-[11px] font-semibold text-ink transition-colors hover:border-brand disabled:cursor-not-allowed disabled:opacity-50">
            {modeSaving ? <Loader2 size={13} className="animate-spin" /> : <ShieldCheck size={13} />}
            {mode === 'off' ? 'Enable monitor' : mode === 'enforce' ? 'Disable enforcement' : 'Pause monitor'}
          </button>
          {canEnforce && mode === 'dry_run' && (
            <button type="button" onClick={() => void handleModeChange('enforce')} disabled={modeSaving || loading}
              className="inline-flex items-center gap-2 rounded-md bg-accent px-3 py-2 text-[11px] font-semibold text-white hover:opacity-90 disabled:opacity-50">
              <ShieldX size={13} /> Enable enforcement
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-md border border-border bg-paper/75 p-3">
          <p className="font-mono text-xl font-bold tabular-nums text-ink">{rules.filter((rule) => getRuleStatus(rule) === 'Active').length}</p>
          <p className="text-[10px] text-muted">Active rules</p>
        </div>
        <div className="rounded-md border border-border bg-paper/75 p-3">
          <p className="font-mono text-xl font-bold tabular-nums text-ink">{rules.filter((rule) => rule.effect === 'allow' && getRuleStatus(rule) === 'Active').length}</p>
          <p className="text-[10px] text-muted">Allowlist exceptions</p>
        </div>
        <div className="rounded-md border border-border bg-paper/75 p-3">
          <p className="font-mono text-xl font-bold tabular-nums text-ink">{observationsToday}</p>
          <p className="text-[10px] text-muted">Hashed client buckets today</p>
        </div>
      </div>

      <div className="rounded-md border border-amber-300/70 bg-amber-50/80 p-4 text-xs leading-relaxed text-amber-950 dark:border-amber-900/70 dark:bg-amber-950/30 dark:text-amber-100">
        <p className="font-semibold">Client IP source</p>
        <p className="mt-1">
          Production monitoring reads Vercel&apos;s x-real-ip header. If another CDN or reverse proxy sits in front of Vercel, this may identify that proxy rather than the visitor. Cloudflare headers are not trusted in this release. Verify your actual origin path before adding network rules.
        </p>
      </div>

      <div className="rounded-md border border-brand/20 bg-brand/5 p-4 text-xs leading-relaxed text-ink">
        <p className="font-semibold">Safety boundary</p>
        <p className="mt-1 text-muted">
          Dry-run records matching requests with a keyed client hash and never rejects traffic. Enforcement is only available when the server confirms direct Vercel ingress, an exact public administrator recovery allowlist, and explicit operator approval. Login and the authenticated Security recovery page remain reachable if the rule store is unavailable.
        </p>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`rounded-md border p-3 text-xs ${feedback.type === 'error' ? 'border-rose-300 bg-rose-50 text-rose-800 dark:border-rose-900 dark:bg-rose-950/40 dark:text-rose-200' : 'border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200'}`}
        >
          {feedback.text}
        </div>
      )}

      <form onSubmit={handleCreate} className="space-y-4 rounded-md border border-border bg-surface/80 p-4">
        <div className="flex items-center gap-2">
          <Plus size={15} className="text-brand" />
          <h3 className="text-sm font-semibold text-ink">Add an IP access rule</h3>
        </div>

        <div className="grid gap-3 md:grid-cols-[minmax(0,1.1fr)_180px]">
          <label className="space-y-1.5">
            <span className="block text-[11px] font-semibold text-ink">IPv4, IPv6 or CIDR</span>
            <input
              required
              value={network}
              onChange={(event) => setNetwork(event.target.value)}
              placeholder="8.8.8.12/32 or 2001:4860::/48"
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-md border border-border bg-paper px-3 py-2.5 font-mono text-xs text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand"
            />
          </label>

          <label className="space-y-1.5">
            <span className="block text-[11px] font-semibold text-ink">Rule effect</span>
            <select
              value={effect}
              onChange={(event) => setEffect(event.target.value as RuleEffect)}
              className="w-full rounded-md border border-border bg-paper px-3 py-2.5 text-xs text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand"
            >
              <option value="deny">Deny (monitor match)</option>
              <option value="allow">Allowlist exception</option>
            </select>
          </label>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <label className="space-y-1.5">
            <span className="block text-[11px] font-semibold text-ink">Reason (required)</span>
            <input
              required
              minLength={5}
              maxLength={240}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder="Document why this rule is needed"
              className="w-full rounded-md border border-border bg-paper px-3 py-2.5 text-xs text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand"
            />
          </label>
          <label className="space-y-1.5">
            <span className="block text-[11px] font-semibold text-ink">Expiry (required for deny rules)</span>
            <input
              type="datetime-local"
              required={effect === 'deny'}
              value={expiresAt}
              onChange={(event) => setExpiresAt(event.target.value)}
              className="w-full rounded-md border border-border bg-paper px-3 py-2.5 text-xs text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand"
            />
            <span className="block text-[10px] text-muted">Deny rules require an expiry within 366 days.</span>
          </label>
        </div>

        <label className="block space-y-1.5">
          <span className="block text-[11px] font-semibold text-ink">Internal notes (optional)</span>
          <textarea
            rows={2}
            maxLength={500}
            value={notes}
            onChange={(event) => setNotes(event.target.value)}
            placeholder="Context for future administrators"
            className="w-full resize-y rounded-md border border-border bg-paper px-3 py-2.5 text-xs text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand"
          />
        </label>

        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-[10px] leading-relaxed text-muted">
            CIDR rules are limited to IPv4 /16–/32 and IPv6 /32–/128 to reduce accidental wide-ranging entries.
          </p>
          <button
            type="submit"
            disabled={saving || loading || !network.trim() || reason.trim().length < 5}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-md bg-brand px-4 py-2.5 text-xs font-semibold text-brand-fg transition-colors hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />}
            Save rule
          </button>
        </div>
      </form>

      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-ink">Configured rules</h3>
          <button
            type="button"
            onClick={() => void load()}
            disabled={loading}
            className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1.5 text-[10px] font-semibold text-muted transition-colors hover:text-ink disabled:opacity-50"
          >
            <RefreshCw size={11} className={loading ? 'animate-spin' : ''} /> Refresh
          </button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 rounded-md border border-border py-9 text-xs text-muted">
            <Loader2 size={16} className="animate-spin" /> Loading IP access rules...
          </div>
        ) : rules.length === 0 ? (
          <div className="rounded-md border border-dashed border-border px-5 py-9 text-center">
            <ShieldCheck size={22} className="mx-auto text-muted" />
            <p className="mt-2 text-xs font-semibold text-ink">No IP access rules</p>
            <p className="mt-1 text-[11px] text-muted">Add a deny rule to monitor a network, or an allowlist exception for recovery.</p>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-md border border-border">
            <table className="w-full min-w-[700px] text-left text-xs">
              <caption className="sr-only">
                Configured IP access rules, their effects, reasons, expiry status, and available administrative actions.
              </caption>
              <thead className="border-b border-border bg-paper text-[10px] font-semibold uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-3 py-2.5">Network</th>
                  <th scope="col" className="px-3 py-2.5">Effect</th>
                  <th scope="col" className="px-3 py-2.5">Reason</th>
                  <th scope="col" className="px-3 py-2.5">Status / expiry</th>
                  <th scope="col" className="px-3 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {rules.map((rule) => {
                  const status = getRuleStatus(rule);
                  return (
                    <tr key={rule.id} className="align-top">
                      <td className="px-3 py-3 font-mono text-[11px] text-ink">{rule.network}</td>
                      <td className="px-3 py-3">
                        <span className={rule.effect === 'allow' ? 'font-semibold text-brand' : 'font-semibold text-accent'}>
                          {rule.effect === 'allow' ? 'Allowlist' : 'Deny'}
                        </span>
                      </td>
                      <td className="max-w-[260px] px-3 py-3 text-muted">
                        <p className="break-words text-ink">{rule.reason}</p>
                        {rule.notes && <p className="mt-1 break-words text-[10px]">{rule.notes}</p>}
                      </td>
                      <td className="px-3 py-3 text-[11px] text-muted">
                        <span className={status === 'Active' ? 'font-semibold text-emerald-700 dark:text-emerald-300' : 'font-semibold text-muted'}>
                          {status}
                        </span>
                        {rule.expires_at && <p className="mt-1">{new Date(rule.expires_at).toLocaleString()}</p>}
                      </td>
                      <td className="px-3 py-3 text-right">
                        {rule.enabled ? (
                          <button
                            type="button"
                            onClick={() => void handleDisable(rule.id)}
                            disabled={disablingRuleId === rule.id}
                            className="rounded-md border border-border bg-surface px-2.5 py-1.5 text-[10px] font-semibold text-muted transition-colors hover:border-accent hover:text-accent disabled:opacity-50"
                          >
                            {disablingRuleId === rule.id ? 'Disabling...' : 'Disable / unban'}
                          </button>
                        ) : (
                          <span className="text-[10px] text-muted">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="flex items-start gap-2 border-t border-border pt-4 text-[10px] leading-relaxed text-muted">
        <AlertTriangle size={14} className="mt-0.5 shrink-0 text-accent" />
        <p>
          Admin routes remain exempt to prevent accidental administrative lockout. Match observations store a keyed hash and a daily aggregate count, not the raw visitor IP. Rules are administrative network entries and remain visible only in this protected console.
        </p>
      </div>
    </section>
  );
}
