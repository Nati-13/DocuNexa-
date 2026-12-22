'use client';

import React, { useState, useEffect } from 'react';
import { useAuth } from '@/context/AuthContext';
import {
  LifeBuoy,
  X,
  CheckCircle2,
  AlertCircle,
  Loader2,
  ShieldCheck,
  Send,
} from 'lucide-react';
import { useAccessibleDialog } from '@/lib/a11y/useAccessibleDialog';

interface SupportHandoffDialogProps {
  isOpen: boolean;
  onClose: () => void;
  recentConversationTranscript: string;
  onTicketCreated: (ticketRef: string) => void;
}

export const SupportHandoffDialog: React.FC<SupportHandoffDialogProps> = ({
  isOpen,
  onClose,
  recentConversationTranscript,
  onTicketCreated,
}) => {
  const { user } = useAuth();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [subject, setSubject] = useState('Website Chat Assistance Request');
  const [details, setDetails] = useState('');
  const [confirmedShare, setConfirmedShare] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [createdRef, setCreatedRef] = useState<string | null>(null);
  const dialogRef = useAccessibleDialog<HTMLDivElement>({
    isOpen,
    onClose,
    disableEscapeClose: isSubmitting,
  });

  // Auto-fill authenticated email
  useEffect(() => {
    if (user?.email && !email) {
      setEmail(user.email);
    }
  }, [user, email]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmedShare) {
      setErrorMessage('Please confirm that you agree to share this inquiry with support staff.');
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    const fullMessage = [
      details.trim() ? `User Description:\n${details.trim()}` : '',
      recentConversationTranscript
        ? `\n--- Website Support Chat Context ---\n${recentConversationTranscript}`
        : '',
    ]
      .filter(Boolean)
      .join('\n\n');

    try {
      const res = await fetch('/api/support', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim() || 'Website Visitor',
          email: email.trim(),
          category: 'PDF Tools',
          subject: subject.trim(),
          message: fullMessage,
          channel: 'widget',
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to submit support ticket.');
      }

      const assignedRef = data.ticketRef || (data.ticketId ? `DNX-${data.ticketId.slice(0, 8).toUpperCase()}` : 'DNX-RECORDED');
      setCreatedRef(assignedRef);
      onTicketCreated(assignedRef);
    } catch (err: any) {
      setErrorMessage(err.message || 'Something went wrong. Please try again or visit /support.');
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="handoff-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-xs animate-in fade-in duration-150"
    >
      <div
        ref={dialogRef}
        className="w-full max-w-md rounded-xl bg-surface border border-border shadow-2xl p-5 space-y-4 text-ink"
      >
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-border">
          <div className="flex items-center gap-2">
            <div className="p-1.5 rounded-lg bg-brand-50 dark:bg-brand-950/60 text-brand">
              <LifeBuoy size={18} />
            </div>
            <div>
              <h2 id="handoff-dialog-title" className="font-bold text-sm text-ink">
                Connect with Human Support
              </h2>
              <p className="text-[10px] text-muted">DocuNexa Support Staff Escalation</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded-md text-muted hover:text-ink hover:bg-paper transition-colors"
            aria-label="Close handoff dialog"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        {createdRef ? (
          <div className="py-4 space-y-4 text-center">
            <div className="w-12 h-12 rounded-full bg-emerald-100 dark:bg-emerald-950/60 text-emerald-600 flex items-center justify-center mx-auto">
              <CheckCircle2 size={24} />
            </div>
            <div className="space-y-1">
              <h3 className="font-bold text-sm">Support Ticket Created!</h3>
              <p className="text-xs text-muted">
                Your inquiry has been handed off to our support team.
              </p>
              <div className="p-2.5 mt-2 rounded-md bg-paper border border-border font-mono text-xs font-bold text-brand">
                Reference: #{createdRef}
              </div>
            </div>
            <p className="text-[11px] text-muted">
              We monitor tickets continuously and aim for first human response within 24 hours.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="w-full py-2 px-4 rounded-md bg-brand text-brand-fg font-semibold text-xs hover:bg-brand/90 transition-colors cursor-pointer"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3 text-xs">
            {errorMessage && (
              <div
                role="alert"
                className="p-2.5 rounded-md bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300 text-[11px] flex items-center gap-2"
              >
                <AlertCircle size={14} className="shrink-0" />
                <span>{errorMessage}</span>
              </div>
            )}

            <div className="space-y-1">
              <label htmlFor="handoff-name" className="block text-[11px] font-semibold text-ink">
                Your Name
              </label>
              <input
                id="handoff-name"
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Abebe Bikila"
                className="w-full p-2 rounded-md bg-paper border border-border text-ink focus:border-brand focus:outline-hidden text-xs"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="handoff-email" className="block text-[11px] font-semibold text-ink">
                Your Email <span className="text-muted font-normal">(for agent reply)</span>
              </label>
              <input
                id="handoff-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="e.g. abebe@example.com"
                className="w-full p-2 rounded-md bg-paper border border-border text-ink focus:border-brand focus:outline-hidden text-xs"
              />
            </div>

            <div className="space-y-1">
              <label htmlFor="handoff-details" className="block text-[11px] font-semibold text-ink">
                Additional Details <span className="text-muted font-normal">(optional)</span>
              </label>
              <textarea
                id="handoff-details"
                rows={2}
                value={details}
                onChange={(e) => setDetails(e.target.value)}
                placeholder="Provide any additional details or error messages..."
                className="w-full p-2 rounded-md bg-paper border border-border text-ink focus:border-brand focus:outline-hidden text-xs resize-none"
              />
            </div>

            {/* Privacy Confirmation */}
            <div className="p-2.5 rounded-md bg-paper border border-border space-y-1.5">
              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={confirmedShare}
                  onChange={(e) => setConfirmedShare(e.target.checked)}
                  className="mt-0.5 rounded border-border text-brand focus:ring-brand"
                />
                <span className="text-[10px] text-muted leading-tight">
                  I agree to share my inquiry and the recent chat transcript with DocuNexa&apos;s human support staff. No private files or document contents will be transmitted.
                </span>
              </label>
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isSubmitting}
                className="py-1.5 px-3 rounded-md bg-paper hover:bg-slate-100 dark:hover:bg-slate-800 text-ink font-semibold text-[11px] border border-border transition-colors cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={isSubmitting || !confirmedShare}
                className="py-1.5 px-3 rounded-md bg-brand hover:bg-brand/90 disabled:opacity-50 text-brand-fg font-semibold text-[11px] flex items-center gap-1.5 transition-colors cursor-pointer disabled:cursor-not-allowed shadow-xs"
              >
                {isSubmitting ? (
                  <>
                    <Loader2 size={12} className="animate-spin" />
                    <span>Submitting...</span>
                  </>
                ) : (
                  <>
                    <Send size={12} />
                    <span>Create Ticket</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
