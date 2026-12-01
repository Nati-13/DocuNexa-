'use client';

import React, { FormEvent, useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Clock3, Eye, Loader2, Plus, RefreshCw, Shield, ShieldAlert, ShieldCheck, X } from 'lucide-react';

type IpRule = {
  id: string;
  ruleType: 'allow' | 'block';
  networkCidr: string;
  addressFamily: number;
  prefixLength: number;
  reason: string;
  mode: 'dry_run';
  createdAt: string;
  expiresAt: string | null;
  revokedAt: string | null;
  revocationReason: string | null;
  active: boolean;
};

type IpEvent = {
  id: string;
  eventType: 'rule_created' | 'rule_revoked';
  ruleType: 'allow' | 'block';
  networkCidr: string;
  reason: string;
  occurredAt: string;
};

type Evaluation = {
  decision: 'allow' | 'block' | 'monitor';
  wouldBlock: boolean;
  wouldAllow: boolean;
  source: 'operator_recovery' | 'allow_rule' | 'block_rule' | 'no_match';
  matchedRule: { id: string | null; ruleType: 'allow' | 'block' | null; networkCidr: string | null; reason: string | null } | null;
  enforcementEnabled: false;
};

const API = '/api/admin/security/ip-access';

function formatDate(value: string | null) {
  if (!value) return 'No expiry';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? 'Invalid date' : date.toLocaleString();
}

