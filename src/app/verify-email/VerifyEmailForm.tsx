'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { DocuNexaLogo } from '@/components/common/DocuNexaLogo';
import { AlertCircle, ArrowRight, Check, Copy, Loader2, Mail, RefreshCw, ShieldCheck } from 'lucide-react';

export function VerifyEmailForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [email, setEmail] = useState(searchParams.get('email') || '');
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [resending, setResending] = useState(false);
  const [copiedCode, setCopiedCode] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(
    searchParams.get('sent') === '0'
      ? 'Your signup is pending, but the email could not be sent. Check the address and request a new code. Unverified signups are removed automatically after the code expires.'
      : null,
  );

  const handleVerify = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const normalizedEmail = email.trim().toLowerCase();
    const normalizedCode = code.trim().toUpperCase();
    if (!normalizedEmail || !normalizedCode) {
      setError('Enter your email address and the 8-character verification code.');
      return;
    }
    if (!/^(?=.*[A-Z])(?=.*[2-9])[A-HJ-NP-Z2-9]{8}$/.test(normalizedCode)) {
      setError('The verification code must contain 8 letters and numbers.');
      return;
    }

    setLoading(true);
    try {
      const response = await fetch('/api/auth/verify-email-code', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizedEmail, code: normalizedCode }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Email verification failed.');
      router.replace('/login?verified=true');
    } catch (verificationError: unknown) {
      setError(
        verificationError instanceof Error
          ? verificationError.message
          : 'Email verification failed. Please try again.',
      );
      setLoading(false);
    }
  };

  const handleCopyCode = async () => {
    if (code.length !== 8) {
      setError('Enter the complete 8-character code before copying it.');
      return;
    }
    setError(null);
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error('Clipboard access is not available in this browser. Select and copy the code manually.');
      }
      await navigator.clipboard.writeText(code);
      setCopiedCode(true);
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch (copyError: unknown) {
      setError(copyError instanceof Error ? copyError.message : 'Unable to copy the code. Please copy it manually.');
    }
  };

  const handleResend = async () => {
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || resending) {
      setError('Enter the email address used to create your account.');
      return;
    }
    setError(null);
    setNotice(null);
    setResending(true);
    try {
      const response = await fetch('/api/auth/resend-confirmation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: normalizedEmail }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Unable to send a new code. Please try again later.');
      setNotice(data.message || 'If this account needs verification, a new code will be sent. Wait at least one minute before requesting another code.');
    } catch (resendError: unknown) {
      setError(
        resendError instanceof Error
          ? resendError.message
          : 'Unable to send a new code. Please try again later.',
      );
    } finally {
      setResending(false);
    }
  };

  return (
    <div className="w-full max-w-md bg-surface border border-border rounded-md p-6 sm:p-8 shadow-subtle space-y-6 text-ink">
      <div className="flex flex-col items-center text-center space-y-3">
        <div className="w-14 h-14 rounded-full bg-brand/10 text-brand flex items-center justify-center">
          <ShieldCheck size={28} />
        </div>
        <DocuNexaLogo size="md" />
        <h1 className="text-2xl font-serif font-bold tracking-tight">Verify your email</h1>
        <p className="text-sm text-muted">
          Enter the 8-character code sent to your inbox. The code expires in 10 minutes. Your account is activated only after successful verification; an expired pending signup is deleted.
        </p>
      </div>

      {error && (
        <div role="alert" className="p-3 rounded-md bg-rose-500/10 border border-rose-500/30 flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle size={16} className="shrink-0 mt-0.5" /><span>{error}</span>
        </div>
      )}
      {notice && (
        <div role="status" className="p-3 rounded-md bg-paper border border-border text-xs text-muted">
          {notice}
        </div>
      )}

      <form onSubmit={handleVerify} className="space-y-4">
        <div>
          <label htmlFor="verify-email-address" className="block text-xs font-semibold text-ink mb-1.5">Email address</label>
          <div className="relative">
            <Mail size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted" />
            <input
              id="verify-email-address"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="w-full pl-9 pr-3 py-2.5 rounded-md border border-border bg-paper text-sm text-ink focus:outline-none focus:ring-1 focus:ring-brand"
              placeholder="you@example.com"
            />
          </div>
        </div>
        <div>
          <label htmlFor="verify-email-code" className="block text-xs font-semibold text-ink mb-1.5">8-character verification code</label>
          <input
            id="verify-email-code"
            type="text"
            required
            autoComplete="one-time-code"
            inputMode="text"
            maxLength={8}
            value={code}
            onChange={(event) => setCode(event.target.value.toUpperCase().replace(/[^A-HJ-NP-Z2-9]/g, '').slice(0, 8))}
            className="w-full px-3 py-3 rounded-md border border-border bg-paper text-center font-mono text-xl font-bold tracking-[0.35em] uppercase text-ink focus:outline-none focus:ring-1 focus:ring-brand"
            placeholder="AB23CD45"
            aria-describedby="verify-code-hint"
          />
          <p id="verify-code-hint" className="mt-1.5 text-[11px] text-muted">Use all 8 characters. Letters are uppercase; 0, 1, I and O are not used.</p>
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              onClick={handleCopyCode}
              disabled={code.length !== 8}
              className="inline-flex items-center gap-2 rounded-lg border border-border/80 bg-surface/70 px-3 py-2 text-xs font-semibold text-ink shadow-sm backdrop-blur-xl transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
              aria-label="Copy verification code"
            >
              {copiedCode ? <><Check size={14} className="text-emerald-500" /> Copied</> : <><Copy size={14} /> Copy code</>}
            </button>
          </div>
        </div>
        <button type="submit" disabled={loading} className="w-full py-3 px-4 rounded-md bg-brand hover:bg-brand/90 text-brand-fg font-semibold text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50">
          {loading ? <><Loader2 size={16} className="animate-spin" /> Verifying...</> : <>Verify email <ArrowRight size={16} /></>}
        </button>
      </form>

      <button type="button" onClick={handleResend} disabled={resending} className="w-full py-2.5 px-4 rounded-md border border-border text-ink hover:bg-paper font-semibold text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50">
        {resending ? <><Loader2 size={16} className="animate-spin" /> Sending...</> : <><RefreshCw size={15} /> Send a new code</>}
      </button>

      <div className="text-center text-sm">
        <Link href="/login" className="font-semibold text-brand hover:underline">Return to login</Link>
      </div>
    </div>
  );
}
