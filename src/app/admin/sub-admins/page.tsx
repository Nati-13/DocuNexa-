'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Loader2, RefreshCw, ShieldCheck, ShieldX, UserCog, UserPlus, Save, Trash2, X } from 'lucide-react';
import {
  GRANTABLE_ADMIN_PERMISSIONS,
  type AdminPermission,
} from '@/lib/admin/permissionCatalog';

type SubAdmin = {
  userId: string;
  email: string;
  permissions: AdminPermission[];
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
};

export default function SubAdminsPage() {
  const [subAdmins, setSubAdmins] = useState<SubAdmin[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [permissions, setPermissions] = useState<AdminPermission[]>([]);
  const [editingUserId, setEditingUserId] = useState<string | null>(null);

  const groups = useMemo(() => Array.from(new Set(GRANTABLE_ADMIN_PERMISSIONS.map((item) => item.group))), []);

  const loadSubAdmins = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch('/api/admin/sub-admins', { cache: 'no-store' });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) throw new Error(data?.error || 'Unable to load Sub-admins.');
      setSubAdmins(Array.isArray(data.subAdmins) ? data.subAdmins : []);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load Sub-admins.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void loadSubAdmins(); }, [loadSubAdmins]);

  const resetEditor = () => {
    setEditingUserId(null);
    setEmail('');
    setPermissions([]);
    setNotice(null);
    setError(null);
  };

  const beginEdit = (member: SubAdmin) => {
    setEditingUserId(member.userId);
    setEmail(member.email);
    setPermissions([...member.permissions]);
    setNotice(null);
    setError(null);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const togglePermission = (permission: AdminPermission, checked: boolean) => {
    setPermissions((current) => checked
      ? Array.from(new Set([...current, permission]))
      : current.filter((item) => item !== permission));
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/admin/sub-admins', {
        method: editingUserId ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(editingUserId
          ? { userId: editingUserId, permissions }
          : { email: email.trim(), permissions }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) throw new Error(data?.error || 'Unable to save Sub-admin permissions.');
      const successMessage = editingUserId ? 'Sub-admin permissions updated.' : 'Sub-admin access created.';
      resetEditor();
      setNotice(successMessage);
      await loadSubAdmins();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save Sub-admin.');
    } finally {
      setSaving(false);
    }
  };

  const setActive = async (member: SubAdmin, isActive: boolean) => {
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/admin/sub-admins', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: member.userId, isActive }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) throw new Error(data?.error || 'Unable to update Sub-admin status.');
      setNotice(isActive ? 'Sub-admin access re-enabled.' : 'Sub-admin access disabled.');
      await loadSubAdmins();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update Sub-admin status.');
    }
  };

  const remove = async (member: SubAdmin) => {
    if (!window.confirm(`Remove administrator privileges for ${member.email}? Their normal DocuNexa user account will remain unchanged.`)) return;
    setError(null);
    setNotice(null);
    try {
      const response = await fetch('/api/admin/sub-admins', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: member.userId }),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok || !data?.success) throw new Error(data?.error || 'Unable to remove Sub-admin.');
      setNotice('Sub-admin privileges removed. The user account was preserved.');
      if (editingUserId === member.userId) resetEditor();
      await loadSubAdmins();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to remove Sub-admin.');
    }
  };

  return (
    <div className="space-y-7">
      <header className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <UserCog className="text-brand" size={22} />
            <h1 className="text-2xl font-extrabold text-ink">Sub-admin management</h1>
          </div>
          <p className="mt-1 text-sm text-muted">Create administrator roles and choose exactly what each Sub-admin can see or do.</p>
        </div>
        <button type="button" onClick={() => void loadSubAdmins()} className="inline-flex items-center gap-2 rounded-xl border border-white/30 bg-surface/70 px-3 py-2 text-xs font-semibold text-ink shadow-lg backdrop-blur-xl">
          <RefreshCw size={14} /> Refresh
        </button>
      </header>

      {error && <div role="alert" className="rounded-xl border border-rose-300/50 bg-rose-50/80 p-3 text-sm text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">{error}</div>}
      {notice && <div role="status" className="rounded-xl border border-emerald-300/40 bg-emerald-50/80 p-3 text-sm text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300">{notice}</div>}

      <section className="rounded-2xl border border-white/30 bg-surface/65 p-5 shadow-xl backdrop-blur-2xl space-y-5 dark:border-white/10">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-ink">{editingUserId ? 'Edit Sub-admin permissions' : 'Add a Sub-admin'}</h2>
            <p className="mt-1 text-xs text-muted">
              {editingUserId ? 'Change the selected administrator’s allowed actions.' : 'The person must already have a verified DocuNexa account.'}
            </p>
          </div>
          {editingUserId ? <button type="button" onClick={resetEditor} className="inline-flex items-center gap-1 text-xs text-muted hover:text-ink"><X size={14} /> Cancel</button> : <UserPlus size={18} className="text-brand" />}
        </div>

        <form onSubmit={submit} className="space-y-5">
          <div className="max-w-xl space-y-1.5">
            <label htmlFor="subadmin-email" className="text-xs font-semibold text-ink">Verified account email</label>
            <input id="subadmin-email" type="email" required disabled={Boolean(editingUserId)} value={email} onChange={(event) => setEmail(event.target.value)} placeholder="person@example.com" className="w-full rounded-xl border border-border bg-paper/80 px-3 py-2.5 text-sm text-ink outline-none focus:ring-2 focus:ring-brand disabled:opacity-60" />
            {!editingUserId && <p className="text-[11px] text-muted">They must sign up and verify their email first. This screen never creates an unverified login.</p>}
          </div>

          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-ink">Allowed permissions</h3>
              <span className="text-[11px] text-muted tabular-nums">{permissions.length} selected</span>
            </div>
            {groups.map((group) => (
              <div key={group} className="space-y-2">
                <h4 className="text-xs font-bold uppercase tracking-wide text-muted">{group}</h4>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                  {GRANTABLE_ADMIN_PERMISSIONS.filter((item) => item.group === group).map((item) => (
                    <label key={item.key} className="flex items-start gap-2.5 rounded-xl border border-border/80 bg-paper/60 p-3 cursor-pointer hover:border-brand/40">
                      <input type="checkbox" checked={permissions.includes(item.key)} onChange={(event) => togglePermission(item.key, event.target.checked)} className="mt-0.5 accent-current" />
                      <span className="min-w-0">
                        <span className="block text-xs font-semibold text-ink">{item.label}</span>
                        <span className="mt-0.5 block text-[11px] leading-relaxed text-muted">{item.description}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-amber-300/40 bg-amber-50/60 p-3 dark:bg-amber-950/20">
            <p className="text-xs font-semibold text-amber-800 dark:text-amber-300">Owner-only controls are never assignable</p>
            <p className="mt-1 text-[11px] text-muted">Sub-admins cannot manage other admins, change Owner security settings, enforce the administrator IP policy, inspect secret environment settings, or run account-retention operations.</p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={saving || permissions.length === 0} className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-xs font-bold text-brand-fg shadow-lg shadow-brand/20 disabled:cursor-not-allowed disabled:opacity-50">
              {saving ? <Loader2 size={14} className="animate-spin" /> : editingUserId ? <Save size={14} /> : <UserPlus size={14} />}
              {editingUserId ? 'Save permissions' : 'Create Sub-admin'}
            </button>
            {editingUserId && <button type="button" onClick={resetEditor} className="rounded-xl border border-border px-4 py-2.5 text-xs font-semibold text-ink">Cancel</button>}
          </div>
        </form>
      </section>

      <section className="rounded-2xl border border-white/30 bg-surface/65 p-5 shadow-xl backdrop-blur-2xl dark:border-white/10">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 className="font-bold text-ink">Current Sub-admins</h2>
            <p className="mt-1 text-xs text-muted">{subAdmins.length} administrator accounts managed by the Owner.</p>
          </div>
          <ShieldCheck className="text-brand" size={20} />
        </div>
        {loading ? (
          <div className="flex items-center gap-2 py-10 text-sm text-muted"><Loader2 size={16} className="animate-spin" /> Loading Sub-admins…</div>
        ) : subAdmins.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted">No Sub-admins have been added.</p>
        ) : (
          <div className="space-y-3">
            {subAdmins.map((member) => (
              <div key={member.userId} className="rounded-xl border border-border/80 bg-paper/50 p-4">
                <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <strong className="truncate text-sm text-ink">{member.email}</strong>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${member.isActive ? 'bg-emerald-500/10 text-emerald-600' : 'bg-rose-500/10 text-rose-600'}`}>{member.isActive ? 'Active' : 'Disabled'}</span>
                    </div>
                    <p className="mt-1 text-xs text-muted">{member.permissions.length} permissions · Added {new Date(member.createdAt).toLocaleDateString()}</p>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button type="button" onClick={() => beginEdit(member)} className="rounded-lg border border-border px-3 py-2 text-[11px] font-semibold text-ink">Edit access</button>
                    <button type="button" onClick={() => void setActive(member, !member.isActive)} className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-[11px] font-semibold text-ink">
                      {member.isActive ? <ShieldX size={12} /> : <Check size={12} />}
                      {member.isActive ? 'Disable' : 'Enable'}
                    </button>
                    <button type="button" onClick={() => void remove(member)} className="inline-flex items-center gap-1 rounded-lg border border-rose-300/50 px-3 py-2 text-[11px] font-semibold text-rose-600">
                      <Trash2 size={12} /> Remove
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
