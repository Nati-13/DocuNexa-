'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2, Globe, Loader2, Plus, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';

type IpRule = {
  id: string;
  network: string;
  address_family: number;
  prefix_length: number;
  effect: 'allow' | 'deny';
  reason: string;
  notes: string | null;
  enabled: boolean;
  created_at: string;
  expires_at: string | null;
};

type Snapshot = {
  mode: 'off' | 'enforce';
  currentIp: string;
  rules: IpRule[];
};

export function AdminIpAccessPanel() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [network, setNetwork] = useState('');
  const [prefix, setPrefix] = useState('32');
  const [effect, setEffect] = useState<'allow' | 'deny'>('allow');
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [expiresAt, setExpiresAt] = useState('');

  const reload = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/admin/security/ip-access', { cache: 'no-store' });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'Unable to read IP access rules.');
      setSnapshot(data);
    } catch (loadError: unknown) {
      setError(loadError instanceof Error ? loadError.message : 'Unable to read IP access rules.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void reload(); }, [reload]);

  const sendAction = async (payload: Record<string, unknown>) => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/admin/security/ip-access', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || 'IP access change failed.');
      setNotice('IP access settings were updated and audited.');
      await reload();
      return true;
    } catch (actionError: unknown) {
      setError(actionError instanceof Error ? actionError.message : 'IP access change failed.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleCreateRule = async (event: React.FormEvent) => {
    event.preventDefault();
    const parsedExpiry = expiresAt ? new Date(expiresAt) : null;
    const ok = await sendAction({
      action: 'create_rule',
      network,
      prefixLength: Number(prefix),
      effect,
      reason,
      notes,
      expiresAt: parsedExpiry && Number.isFinite(parsedExpiry.getTime()) ? parsedExpiry.toISOString() : null,
    });
    if (ok) {
      setNetwork('');
      setPrefix('32');
      setReason('');
      setNotes('');
      setExpiresAt('');
    }
  };

  const handleModeChange = async (mode: 'off' | 'enforce') => {
    await sendAction({ action: 'mode', mode });
  };

  return (
    <section className="rounded-2xl border border-white/30 dark:border-white/10 bg-surface/70 p-5 sm:p-7 shadow-xl shadow-slate-950/5 backdrop-blur-2xl space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-brand">
            <Globe size={18} />
            <span className="text-[11px] font-bold uppercase tracking-[0.16em]">Network perimeter</span>
          </div>
          <h2 className="text-lg font-bold text-ink">IP access control</h2>
          <p className="text-xs text-muted max-w-2xl">
            Manage IPv4 and IPv6 allow/deny rules for the administrator portal and its protected APIs.
            More-specific rules take precedence; deny wins on a tie. When Allow rules exist, they form an allowlist.
          </p>
        </div>
        <button type="button" onClick={() => void reload()} disabled={loading || saving}
          className="inline-flex items-center gap-2 self-start rounded-xl border border-border/80 bg-surface/70 px-3 py-2 text-xs font-semibold text-ink shadow-sm backdrop-blur-xl hover:bg-surface disabled:opacity-50">
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} /> Refresh
        </button>
      </div>

      {error && <div role="alert" className="rounded-xl border border-rose-400/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">{error}</div>}
      {notice && <div role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300">{notice}</div>}

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="rounded-xl border border-white/30 dark:border-white/10 bg-white/30 dark:bg-white/5 p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Detected administrator IP</p>
          <p className="mt-1 break-all font-mono text-sm font-semibold text-ink">{loading ? 'Checking…' : snapshot?.currentIp || 'Unavailable'}</p>
          <p className="mt-1 text-[10px] text-muted">Use this address to create your initial Allow rule before enabling enforcement.</p>
        </div>
        <div className="rounded-xl border border-white/30 dark:border-white/10 bg-white/30 dark:bg-white/5 p-4">
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted">Enforcement mode</p>
          <div className="mt-2 flex items-center gap-2">
            <select value={snapshot?.mode || 'off'} disabled={loading || saving}
              onChange={(event) => void handleModeChange(event.target.value as 'off' | 'enforce')}
              className="min-w-0 flex-1 rounded-lg border border-border bg-surface/80 px-3 py-2 text-xs text-ink">
              <option value="off">Off — no IP blocking</option>
              <option value="enforce">Enforce IP rules</option>
            </select>
            {snapshot?.mode === 'enforce'
              ? <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-600"><ShieldCheck size={14} /> Active</span>
              : <span className="text-[10px] font-bold text-muted">Inactive</span>}
          </div>
        </div>
      </div>

      {snapshot?.mode === 'enforce' && (
        <div className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-amber-500/10 p-3 text-[11px] text-amber-800 dark:text-amber-200">
          <AlertTriangle size={15} className="mt-0.5 shrink-0" />
          <span>Enforcement is live for Admin routes and APIs. Keep at least one Allow rule matching your current administrator IP. The API prevents changes that would lock out the current session.</span>
        </div>
      )}

      <form onSubmit={handleCreateRule} className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-6 gap-3 rounded-xl border border-white/20 bg-white/20 dark:bg-black/10 p-4">
        <div className="sm:col-span-2 xl:col-span-2">
          <label className="mb-1 block text-[10px] font-semibold text-muted">IP address</label>
          <input required value={network} onChange={(event) => {
            const value = event.target.value.trim();
            setNetwork(value);
            if (value.includes(':')) setPrefix('128');
            else if (value.includes('.')) setPrefix('32');
          }} placeholder="203.0.113.25" className="w-full rounded-lg border border-border bg-surface/80 px-3 py-2 text-xs font-mono text-ink" />
        </div>
        <div>
          <label className="mb-1 block text-[10px] font-semibold text-muted">Prefix</label>
          <input required type="number" value={prefix} onChange={(event) => setPrefix(event.target.value)} min={network.includes(':') ? 32 : 16} max={network.includes(':') ? 128 : 32}
            className="w-full rounded-lg border border-border bg-surface/80 px-3 py-2 text-xs text-ink" />
        </div>
        <div>
          <label className="mb-1 block text-[10px] font-semibold text-muted">Effect</label>
          <select value={effect} onChange={(event) => setEffect(event.target.value as 'allow' | 'deny')} className="w-full rounded-lg border border-border bg-surface/80 px-3 py-2 text-xs text-ink">
            <option value="allow">Allow</option>
            <option value="deny">Deny</option>
          </select>
        </div>
        <div className="sm:col-span-2">
          <label className="mb-1 block text-[10px] font-semibold text-muted">Reason (required)</label>
          <input required minLength={5} maxLength={240} value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Trusted admin network" className="w-full rounded-lg border border-border bg-surface/80 px-3 py-2 text-xs text-ink" />
        </div>
        <div className="sm:col-span-2 xl:col-span-3">
          <label className="mb-1 block text-[10px] font-semibold text-muted">{effect === 'deny' ? 'Expiry (required for Deny)' : 'Expiry (optional)'}</label>
          <input type="datetime-local" required={effect === 'deny'} value={expiresAt} onChange={(event) => setExpiresAt(event.target.value)} className="w-full rounded-lg border border-border bg-surface/80 px-3 py-2 text-xs text-ink" />
        </div>
        <div className="sm:col-span-2 xl:col-span-3">
          <label className="mb-1 block text-[10px] font-semibold text-muted">Notes (optional)</label>
          <input maxLength={500} value={notes} onChange={(event) => setNotes(event.target.value)} placeholder="Additional context" className="w-full rounded-lg border border-border bg-surface/80 px-3 py-2 text-xs text-ink" />
        </div>
        <div className="sm:col-span-2 xl:col-span-6 flex justify-end">
          <button type="submit" disabled={saving || loading}
            className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-xs font-bold text-brand-fg shadow-lg shadow-brand/10 transition hover:opacity-90 disabled:opacity-50">
            {saving ? <Loader2 size={14} className="animate-spin" /> : <Plus size={14} />} Add IP rule
          </button>
        </div>
      </form>

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted">Configured rules</h3>
          <span className="rounded-full border border-border/70 bg-surface/50 px-2 py-1 text-[10px] font-semibold text-muted">{snapshot?.rules.length || 0} active rules</span>
        </div>
        {loading ? <div className="flex items-center gap-2 py-6 text-xs text-muted"><Loader2 className="animate-spin" size={15} /> Loading network rules…</div>
          : !snapshot?.rules.length ? <p className="rounded-xl border border-dashed border-border p-5 text-center text-xs text-muted">No IP rules configured. The current mode does not restrict Admin access.</p>
          : <div className="space-y-2">
            {snapshot.rules.map((rule) => (
              <div key={rule.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-white/20 bg-white/25 dark:bg-white/5 p-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-ink">{rule.network}/{rule.prefix_length}</span>
                    <span className={'rounded-full px-2 py-0.5 text-[9px] font-bold uppercase ' + (rule.effect === 'allow' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-rose-500/10 text-rose-700 dark:text-rose-300')}>{rule.effect}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-muted">{rule.reason}</p>
                  <p className="mt-1 text-[10px] text-muted">{rule.expires_at ? 'Expires ' + new Date(rule.expires_at).toLocaleString() : 'No expiry'}{rule.notes ? ' · ' + rule.notes : ''}</p>
                </div>
                <button type="button" disabled={saving} onClick={() => void sendAction({ action: 'disable_rule', ruleId: rule.id })}
                  className="inline-flex items-center gap-2 self-start rounded-lg border border-border px-3 py-2 text-[10px] font-semibold text-muted transition hover:border-rose-400/50 hover:text-rose-600 disabled:opacity-40">
                  <Trash2 size={13} /> Disable
                </button>
              </div>
            ))}
          </div>}
      </div>
    </section>
  );
}
