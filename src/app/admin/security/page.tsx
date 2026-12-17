'use client';

import React, { useState, useEffect } from 'react';
import {
  ShieldAlert,
  ShieldCheck,
  Key,
  Lock,
  QrCode,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Loader2,
  Copy,
  Check,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import { LockedAccountsConsole } from '@/components/admin/LockedAccountsConsole';
import { AdminIpAccessPanel } from '@/components/admin/AdminIpAccessPanel';

export default function AdminSecurityPage() {
  const [loading, setLoading] = useState(true);
  const [mfaStatusError, setMfaStatusError] = useState<string | null>(null);
  const [factors, setFactors] = useState<any[]>([]);
  const [aal, setAal] = useState<string>('aal1');
  const [enrollQr, setEnrollQr] = useState<string | null>(null);
  const [enrollSecret, setEnrollSecret] = useState<string | null>(null);
  const [factorId, setFactorId] = useState<string | null>(null);
  const [verifyCode, setVerifyCode] = useState('');
  const [verifying, setVerifying] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [copiedSecret, setCopiedSecret] = useState(false);

  const fetchMfaStatus = async () => {
    setLoading(true);
    setMfaStatusError(null);
    setStatusMessage(null);
    try {
      const supabase = createClient();
      const { data: aalData, error: aalError } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aalError || !aalData) {
        throw new Error(aalError?.message || 'Authenticator assurance status is unavailable.');
      }

      const { data: factorsData, error: factorsError } = await supabase.auth.mfa.listFactors();
      if (factorsError || !factorsData) {
        throw new Error(factorsError?.message || 'Registered MFA factors could not be loaded.');
      }

      setAal(aalData.currentLevel || 'aal1');
      // Only verified factors count as active MFA devices. Pending enrollment
      // factors must not be presented as active protection.
      setFactors((factorsData.all || []).filter((factor: any) => factor.status === 'verified'));
    } catch (err: any) {
      setMfaStatusError(err?.message || 'MFA status is currently unavailable.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMfaStatus();
  }, []);

  const handleStartEnrollment = async () => {
    setStatusMessage(null);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        issuer: 'DocuNexa',
        friendlyName: 'DocuNexa Admin Authenticator',
      });

      if (error || !data) {
        setStatusMessage({ type: 'error', text: error?.message || 'Failed to start MFA enrollment' });
        return;
      }

      setFactorId(data.id);
      setEnrollQr(data.totp.qr_code);
      setEnrollSecret(data.totp.secret);
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'MFA enrollment error' });
    }
  };

  const handleVerifyTotp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!factorId || !verifyCode.trim()) return;

    setVerifying(true);
    setStatusMessage(null);

    try {
      const supabase = createClient();
      const { data: challenge, error: challengeError } = await supabase.auth.mfa.challenge({
        factorId,
      });

      if (challengeError || !challenge) {
        throw new Error(challengeError?.message || 'Failed to create MFA challenge');
      }

      const { error: verifyError } = await supabase.auth.mfa.verify({
        factorId,
        challengeId: challenge.id,
        code: verifyCode.trim(),
      });

      if (verifyError) {
        throw new Error(verifyError.message || 'Invalid authenticator code');
      }

      setStatusMessage({ type: 'success', text: 'TOTP Multi-Factor Authentication enrolled and verified successfully!' });
      setEnrollQr(null);
      setEnrollSecret(null);
      setVerifyCode('');
      await fetchMfaStatus();
    } catch (err: any) {
      setStatusMessage({ type: 'error', text: err.message || 'Failed to verify TOTP code' });
    } finally {
      setVerifying(false);
    }
  };

  const copySecretToClipboard = () => {
    if (enrollSecret) {
      navigator.clipboard.writeText(enrollSecret);
      setCopiedSecret(true);
      setTimeout(() => setCopiedSecret(false), 2000);
    }
  };

  return (
    <div className="space-y-8">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2">
        <div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-ink">
            Security & Zero-Trust Architecture
          </h1>
          <p className="text-xs sm:text-sm text-muted mt-1">
            Manage multi-factor authentication (MFA), active security layers, and defense configurations.
          </p>
        </div>
        <button
          onClick={fetchMfaStatus}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-border bg-surface text-xs font-medium text-ink hover:bg-paper transition-colors self-start sm:self-auto cursor-pointer"
        >
          <RefreshCw size={13} /> Refresh Status
        </button>
      </div>

      {mfaStatusError && (
        <div role="alert" className="p-4 rounded-md border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/40 text-xs text-rose-800 dark:text-rose-300 flex flex-wrap items-center justify-between gap-3">
          <span>MFA status could not be verified: {mfaStatusError}</span>
          <button type="button" onClick={() => fetchMfaStatus()} disabled={loading} className="underline font-bold disabled:opacity-50">
            Retry
          </button>
        </div>
      )}

      {statusMessage && (
        <div
          role="alert"
          className={`p-4 rounded-md border flex items-start gap-3 text-xs ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-900/60 text-emerald-800 dark:text-emerald-300'
              : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900/60 text-rose-800 dark:text-rose-300'
          }`}
        >
          {statusMessage.type === 'success' ? (
            <CheckCircle2 size={16} className="shrink-0 mt-0.5 text-emerald-600" />
          ) : (
            <AlertTriangle size={16} className="shrink-0 mt-0.5 text-rose-600" />
          )}
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Security Status Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
        <div className="p-5 rounded-md bg-surface border border-border shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-muted">MFA Status</span>
            <div className={`p-2 rounded-md ${aal === 'aal2' ? 'bg-emerald-500/10 text-emerald-600' : 'bg-amber-500/10 text-amber-600'}`}>
              <Lock size={18} />
            </div>
          </div>
          <div>
            <div className="text-xl font-bold text-ink uppercase">
              {loading || mfaStatusError ? 'Unknown' : aal === 'aal2' ? 'AAL2 Verified' : 'AAL1 (Password)'}
            </div>
            <p className="text-[11px] text-muted mt-1">
              {mfaStatusError
                ? 'The session assurance level could not be read; no MFA state is being inferred.'
                : aal === 'aal2'
                ? 'Two-factor authentication is active on this session.'
                : 'Single-factor authentication. Enroll TOTP below to elevate to AAL2.'}
            </p>
          </div>
        </div>

        <div className="p-5 rounded-md bg-surface border border-border shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-muted">Enrolled Factors</span>
            <div className="p-2 rounded-md bg-brand/10 text-brand">
              <Key size={18} />
            </div>
          </div>
          <div>
            <div className="text-xl font-bold text-ink">
              {loading || mfaStatusError ? 'Unknown' : factors.length + ' Verified ' + (factors.length === 1 ? 'Factor' : 'Factors')}
            </div>
            <p className="text-[11px] text-muted mt-1">
              {mfaStatusError ? 'Factor inventory unavailable until the next successful check.' : 'Verified TOTP authenticators registered for this administrator identity.'}
            </p>
          </div>
        </div>

        <div className="p-5 rounded-md bg-surface border border-border shadow-xs space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-muted">Defense Layers</span>
            <div className="p-2 rounded-md bg-brand-500/10 text-brand">
              <ShieldCheck size={18} />
            </div>
          </div>
          <div>
            <div className="text-xl font-bold text-ink">
              5 documented control areas
            </div>
            <p className="text-[11px] text-muted mt-1">
              Implementation notes only; this page does not run five independent live security checks.
            </p>
          </div>
        </div>
      </div>

      <AdminIpAccessPanel />

      {/* TOTP Enrollment Section */}
      <div className="p-6 sm:p-8 rounded-md bg-surface border border-border shadow-sm space-y-6">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-ink flex items-center gap-2">
            <Key size={18} className="text-brand" />
            Administrator TOTP Multi-Factor Authentication
          </h2>
          <p className="text-xs text-muted">
            Use any standard authenticator app (Google Authenticator, Microsoft Authenticator, 1Password, Bitwarden) for AAL2 security.
          </p>
        </div>

        {!loading && !mfaStatusError && factors.length > 0 && !enrollQr && (
          <div className="p-4 rounded-md bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900 flex items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <CheckCircle2 size={18} className="text-emerald-600 shrink-0" />
              <div>
                <p className="text-xs font-semibold text-emerald-900 dark:text-emerald-300">
                  TOTP Factor Enrolled
                </p>
                <p className="text-[11px] text-emerald-700/80 dark:text-emerald-400/80">
                  Your administrator account has active multi-factor protection.
                </p>
              </div>
            </div>
            <button
              onClick={handleStartEnrollment}
              className="px-3 py-1.5 rounded-md border border-emerald-300 dark:border-emerald-800 text-[11px] font-semibold text-emerald-800 dark:text-emerald-300 hover:bg-emerald-100/50 transition-colors cursor-pointer"
            >
              Add Another Device
            </button>
          </div>
        )}

        {!loading && !mfaStatusError && !enrollQr && factors.length === 0 && (
          <div>
            <button
              onClick={handleStartEnrollment}
              className="px-4 py-2.5 rounded-md bg-brand-600 hover:bg-brand-500 active:bg-brand-700 text-white text-xs font-semibold transition-all shadow-sm flex items-center gap-2 cursor-pointer"
            >
              <QrCode size={16} /> Enroll Authenticator App (TOTP)
            </button>
          </div>
        )}

        {enrollQr && (
          <div className="p-6 rounded-md bg-paper border border-border space-y-6 max-w-lg">
            <div className="space-y-2">
              <h3 className="text-sm font-bold text-ink">
                Scan QR Code in Authenticator App
              </h3>
              <p className="text-xs text-muted">
                Scan the QR code below or enter the secret key manually into your authenticator app.
              </p>
            </div>

            <div className="flex justify-center p-4 bg-white rounded-md border border-border w-fit mx-auto shadow-xs">
              <img src={enrollQr} alt="MFA QR Code" className="w-48 h-48" />
            </div>

            {enrollSecret && (
              <div className="space-y-1.5">
                <label className="block text-[11px] font-semibold text-ink">
                  Manual Entry Key
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    readOnly
                    value={enrollSecret}
                    className="flex-1 font-mono text-xs px-3 py-2 rounded-md bg-surface border border-border text-ink"
                  />
                  <button
                    onClick={copySecretToClipboard}
                    className="p-2 rounded-md border border-border hover:bg-white dark:hover:bg-slate-900 text-muted transition-colors cursor-pointer"
                    title="Copy Secret"
                  >
                    {copiedSecret ? <Check size={16} className="text-emerald-500" /> : <Copy size={16} />}
                  </button>
                </div>
              </div>
            )}

            <form onSubmit={handleVerifyTotp} className="space-y-3 pt-2">
              <label htmlFor="verify-code" className="block text-xs font-semibold text-ink">
                Enter 6-Digit Code to Confirm
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="verify-code"
                  type="text"
                  maxLength={6}
                  placeholder="123456"
                  value={verifyCode}
                  onChange={(e) => setVerifyCode(e.target.value.replace(/\D/g, ''))}
                  className="font-mono text-center tracking-widest text-base px-4 py-2 rounded-md bg-surface border border-border text-ink focus:outline-none focus:ring-2 focus:ring-brand w-36"
                />
                <button
                  type="submit"
                  disabled={verifyCode.length !== 6 || verifying}
                  className="flex-1 py-2.5 px-4 rounded-md bg-brand-600 hover:bg-brand-500 active:bg-brand-700 text-white font-semibold text-xs transition-all disabled:opacity-50 flex items-center justify-center gap-2 cursor-pointer"
                >
                  {verifying ? <Loader2 size={14} className="animate-spin" /> : 'Verify & Enable MFA'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>

      {/* 5-Attempt Account Lockout & Customer Recovery Console */}
      <LockedAccountsConsole />

      {/* 5 Security Layers Technical Audit */}
      <div className="p-6 sm:p-8 rounded-md bg-surface border border-border shadow-sm space-y-6">
        <div className="space-y-1">
          <h2 className="text-lg font-bold text-ink flex items-center gap-2">
            <ShieldAlert size={18} className="text-brand" />
            Documented Security Controls
          </h2>
          <p className="text-xs text-muted">
            This is a summary of intended controls, not a live verification report. Runtime behavior must be confirmed through monitoring and controlled security tests.
          </p>
        </div>

        <div className="divide-y divide-border">
          <div className="py-3 flex items-start gap-3">
            <AlertTriangle size={16} className="text-amber-500 mt-0.5 shrink-0" />
            <div>
              <p className="text-xs font-semibold text-ink">
                Layer 1: Authentication + PKCE Session Hardening
              </p>
              <p className="text-[11px] text-muted mt-0.5">
                Next.js SSR middleware synchronizes cookies on all requests. Server verification uses getClaims() and getUser(). Private authenticated responses marked non-cacheable.
              </p>
            </div>
          </div>

          <div className="py-3 flex items-start gap-3">
            <AlertTriangle size={16} className="text-amber-500 mt-0.5 shrink-0" />
            <div>
              <p className="text-xs font-semibold text-ink">
                Layer 2: Zero-Trust Admin & TOTP MFA
              </p>
              <p className="text-[11px] text-muted mt-0.5">
                Admin authorization verified strictly against database admin_users allowlist. Deny-by-default on all endpoints with append-only audit logging.
              </p>
            </div>
          </div>

          <div className="py-3 flex items-start gap-3">
            <AlertTriangle size={16} className="text-amber-500 mt-0.5 shrink-0" />
            <div>
              <p className="text-xs font-semibold text-ink">
                Layer 3: API Abuse & Privacy-Preserving Rate Limiting
              </p>
              <p className="text-[11px] text-muted mt-0.5">
                Serverless-safe sliding window rate limiting on authentication, payments, and coupons. Zero raw IP storage; SHA-256 salted hashes. Max body size 64KB.
              </p>
            </div>
          </div>

          <div className="py-3 flex items-start gap-3">
            <AlertTriangle size={16} className="text-amber-500 mt-0.5 shrink-0" />
            <div>
              <p className="text-xs font-semibold text-ink">
                Layer 4: Database RLS & Privileged Function Hardening
              </p>
              <p className="text-[11px] text-muted mt-0.5">
                RLS enforced across all tables. Functions use SET search_path = public, pg_temp. Public/anon execution revoked for handle_new_user and confirm_payment_order.
              </p>
            </div>
          </div>

          <div className="py-3 flex items-start gap-3">
            <AlertTriangle size={16} className="text-amber-500 mt-0.5 shrink-0" />
            <div>
              <p className="text-xs font-semibold text-ink">
                Layer 5: Payment Isolation & Browser Security Headers
              </p>
              <p className="text-[11px] text-muted mt-0.5">
                Service-role keys and Bybit API secrets isolated strictly to server. Exact integer micro-unit payment verification with replay defense. HSTS, CSP, and X-Content-Type-Options active.
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
