'use client';

import React, { useState, useEffect } from 'react';
import {
  Settings,
  ShieldCheck,
  Server,
  Sparkles,
  Key,
  CreditCard,
  Tv,
  CheckCircle2,
  RefreshCw,
  Loader2,
  Lock,
  UserCheck,
  AlertTriangle,
  KeyRound,
  Eye,
  EyeOff,
} from 'lucide-react';

type EnvironmentCheck = {
  id: string;
  name: string;
  scope: string;
  required: boolean;
  configured: boolean;
  security: string;
};

type NvidiaSyntheticEvaluationView = {
  provider: string;
  model: string;
  markerConfirmed: true;
  latencyMs: number;
  usage: { promptTokens: number; completionTokens: number; totalTokens: number };
};

export default function AdminSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [environmentChecks, setEnvironmentChecks] = useState<EnvironmentCheck[]>([]);
  const [environmentName, setEnvironmentName] = useState('unknown');
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [environmentError, setEnvironmentError] = useState<string | null>(null);
  const [publicPrivilegedKeys, setPublicPrivilegedKeys] = useState<string[]>([]);
  const [nvidiaEvalLoading, setNvidiaEvalLoading] = useState(false);
  const [nvidiaEvalResult, setNvidiaEvalResult] = useState<NvidiaSyntheticEvaluationView | null>(null);
  const [nvidiaEvalError, setNvidiaEvalError] = useState<string | null>(null);

  // Password Rotation State
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [pwdLoading, setPwdLoading] = useState(false);
  const [pwdSuccess, setPwdSuccess] = useState<string | null>(null);
  const [pwdError, setPwdError] = useState<string | null>(null);

  const fetchSettings = async () => {
    setLoading(true);
    setEnvironmentError(null);
    try {
      const res = await fetch('/api/admin/settings/environment', { cache: 'no-store' });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        throw new Error(json?.error || 'Unable to inspect runtime environment configuration.');
      }
      setEnvironmentChecks(Array.isArray(json.checks) ? json.checks : []);
      setEnvironmentName(json.environment || 'unknown');
      setCheckedAt(json.checkedAt || null);
      setPublicPrivilegedKeys(Array.isArray(json.publicPrivilegedKeys) ? json.publicPrivilegedKeys : []);
    } catch (error: any) {
      setEnvironmentError(error?.message || 'Unable to inspect runtime environment configuration.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchSettings();
  }, []);

  const runNvidiaSyntheticCheck = async () => {
    setNvidiaEvalLoading(true);
    setNvidiaEvalError(null);
    setNvidiaEvalResult(null);
    try {
      // No body is sent. The server owns the fixed synthetic prompt.
      const res = await fetch('/api/admin/ai/nvidia-synthetic-eval', {
        method: 'POST',
        cache: 'no-store',
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || data?.success !== true || !data?.evaluation) {
        throw new Error(data?.error || 'NVIDIA synthetic evaluation is unavailable.');
      }
      setNvidiaEvalResult(data.evaluation as NvidiaSyntheticEvaluationView);
    } catch (error: any) {
      setNvidiaEvalError(error?.message || 'NVIDIA synthetic evaluation could not be completed.');
    } finally {
      setNvidiaEvalLoading(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdLoading(true);
    setPwdSuccess(null);
    setPwdError(null);

    if (newPassword !== confirmPassword) {
      setPwdError('New password and confirmation do not match.');
      setPwdLoading(false);
      return;
    }

    if (newPassword.length < 8) {
      setPwdError('New password must be at least 8 characters long.');
      setPwdLoading(false);
      return;
    }

    try {
      const res = await fetch('/api/admin/account/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword,
          newPassword,
          confirmPassword,
        }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to update administrator password.');

      setPwdSuccess('Your administrator password has been securely updated.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err: any) {
      setPwdError(err.message || 'Error updating password');
    } finally {
      setPwdLoading(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink">
            System & Account Settings
          </h1>
          <p className="text-xs sm:text-sm text-muted mt-1">
            Administrator credentials, bootstrap lock verification, and environment parameters.
          </p>
        </div>
        <button
          onClick={fetchSettings}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-surface text-xs font-medium text-ink hover:bg-slate-50 dark:hover:bg-surface transition-colors self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw size={13} /> Refresh Config
        </button>
      </div>

      {/* Admin Account Security & Password Rotation */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Administrator Status & Bootstrap State */}
        <div className="p-6 sm:p-8 rounded-md bg-surface border border-border shadow-sm space-y-5">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-ink flex items-center gap-2">
              <UserCheck size={18} className="text-brand" />
              Administrator Account Status
            </h2>
            <p className="text-xs text-muted">
              Role authentication, setup key lockdown, and active session properties.
            </p>
          </div>

          <div className="space-y-3 text-xs">
            <div className="p-3 rounded-md bg-paper flex items-center justify-between">
              <div>
                <span className="text-muted text-[11px]">Administrator Access:</span>
                <div className="font-bold text-ink mt-0.5">
                  Verified Super-Admin (admin_users table)
                </div>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-bold text-[11px]">
                <CheckCircle2 size={12} /> Active
              </span>
            </div>

            <div className="p-3 rounded-md bg-paper flex items-center justify-between">
              <div>
                <span className="text-muted text-[11px]">Production Bootstrap State:</span>
                <div className="font-bold text-ink mt-0.5">
                  Not verified by this page
                </div>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-brand text-brand-fg/10 text-brand font-bold text-[11px]">
                <AlertTriangle size={12} /> Not verified
              </span>
            </div>

            <div className="p-3.5 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200/60 dark:border-amber-900/60 text-[11px] text-amber-800 dark:text-amber-300">
              <p className="font-bold">Bootstrap security is not attested here</p>
              <p className="mt-0.5 text-muted leading-relaxed">
                This page does not claim that a setup route is locked or that an ADMIN_SETUP_KEY is present. Verify the deployed bootstrap route and its server-side authorization policy separately.
              </p>
            </div>
          </div>
        </div>

        {/* Change Administrator Password Form */}
        <div className="p-6 sm:p-8 rounded-md bg-surface border border-border shadow-sm space-y-5">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-ink flex items-center gap-2">
              <KeyRound size={18} className="text-emerald-600 dark:text-emerald-400" />
              Rotate Administrator Password
            </h2>
            <p className="text-xs text-muted">
              Direct Supabase Auth rotation. Enforces strict length and complexity requirements.
            </p>
          </div>

          {pwdError && (
            <div className="p-3 rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-xs text-rose-600 dark:text-rose-400 flex items-center gap-2">
              <AlertTriangle size={14} className="shrink-0" />
              <span>{pwdError}</span>
            </div>
          )}

          {pwdSuccess && (
            <div className="p-3 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-900 text-xs text-emerald-600 dark:text-emerald-400 flex items-center gap-2">
              <CheckCircle2 size={14} className="shrink-0" />
              <span>{pwdSuccess}</span>
            </div>
          )}

          <form onSubmit={handleChangePassword} className="space-y-3.5 text-xs">
            <div className="space-y-1">
              <label className="font-semibold text-ink">
                Current Password *
              </label>
              <div className="relative">
                <input
                  type={showCurrent ? 'text' : 'password'}
                  required
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  placeholder="Enter current administrator password..."
                  className="w-full px-3 py-2 pr-9 rounded-md bg-paper border border-border text-ink focus:outline-none focus:ring-2 focus:ring-brand text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowCurrent(!showCurrent)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink cursor-pointer"
                >
                  {showCurrent ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-ink">
                New Password (Min 8 chars, mixed case, number) *
              </label>
              <div className="relative">
                <input
                  type={showNew ? 'text' : 'password'}
                  required
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter new strong password..."
                  className="w-full px-3 py-2 pr-9 rounded-md bg-paper border border-border text-ink focus:outline-none focus:ring-2 focus:ring-brand text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowNew(!showNew)}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted hover:text-ink cursor-pointer"
                >
                  {showNew ? <EyeOff size={14} /> : <Eye size={14} />}
                </button>
              </div>
            </div>

            <div className="space-y-1">
              <label className="font-semibold text-ink">
                Confirm New Password *
              </label>
              <input
                type="password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password..."
                className="w-full px-3 py-2 rounded-md bg-paper border border-border text-ink focus:outline-none focus:ring-2 focus:ring-brand text-xs"
              />
            </div>

            <div className="pt-2">
              <button
                type="submit"
                disabled={pwdLoading || !currentPassword || !newPassword || !confirmPassword}
                className="inline-flex items-center justify-center gap-2 w-full py-2.5 rounded-md bg-brand-600 hover:bg-brand-500 text-white font-semibold shadow-xs disabled:opacity-50 transition-colors cursor-pointer"
              >
                {pwdLoading ? <Loader2 size={14} className="animate-spin" /> : <Lock size={14} />}
                Rotate Administrator Password
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Environment Variable Audit Table */}
      <div className="p-6 sm:p-8 rounded-md bg-surface border border-border shadow-sm space-y-6">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-ink flex items-center gap-2">
            <Server size={18} className="text-brand" />
            Runtime Environment Configuration ({environmentName})
          </h2>
          <p className="text-xs text-muted">
            Runtime presence check only. Secret values are never returned to this page; presence does not prove that a credential is valid or authorized.
          </p>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted">
          <span>Last checked: {checkedAt ? new Date(checkedAt).toLocaleString() : 'Not checked yet'}</span>
          <span>Presence only · no secrets displayed</span>
        </div>
        {publicPrivilegedKeys.length > 0 && (
          <div role="alert" className="p-3 rounded-md border border-rose-300 bg-rose-50 text-xs text-rose-700 dark:bg-rose-950/30 dark:text-rose-300">
            Critical: privileged Supabase key names detected with a NEXT_PUBLIC_ prefix: {publicPrivilegedKeys.join(', ')}. Remove these variables from the deployment immediately.
          </div>
        )}
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-border text-muted">
                <th className="pb-3 font-semibold">Variable Name</th>
                <th className="pb-3 font-semibold">Scope</th>
                <th className="pb-3 font-semibold">Status</th>
                <th className="pb-3 font-semibold">Security Level</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/60 font-mono text-[11px]">
              {environmentError ? (
                <tr>
                  <td colSpan={4} className="py-5 px-3 text-rose-600 dark:text-rose-400">
                    <div role="alert" className="flex flex-wrap items-center gap-3">
                      <span>{environmentError}</span>
                      <button type="button" onClick={() => fetchSettings()} className="underline font-bold">Retry</button>
                    </div>
                  </td>
                </tr>
              ) : loading ? (
                <tr><td colSpan={4} className="py-5 text-center text-muted">Checking runtime variable presence…</td></tr>
              ) : environmentChecks.length === 0 ? (
                <tr><td colSpan={4} className="py-5 text-center text-muted">No environment checks were returned.</td></tr>
              ) : environmentChecks.map((check) => (
                <tr key={check.id}>
                  <td className="py-3 font-semibold text-ink">{check.name}</td>
                  <td className="py-3 text-muted">{check.scope}</td>
                  <td className={`py-3 font-bold ${check.configured ? 'text-emerald-600 dark:text-emerald-400' : check.required ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}>
                    {check.configured ? 'PRESENT' : check.required ? 'MISSING' : 'OPTIONAL / MISSING'}
                  </td>
                  <td className="py-3 text-muted">{check.security}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {environmentName === 'preview' && (
        <section className="p-6 sm:p-8 rounded-md bg-surface border border-border shadow-sm space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-ink flex items-center gap-2">
                <Sparkles size={18} className="text-brand" />
                NVIDIA API Catalog — Synthetic Preview Check
              </h2>
              <p className="text-xs text-muted max-w-2xl">
                Owner-only connectivity test. It sends one fixed synthetic marker to NVIDIA, never visitor messages or documents, and does not enable website support or document AI.
              </p>
            </div>
            <button
              type="button"
              onClick={runNvidiaSyntheticCheck}
              disabled={nvidiaEvalLoading}
              className="inline-flex items-center justify-center gap-2 rounded-md bg-brand-600 px-4 py-2.5 text-xs font-semibold text-white shadow-sm hover:bg-brand-500 disabled:opacity-50 transition-colors cursor-pointer shrink-0"
            >
              {nvidiaEvalLoading ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
              {nvidiaEvalLoading ? 'Testing NVIDIA…' : 'Run synthetic check'}
            </button>
          </div>
          <p className="text-[11px] text-muted">
            Runs only on this release Preview branch, requires a separate Sensitive Preview key and explicit test switches, and is limited to one attempt per 15 minutes.
          </p>
          {nvidiaEvalError && (
            <div role="alert" className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-300">
              {nvidiaEvalError}
            </div>
          )}
          {nvidiaEvalResult && (
            <div role="status" className="rounded-md border border-emerald-300 bg-emerald-50 p-3 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/30 dark:text-emerald-300 space-y-1">
              <div className="font-bold flex items-center gap-2"><CheckCircle2 size={14} /> NVIDIA synthetic response confirmed</div>
              <div>Model: <span className="font-mono">{nvidiaEvalResult.model}</span></div>
              <div>Latency: {nvidiaEvalResult.latencyMs} ms · Tokens: {nvidiaEvalResult.usage.totalTokens} ({nvidiaEvalResult.usage.promptTokens} in / {nvidiaEvalResult.usage.completionTokens} out)</div>
            </div>
          )}
        </section>
      )}

      {/* Operational Constants */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="p-6 rounded-md bg-surface border border-border shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <CreditCard size={18} className="text-emerald-600" />
            <h3 className="text-sm font-bold text-ink">Payment System Rules</h3>
          </div>
          <ul className="space-y-2.5 text-xs text-muted">
            <li className="flex items-center justify-between">
              <span>Active Subscription Plans</span>
              <strong className="text-ink">Weekly ($1), Monthly ($3), Yearly ($27), Pro tiers</strong>
            </li>
            <li className="flex items-center justify-between">
              <span>Payment Window</span>
              <strong className="text-ink">20 Minutes</strong>
            </li>
            <li className="flex items-center justify-between">
              <span>Network / Chain</span>
              <strong className="text-ink">Polygon PoS (Chain ID 137)</strong>
            </li>
            <li className="flex items-center justify-between">
              <span>Unique Precision</span>
              <strong className="text-ink">6 Decimals (Micro-units)</strong>
            </li>
            <li className="flex items-center justify-between">
              <span>Replay Defense</span>
              <strong className="text-emerald-600 font-bold">Consumed Deposit ID Tracking</strong>
            </li>
          </ul>
        </div>

        <div className="p-6 rounded-md bg-surface border border-border shadow-sm space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck size={18} className="text-brand" />
              <h3 className="text-sm font-bold text-ink">Tool Access Management</h3>
            </div>
            <a
              href="/admin/tools"
              className="text-xs font-semibold text-brand hover:underline"
            >
              Configure Tools →
            </a>
          </div>
          <p className="text-xs text-muted leading-relaxed">
            Configure access rules per PDF tool. Choose between public unrestricted access or mandatory sign-up per tool.
          </p>
          <div className="pt-2">
            <a
              href="/admin/tools"
              className="inline-flex items-center justify-center w-full px-3 py-2 rounded-md bg-brand text-white text-xs font-semibold hover:bg-brand/90 transition-colors"
            >
              Open Tool Access Dashboard
            </a>
          </div>
        </div>

        <div className="p-6 rounded-md bg-surface border border-border shadow-sm space-y-4">
          <div className="flex items-center gap-2">
            <Tv size={18} className="text-brand" />
            <h3 className="text-sm font-bold text-ink">Monetag Ad Integration</h3>
          </div>
          <ul className="space-y-2.5 text-xs text-muted">
            <li className="flex items-center justify-between">
              <span>Monetag Zone ID</span>
              <strong className="text-ink">289364</strong>
            </li>
            <li className="flex items-center justify-between">
              <span>Anonymous User Plan</span>
              <strong className="text-ink">Free (Ads Active)</strong>
            </li>
            <li className="flex items-center justify-between">
              <span>Registered Free User</span>
              <strong className="text-ink">Free (Ads Active)</strong>
            </li>
            <li className="flex items-center justify-between">
              <span>Ad-Free Paid User</span>
              <strong className="text-emerald-600 font-bold">Ads Suppressed + SW Cleaned</strong>
            </li>
            <li className="flex items-center justify-between">
              <span>Service Worker</span>
              <strong className="text-ink">public/sw.js</strong>
            </li>
          </ul>
        </div>
      </div>
    </div>
  );
}
