'use client';

import React, { useState, useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Lock,
  Trash2,
  X,
  Loader2,
  ShieldAlert,
  Info,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useAccessibleDialog } from '@/lib/a11y/useAccessibleDialog';

interface DeleteAccountModalProps {
  isOpen: boolean;
  onClose: () => void;
  userEmail: string;
}

export function DeleteAccountModal({
  isOpen,
  onClose,
  userEmail,
}: DeleteAccountModalProps) {
  const router = useRouter();
  const { logout } = useAuth();

  const [password, setPassword] = useState('');
  const [confirmationText, setConfirmationText] = useState('');
  const [hasMfaEnrolled, setHasMfaEnrolled] = useState(false);
  const [totpCode, setTotpCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const passwordInputRef = useRef<HTMLInputElement>(null);
  const modalRef = useAccessibleDialog<HTMLDivElement>({
    isOpen,
    onClose,
    disableEscapeClose: loading,
    initialFocusRef: passwordInputRef,
  });

  // Check if account has enrolled MFA factors
  useEffect(() => {
    if (!isOpen) {
      setPassword('');
      setConfirmationText('');
      setTotpCode('');
      setHasMfaEnrolled(false);
      setError(null);
      setLoading(false);
      return;
    }

    const checkMfa = async () => {
      try {
        const { createClient } = await import('@/lib/supabase/client');
        const supabase = createClient();
        const { data } = await supabase.auth.mfa.listFactors();
        if (data && data.totp && data.totp.length > 0) {
          setHasMfaEnrolled(true);
        }
      } catch {
        // Server will enforce mfaRequired if factors are enrolled
      }
    };
    checkMfa();
  }, [isOpen]);

  // Focus trap & Escape key handler
  useEffect(() => {
    if (!isOpen) return;

    const timer = setTimeout(() => {
      passwordInputRef.current?.focus();
    }, 100);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onClose();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, loading, onClose]);

  if (!isOpen) {
    return null;
  }

  const isMfaValid = !hasMfaEnrolled || totpCode.trim().length === 6;
  const isFormValid = confirmationText.trim() === 'DELETE' && password.length > 0 && isMfaValid;

  const handleDeleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isFormValid || loading) {
      return;
    }

    setLoading(true);
    setError(null);

    try {
      const res = await fetch('/api/account/delete', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: password,
          confirmationText: confirmationText.trim(),
          totpCode: totpCode.trim() || undefined,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        if (data.mfaRequired) {
          setHasMfaEnrolled(true);
        }
        throw new Error(data.error || 'Failed to delete account. Please verify your credentials.');
      }

      // Deletion successful: log out client auth context and redirect to login page with notice
      try {
        await logout();
      } catch {
        // Ignore logout error if session already revoked server-side
      }

      router.push('/login?deleted=true');
    } catch (err: any) {
      setError(err.message || 'An error occurred during account deletion. Please try again.');
      setLoading(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="delete-account-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm animate-in fade-in duration-200"
    >
      <div
        ref={modalRef}
        className="w-full max-w-lg bg-surface border border-rose-500/30 rounded-xl shadow-2xl p-6 sm:p-8 space-y-6 max-h-[90vh] overflow-y-auto text-ink animate-in zoom-in-95 duration-200"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-4 border-b border-border pb-4">
          <div className="flex items-center gap-2.5 text-rose-600 dark:text-rose-400">
            <ShieldAlert size={22} className="shrink-0" />
            <h2
              id="delete-account-title"
              className="text-lg sm:text-xl font-bold tracking-tight text-ink"
            >
              Delete Account &amp; Personal Data
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={loading}
            aria-label="Close deletion modal"
            className="p-1.5 rounded-md hover:bg-paper text-muted hover:text-ink transition-colors focus:outline-none focus:ring-2 focus:ring-brand disabled:opacity-50"
          >
            <X size={18} />
          </button>
        </div>

        {/* Irreversible Consequences Warning */}
        <div className="p-4 rounded-lg bg-rose-500/10 border border-rose-500/25 space-y-2 text-xs sm:text-sm text-rose-700 dark:text-rose-300">
          <div className="flex items-center gap-2 font-bold text-rose-800 dark:text-rose-200">
            <AlertTriangle size={16} className="shrink-0" />
            <span>Warning: This action is permanent and irreversible</span>
          </div>
          <ul className="list-disc pl-5 space-y-1 text-xs text-rose-900/90 dark:text-rose-200/90">
            <li>Your account credentials, email (<span className="font-mono font-semibold">{userEmail}</span>), and profile will be permanently deleted.</li>
            <li>Any active Ad-Free subscriptions or grandfathered benefits will be terminated immediately without renewal.</li>
            <li>Your support tickets will be anonymized and unlinked from your email address.</li>
          </ul>
        </div>

        {/* Statutory Retention Transparency & Blockchain Immutability Notice */}
        <div className="p-3.5 rounded-lg bg-paper border border-border space-y-2 text-xs text-muted">
          <div className="flex items-start gap-2.5">
            <Info size={16} className="shrink-0 text-brand mt-0.5" />
            <p className="leading-relaxed">
              <strong>Financial and AI-usage record retention (Schedule: UNCONFIRMED):</strong> Some previous payment details may be retained for accounting, fraud-prevention, or cost-reconciliation purposes; the required retention period remains unconfirmed. AI usage history (tokens and costs) is retained under a newly generated random actor identifier after account deletion. Pending reservations are cancelled and their reserved quota and spend are released. This pseudonymizes usage history but does not itself establish a legally approved retention period. After successful deletion, the audit record clears the raw user ID, recovery manifest, and IP hash; a one-way hash of the request email remains in the deletion audit log while its retention period is reviewed. Email-keyed login lockout and password-reset rows are removed, support-ticket free text and all conversation message text (including agent replies) are redacted; session/chat identifiers are replaced with channel-valid pseudonyms, and authenticated analytics events lose their user link while daily rotating visitor hashes remain. Administrator audit-log metadata and Telegram-only identities without a verified Auth link still require separate privacy and retention review. Account deletion must remain unavailable in Production until the retention schedule and remaining Production data-handling gaps are reviewed.
            </p>
          </div>
          <p className="text-[11px] text-muted/80 pl-6 leading-relaxed">
            <strong>Public Blockchain Immutability Notice:</strong> On-chain cryptocurrency payment transaction hashes (TXIDs) exist permanently on public distributed networks (Polygon/TRON/Aptos) and cannot be deleted or modified from the public blockchain.
          </p>
        </div>

        {/* Error Alert */}
        {error && (
          <div
            id="delete-account-error"
            role="alert"
            aria-live="assertive"
            className="p-3.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs flex items-start gap-2"
          >
            <AlertTriangle size={16} className="shrink-0 mt-0.5 text-rose-600 dark:text-rose-400" aria-hidden="true" />
            <div className="flex-1 font-medium">{error}</div>
          </div>
        )}

        {/* Confirmation Form */}
        <form onSubmit={handleDeleteSubmit} aria-busy={loading} className="space-y-4">
          <div className="space-y-1.5">
            <label
              htmlFor="reauth-password"
              className="block text-xs font-semibold text-ink"
            >
              Current Password (Re-authentication required)
            </label>
            <div className="relative">
              <input
                ref={passwordInputRef}
                id="reauth-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={loading}
                required
                aria-invalid={Boolean(error)}
                aria-describedby={error ? 'delete-account-error' : undefined}
                placeholder="Enter your current password"
                className="w-full py-2.5 pl-9 pr-3 text-xs sm:text-sm bg-paper border border-border rounded-lg text-ink focus:outline-none focus:ring-2 focus:ring-rose-500 disabled:opacity-50"
              />
              <Lock size={15} className="absolute left-3 top-3 text-muted" aria-hidden="true" />
            </div>
          </div>

          {/* MFA / TOTP Code Input (Conditional or required if factors enrolled) */}
          {hasMfaEnrolled && (
            <div className="space-y-1.5 p-3 rounded-lg bg-amber-500/10 border border-amber-500/25">
              <label
                htmlFor="reauth-totp"
                className="block text-xs font-semibold text-amber-800 dark:text-amber-200"
              >
                Two-Factor Authentication (TOTP Code Required)
              </label>
              <input
                id="reauth-totp"
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={6}
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value.replace(/\D/g, ''))}
                disabled={loading}
                required
                aria-invalid={Boolean(error && hasMfaEnrolled)}
                aria-describedby={error ? 'delete-account-totp-hint delete-account-error' : 'delete-account-totp-hint'}
                placeholder="Enter 6-digit authenticator code"
                className="w-full py-2.5 px-3 text-xs sm:text-sm bg-paper border border-border rounded-lg text-ink font-mono tracking-widest text-center focus:outline-none focus:ring-2 focus:ring-amber-500 disabled:opacity-50"
              />
              <p id="delete-account-totp-hint" className="text-[11px] text-amber-700 dark:text-amber-300">
                Your account is protected with MFA. Enter the code from your authenticator app to authorize deletion.
              </p>
            </div>
          )}

          <div className="space-y-1.5">
            <label
              htmlFor="delete-confirm-text"
              className="block text-xs font-semibold text-ink"
            >
              To confirm, type <span className="font-mono text-rose-600 dark:text-rose-400 font-bold">DELETE</span> below:
            </label>
            <input
              id="delete-confirm-text"
              type="text"
              value={confirmationText}
              onChange={(e) => setConfirmationText(e.target.value)}
              disabled={loading}
              required
              aria-invalid={Boolean(confirmationText.length > 0 && confirmationText.trim() !== 'DELETE') || Boolean(error)}
              aria-describedby={error ? 'delete-account-error' : undefined}
              placeholder="DELETE"
              className="w-full py-2.5 px-3 text-xs sm:text-sm bg-paper border border-border rounded-lg text-ink font-mono focus:outline-none focus:ring-2 focus:ring-rose-500 disabled:opacity-50"
            />
          </div>

          {/* Form Actions */}
          <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-3 pt-4 border-t border-border">
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              className="w-full sm:w-auto px-4 py-2.5 rounded-lg border border-border hover:bg-paper text-xs sm:text-sm font-semibold text-ink transition-colors focus:outline-none focus:ring-2 focus:ring-brand disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={!isFormValid || loading}
              aria-busy={loading}
              className="w-full sm:w-auto px-5 py-2.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-xs sm:text-sm font-semibold transition-colors flex items-center justify-center gap-2 disabled:opacity-40 disabled:cursor-not-allowed focus:outline-none focus:ring-2 focus:ring-rose-500 focus:ring-offset-2 shadow-sm"
            >
              {loading ? (
                <>
                  <Loader2 size={15} className="animate-spin" />
                  <span>Deleting Account...</span>
                </>
              ) : (
                <>
                  <Trash2 size={15} />
                  <span>Permanently Delete My Account</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
