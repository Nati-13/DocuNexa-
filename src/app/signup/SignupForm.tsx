'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { DocuNexaLogo } from '@/components/common/DocuNexaLogo';
import { useAuth } from '@/context/AuthContext';
import { sanitizeReturnTo } from '@/lib/security/redirect';
import {
  AlertCircle,
  Lock,
  Mail,
  ArrowRight,
  Loader2,
  CheckCircle2,
  RefreshCw,
} from 'lucide-react';

export function SignupForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { refreshUser } = useAuth();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmationPending, setConfirmationPending] = useState(false);
  const [confirmationEmail, setConfirmationEmail] = useState('');
  const [confirmationEmailSent, setConfirmationEmailSent] = useState(false);
  const [confirmationResending, setConfirmationResending] = useState(false);
  const [confirmationNotice, setConfirmationNotice] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email || !password || !confirmPassword) {
      setError('Please fill in all fields.');
      return;
    }

    if (!termsAccepted) {
      setError('You must read and agree to the Terms of Service and Privacy Policy to create an account.');
      return;
    }

    if (password.length < 8) {
      setError('Password must be at least 8 characters long.');
      return;
    }

    if (!/[a-zA-Z]/.test(password) || !/[0-9]/.test(password)) {
      setError('Password must contain at least one letter and one number.');
      return;
    }

    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setLoading(true);

    try {
      const res = await fetch('/api/auth/signup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          confirmPassword,
          termsAccepted: true,
          termsVersion: '2026.11',
          privacyAccepted: true,
          privacyVersion: '2026.11',
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Failed to create account.');
      }

      // An unconfirmed signup must not create/refresh an authenticated browser session.
      if (data.needsEmailConfirmation === true) {
        setConfirmationEmail(data.user?.email || email.trim().toLowerCase());
        setConfirmationEmailSent(data.confirmationEmailSent === true);
        setConfirmationPending(true);
        setLoading(false);
        return;
      }

      // Compatibility path for any trusted legacy response that already has a session.
      await refreshUser();
      const rawTarget = searchParams.get('returnTo') || searchParams.get('redirect') || data.redirect;
      const redirectTarget = sanitizeReturnTo(rawTarget, '/account');
      router.push(redirectTarget);
    } catch (err: any) {
      setError(err.message || 'An error occurred during signup.');
      setLoading(false);
    }
  };

  const handleResendConfirmation = async () => {
    if (!confirmationEmail || confirmationResending) return;
    setConfirmationResending(true);
    setConfirmationNotice(null);

    try {
      const response = await fetch('/api/auth/resend-confirmation', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: confirmationEmail }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(data.error || 'Unable to resend the confirmation email. Please try again later.');
      }
      setConfirmationEmailSent(true);
      setConfirmationNotice(
        data.message || 'If an unconfirmed account exists for this email, a confirmation link has been requested.',
      );
    } catch (resendError: unknown) {
      setConfirmationNotice(
        resendError instanceof Error
          ? resendError.message
          : 'Unable to resend the confirmation email. Please try again later.',
      );
    } finally {
      setConfirmationResending(false);
    }
  };

  if (confirmationPending) {
    return (
      <div className="w-full max-w-md bg-surface border border-border rounded-md p-6 sm:p-8 shadow-subtle space-y-6 text-ink">
        <div className="flex flex-col items-center text-center space-y-3">
          <div className="w-14 h-14 rounded-full bg-brand/10 text-brand flex items-center justify-center">
            <Mail size={28} />
          </div>
          <DocuNexaLogo size="md" />
          <h1 className="text-2xl font-serif font-bold tracking-tight text-ink">
            Check your email
          </h1>
          <p className="text-sm text-muted">
            Your account has been created for <strong className="text-ink">{confirmationEmail}</strong>,
            but it cannot be used until you confirm that you own this email address.
          </p>
        </div>

        {confirmationEmailSent ? (
          <div role="status" className="p-3.5 rounded-md bg-emerald-500/10 border border-emerald-500/30 flex items-start gap-2.5 text-xs text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 size={16} className="shrink-0 mt-0.5" />
            <span>A confirmation email request was accepted. Open the message and click its confirmation link to finish creating your account.</span>
          </div>
        ) : (
          <div role="alert" className="p-3.5 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-300">
            The account is still unconfirmed, but the email provider did not accept the first send request. You can retry below.
          </div>
        )}

        {confirmationNotice && (
          <div role="status" className="p-3.5 rounded-md bg-paper border border-border text-xs text-muted">
            {confirmationNotice}
          </div>
        )}

        <button
          type="button"
          onClick={handleResendConfirmation}
          disabled={confirmationResending}
          className="w-full py-3 px-4 rounded-md border border-border text-ink hover:bg-paper font-semibold text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          {confirmationResending ? (
            <>
              <Loader2 size={16} className="animate-spin" /> Sending...
            </>
          ) : (
            <>
              <RefreshCw size={16} /> Resend confirmation email
            </>
          )}
        </button>

        <div className="text-center text-sm">
          <Link href="/login" className="font-semibold text-brand hover:underline">
            Go to login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="w-full max-w-md bg-surface border border-border rounded-md p-6 sm:p-8 shadow-subtle space-y-6 text-ink">
      <div className="flex flex-col items-center text-center space-y-2">
        <DocuNexaLogo size="md" />
        <h1 className="text-2xl font-serif font-bold tracking-tight text-ink mt-4">
          Create Your Account
        </h1>
        <p className="text-xs sm:text-sm text-muted">
          Sign up to choose between our free ad-supported plan or flexible ad-free subscription plans.
        </p>
      </div>

      {error && (
        <div
          id="signup-error"
          role="alert"
          className="p-3.5 rounded-md bg-rose-500/10 border border-rose-500/30 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300"
        >
          <AlertCircle size={16} className="shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="signup-email"
            className="block text-xs font-semibold text-ink mb-1.5"
          >
            Email Address
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-muted">
              <Mail size={16} />
            </div>
            <input
              id="signup-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'signup-error' : undefined}
              placeholder="you@example.com"
              className="w-full pl-9 pr-3.5 py-2.5 rounded-md border border-border bg-paper text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-brand focus:border-brand transition-colors"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="signup-password"
            className="block text-xs font-semibold text-ink mb-1.5"
          >
            Password
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-muted">
              <Lock size={16} />
            </div>
            <input
              id="signup-password"
              type="password"
              required
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              aria-invalid={Boolean(error)}
              aria-describedby={error ? 'signup-password-hint signup-error' : 'signup-password-hint'}
              placeholder="••••••••"
              className="w-full pl-9 pr-3.5 py-2.5 rounded-md border border-border bg-paper text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-brand focus:border-brand transition-colors"
            />
          </div>
          <p id="signup-password-hint" className="text-[11px] text-muted mt-1">
            Minimum 8 characters with at least one letter and one number.
          </p>
        </div>

        <div>
          <label
            htmlFor="signup-confirm-password"
            className="block text-xs font-semibold text-ink mb-1.5"
          >
            Confirm Password
          </label>
          <div className="relative">
            <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none text-muted">
              <Lock size={16} />
            </div>
            <input
              id="signup-confirm-password"
              type="password"
              required
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="••••••••"
              className="w-full pl-9 pr-3.5 py-2.5 rounded-md border border-border bg-paper text-sm text-ink placeholder:text-muted focus:outline-none focus:ring-1 focus:ring-brand focus:border-brand transition-colors"
            />
          </div>
        </div>

        {/* Visible, non-preselected legal acceptance checkbox */}
        <div className="flex items-start gap-2.5 pt-1">
          <input
            id="accept-terms"
            type="checkbox"
            checked={termsAccepted}
            onChange={(e) => setTermsAccepted(e.target.checked)}
            className="mt-0.5 w-4 h-4 rounded border-border text-brand focus:ring-brand cursor-pointer"
          />
          <label htmlFor="accept-terms" className="text-xs text-muted leading-relaxed cursor-pointer select-none">
            I have read and agree to the{' '}
            <Link href="/terms-of-service" target="_blank" className="font-semibold text-brand hover:underline">
              Terms of Service
            </Link>{' '}
            and{' '}
            <Link href="/privacy-policy" target="_blank" className="font-semibold text-brand hover:underline">
              Privacy Policy
            </Link>{' '}
            (v2026.11).
          </label>
        </div>

        <button
          type="submit"
          disabled={loading}
          aria-busy={loading}
          className="w-full mt-2 py-3 px-4 rounded-md bg-brand hover:bg-brand/90 text-brand-fg font-semibold text-sm transition-colors flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
        >
          {loading ? (
            <>
              <Loader2 size={16} className="animate-spin" /> Creating Account...
            </>
          ) : (
            <>
              Create Account <ArrowRight size={16} />
            </>
          )}
        </button>
      </form>

      <div className="pt-2 border-t border-border text-center space-y-2">
        <p className="text-xs text-muted">
          Already have an account?{' '}
          <Link
            href="/login"
            className="font-semibold text-brand hover:underline"
          >
            Log in
          </Link>
        </p>
        <p className="text-[11px] text-muted">
          Want to use tools without an account?{' '}
          <Link href="/tools" className="hover:underline text-ink">
            Open PDF Tools directly
          </Link>
        </p>
      </div>
    </div>
  );
}