export function IpAccessConsole() {
  const [rules, setRules] = useState<IpRule[]>([]);
  const [events, setEvents] = useState<IpEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [schemaReady, setSchemaReady] = useState<boolean | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [ruleType, setRuleType] = useState<'block' | 'allow'>('block');
  const [cidr, setCidr] = useState('');
  const [reason, setReason] = useState('');
  const [expiryHours, setExpiryHours] = useState('24');
  const [permanentAllow, setPermanentAllow] = useState(false);
  const [testIp, setTestIp] = useState('');
  const [evaluation, setEvaluation] = useState<Evaluation | null>(null);
  const [revokeRuleId, setRevokeRuleId] = useState<string | null>(null);
  const [revokeReason, setRevokeReason] = useState('Rule no longer required after review');

  const load = useCallback(async () => {
    setLoading(true);
    setFeedback(null);
    try {
      const response = await fetch(API, { method: 'GET', cache: 'no-store' });
      const payload = await response.json();
      if (response.status === 503 && payload.code === 'IP_ACCESS_SCHEMA_NOT_READY') {
        setSchemaReady(false);
        setRules([]);
        setEvents([]);
        setFeedback({ type: 'error', text: payload.error || 'The dry-run database schema is not installed yet.' });
        return;
      }
      if (!response.ok) throw new Error(payload.error || 'Unable to load IP access rules.');
      setSchemaReady(true);
      setRules(Array.isArray(payload.rules) ? payload.rules : []);
      setEvents(Array.isArray(payload.events) ? payload.events : []);
      if (payload.enforcementEnabled !== false || payload.mode !== 'dry_run') {
        throw new Error('Unexpected IP enforcement state. The console was stopped for safety.');
      }
    } catch (error) {
      setFeedback({ type: 'error', text: error instanceof Error ? error.message : 'Unable to load IP access rules.' });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const submitAction = async (payload: Record<string, unknown>) => {
    setSaving(true);
    setFeedback(null);
    try {
      const response = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'The request could not be completed.');
      setFeedback({ type: 'success', text: result.message || 'Dry-run operation completed.' });
      await load();
      return result;
    } catch (error) {
      setFeedback({ type: 'error', text: error instanceof Error ? error.message : 'The request could not be completed.' });
      return null;
    } finally {
      setSaving(false);
    }
  };

  const handleCreate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const expiresAt = ruleType === 'allow' && permanentAllow
      ? null
      : new Date(Date.now() + Number(expiryHours) * 60 * 60 * 1000).toISOString();

    if (!cidr.trim() || !reason.trim()) {
      setFeedback({ type: 'error', text: 'Enter a network range and a reason.' });
      return;
    }

    const result = await submitAction({
      action: 'create',
      ruleType,
      cidr,
      reason,
      expiresAt,
    });
    if (result?.success) {
      setCidr('');
      setReason('');
      setPermanentAllow(false);
    }
  };

  const handleEvaluate = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setEvaluation(null);
    const result = await submitAction({ action: 'evaluate', ip: testIp });
    if (result?.success && result.result) setEvaluation(result.result as Evaluation);
  };

  const handleRevoke = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!revokeRuleId) return;
    const result = await submitAction({
      action: 'revoke',
      ruleId: revokeRuleId,
      reason: revokeReason,
    });
    if (result?.success) setRevokeRuleId(null);
  };

  const activeCount = rules.filter(rule => rule.active).length;

  return (
    <section className="dnx-liquid-panel rounded-xl border border-border p-5 sm:p-6 space-y-6" aria-labelledby="ip-access-title">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Shield className="text-brand" size={19} />
            <h2 id="ip-access-title" className="text-base sm:text-lg font-bold text-ink">IP Access Rules</h2>
            <span className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide border border-accent/30 bg-accent/10 text-accent">Dry run</span>
          </div>
          <p className="text-xs text-muted max-w-2xl">
            Create temporary allow/block rules and simulate how they would match. No visitor requests are denied or routed differently.
          </p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading || saving}
          className="inline-flex items-center justify-center gap-1.5 rounded-md border border-border px-3 py-2 text-xs font-semibold text-muted hover:text-ink disabled:opacity-50"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
          Refresh
        </button>
      </div>

      <div className="rounded-lg border border-accent/30 bg-accent/5 p-3.5 flex items-start gap-2.5">
        <AlertTriangle size={16} className="text-accent shrink-0 mt-0.5" />
        <div className="space-y-1">
          <p className="text-xs font-bold text-ink">Enforcement is disabled</p>
          <p className="text-[11px] leading-relaxed text-muted">
            Rules are stored for review and simulated only. The API guard and middleware do not consult this list. Allowlist precedence and administrator recovery protection apply to the simulation.
          </p>
        </div>
      </div>

      {feedback && (
        <div role={feedback.type === 'error' ? 'alert' : 'status'} className={`rounded-lg border p-3 text-xs ${feedback.type === 'error' ? 'border-rose-300/60 bg-rose-500/5 text-rose-700 dark:text-rose-300' : 'border-emerald-300/60 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300'}`}>
          {feedback.text}
        </div>
      )}

      {schemaReady === false && !loading ? (
        <div className="rounded-lg border border-border bg-surface/70 p-5 space-y-2">
          <p className="text-sm font-semibold text-ink">Dry-run schema not installed</p>
          <p className="text-xs text-muted">
            The admin console is ready, but the database migration has not been installed in this environment. No rule data was changed. The console will become available after the migration is separately reviewed and applied.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            <form onSubmit={handleCreate} className="rounded-lg border border-border bg-surface/70 p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Plus size={15} className="text-brand" />
                <h3 className="text-sm font-bold text-ink">Add a dry-run rule</h3>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-muted">Rule type</span>
                  <select
                    value={ruleType}
                    onChange={event => setRuleType(event.target.value as 'allow' | 'block')}
                    className="w-full rounded-md border border-border bg-paper px-3 py-2 text-xs text-ink"
                  >
                    <option value="block">Block (simulate)</option>
                    <option value="allow">Allow (recovery)</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className="text-[11px] font-semibold text-muted">Expiry</span>
                  <select
                    value={expiryHours}
                    onChange={event => setExpiryHours(event.target.value)}
                    disabled={ruleType === 'allow' && permanentAllow}
                    className="w-full rounded-md border border-border bg-paper px-3 py-2 text-xs text-ink disabled:opacity-50"
                  >
                    <option value="24">24 hours</option>
                    <option value="168">7 days</option>
                    <option value="720">30 days</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-muted">IPv4, IPv6 or CIDR range</span>
                <input
                  value={cidr}
                  onChange={event => setCidr(event.target.value)}
                  placeholder="203.0.113.0/24 or 2001:db8::/64"
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full rounded-md border border-border bg-paper px-3 py-2 text-xs font-mono text-ink placeholder:text-muted/70"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-muted">Reason / operator notes</span>
                <textarea
                  value={reason}
                  onChange={event => setReason(event.target.value)}
                  rows={2}
                  maxLength={240}
                  placeholder="Explain why this rule is being added"
                  className="w-full resize-y rounded-md border border-border bg-paper px-3 py-2 text-xs text-ink placeholder:text-muted/70"
                />
              </label>

              {ruleType === 'allow' && (
                <label className="inline-flex items-center gap-2 text-[11px] text-muted">
                  <input type="checkbox" checked={permanentAllow} onChange={event => setPermanentAllow(event.target.checked)} />
                  Keep this allow rule until manually revoked
                </label>
              )}

              <button
                type="submit"
                disabled={saving || loading || schemaReady === false}
                className="inline-flex w-full items-center justify-center gap-2 rounded-md bg-brand px-4 py-2.5 text-xs font-semibold text-brand-fg hover:opacity-90 disabled:opacity-50"
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
                Add dry-run rule
              </button>
              <p className="text-[10px] leading-relaxed text-muted">
                Block rules expire within 30 days, must be /24 or narrower for IPv4 and /64 or narrower for IPv6, and cannot include the current administrator connection or protected network ranges.
              </p>
            </form>

            <form onSubmit={handleEvaluate} className="rounded-lg border border-border bg-surface/70 p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Eye size={15} className="text-brand" />
                <h3 className="text-sm font-bold text-ink">Simulate an address</h3>
              </div>
              <p className="text-[11px] text-muted">This test runs the rule matcher only. The entered address is not written to the rules or audit tables.</p>
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-muted">Test IPv4 or IPv6 address</span>
                <input
                  value={testIp}
                  onChange={event => setTestIp(event.target.value)}
                  placeholder="8.8.8.8"
                  autoComplete="off"
                  spellCheck={false}
                  className="w-full rounded-md border border-border bg-paper px-3 py-2 text-xs font-mono text-ink placeholder:text-muted/70"
                />
              </label>
              <button
                type="submit"
                disabled={saving || loading}
                className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-border bg-paper px-4 py-2.5 text-xs font-semibold text-ink hover:border-brand disabled:opacity-50"
              >
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Eye size={14} />}
                Evaluate dry-run only
              </button>

              {evaluation && (
                <div className={`rounded-lg border p-3 space-y-1 ${evaluation.decision === 'block' ? 'border-accent/40 bg-accent/5' : 'border-emerald-400/40 bg-emerald-500/5'}`} role="status" aria-live="polite">
                  <p className="text-xs font-bold text-ink">
                    {evaluation.decision === 'block' ? 'Would be blocked (dry-run)' : evaluation.decision === 'allow' ? 'Would be allowed (dry-run)' : 'No matching rule (monitor only)'}
                  </p>
                  <p className="text-[11px] text-muted">
                    {evaluation.source === 'operator_recovery'
                      ? 'Protected administrator recovery connection'
                      : evaluation.matchedRule
                        ? evaluation.matchedRule.networkCidr + ' — ' + evaluation.matchedRule.reason
                        : 'No active allow or block rule matched this address'}
                  </p>
                  <p className="text-[10px] text-muted">Enforcement enabled: No</p>
                </div>
              )}
            </form>
          </div>

          <div className="rounded-lg border border-border bg-surface/70 overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-4">
              <div>
                <h3 className="text-sm font-bold text-ink">Configured rules</h3>
                <p className="text-[11px] text-muted">{activeCount} active dry-run rule{activeCount === 1 ? '' : 's'}</p>
              </div>
              <span className="text-[10px] text-muted">Up to 250 most recent rules</span>
            </div>

            {loading ? (
              <div className="p-6 text-center text-xs text-muted"><Loader2 size={16} className="inline animate-spin mr-2" />Loading rules…</div>
            ) : rules.length === 0 ? (
              <div className="p-6 text-center text-xs text-muted">No IP access rules have been configured.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[680px] text-left text-xs">
                  <thead className="bg-paper text-muted">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Type</th>
                      <th className="px-4 py-3 font-semibold">Network</th>
                      <th className="px-4 py-3 font-semibold">Reason</th>
                      <th className="px-4 py-3 font-semibold">Status / expiry</th>
                      <th className="px-4 py-3 font-semibold">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rules.map(rule => (
                      <tr key={rule.id} className="border-t border-border">
                        <td className="px-4 py-3">
                          <span className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${rule.ruleType === 'block' ? 'bg-accent/10 text-accent' : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}`}>
                            {rule.ruleType}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono text-ink">{rule.networkCidr}</td>
                        <td className="px-4 py-3 text-muted max-w-[260px] whitespace-normal">{rule.reason}</td>
                        <td className="px-4 py-3 text-muted">
                          <span className="block font-semibold text-ink">{rule.revokedAt ? 'Revoked' : rule.active ? 'Active' : 'Expired'}</span>
                          <span>{formatDate(rule.expiresAt)}</span>
                        </td>
                        <td className="px-4 py-3">
                          {rule.active ? (
                            <button type="button" onClick={() => setRevokeRuleId(rule.id)} disabled={saving} className="rounded-md border border-border px-2.5 py-1.5 font-semibold text-muted hover:border-accent hover:text-accent disabled:opacity-50">
                              Revoke
                            </button>
                          ) : <span className="text-muted">—</span>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {revokeRuleId && (
            <form onSubmit={handleRevoke} className="rounded-lg border border-accent/30 bg-accent/5 p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-bold text-ink">Revoke selected dry-run rule</p>
                <button type="button" onClick={() => setRevokeRuleId(null)} aria-label="Cancel revoke" className="rounded p-1 text-muted hover:text-ink"><X size={14} /></button>
              </div>
              <label className="block space-y-1">
                <span className="text-[11px] font-semibold text-muted">Revocation reason</span>
                <input value={revokeReason} onChange={event => setRevokeReason(event.target.value)} maxLength={240} className="w-full rounded-md border border-border bg-paper px-3 py-2 text-xs text-ink" />
              </label>
              <div className="flex justify-end">
                <button type="submit" disabled={saving} className="rounded-md bg-accent px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">Confirm revoke</button>
              </div>
            </form>
          )}

          <div className="rounded-lg border border-border bg-surface/50 p-4 space-y-2">
            <div className="flex items-center gap-2"><Clock3 size={14} className="text-muted" /><h3 className="text-xs font-bold text-ink">Recent rule audit trail</h3></div>
            {events.length === 0 ? (
              <p className="text-[11px] text-muted">No rule changes recorded yet.</p>
            ) : (
              <ul className="space-y-2">
                {events.slice(0, 10).map(event => (
                  <li key={event.id} className="flex flex-wrap items-start justify-between gap-2 border-t border-border pt-2 first:border-0 first:pt-0">
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-ink">
                        {event.eventType === 'rule_created' ? 'Created' : 'Revoked'} {event.ruleType} rule: <span className="font-mono">{event.networkCidr}</span>
                      </p>
                      <p className="text-[10px] text-muted">{event.reason}</p>
                    </div>
                    <time className="text-[10px] text-muted whitespace-nowrap">{formatDate(event.occurredAt)}</time>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </section>
  );
}
