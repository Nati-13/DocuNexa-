'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, AlertTriangle, XCircle, RefreshCw, Loader2 } from 'lucide-react';

interface VerifyApiResult {
  outcome:
    | 'authentic_confirmed'
    | 'invalid_or_not_found'
    | 'signature_invalid_or_altered'
    | 'refunded_or_voided'
    | 'temporarily_unverifiable'
    | string;
  authentic: boolean;
  receiptNumber: string | null;
  status: string | null;
  issuedAt: string | null;
  message: string;
}

export function VerifyReceiptClient({
  receiptId,
  token,
}: {
  receiptId: string;
  token: string;
}) {
  const [result, setResult] = useState<VerifyApiResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const runVerification = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(
        `/api/receipts/verify?id=${encodeURIComponent(receiptId)}&token=${encodeURIComponent(token)}`,
        { cache: 'no-store' }
      );
      const data = (await res.json()) as VerifyApiResult;
      setResult(data);
    } catch {
      setError('Unable to reach the verification service. Please try again.');
    } finally {
      setLoading(false);
    }
  }, [receiptId, token]);

  useEffect(() => {
    void runVerification();
  }, [runVerification]);

  if (loading) {
    return (
      <div className="p-4 rounded-lg bg-paper border border-border flex items-center gap-3 text-xs sm:text-sm text-muted">
        <Loader2 size={18} className="animate-spin text-brand shrink-0" aria-hidden="true" />
        <span>Verifying receipt authenticity against authoritative records...</span>
      </div>
    );
  }

  if (error || !result || result.outcome === 'temporarily_unverifiable') {
    return (
      <div className="p-4 rounded-lg bg-amber-500/10 border border-amber-500/25 space-y-3 text-xs sm:text-sm text-amber-800 dark:text-amber-200">
        <div className="flex items-start gap-3">
          <AlertTriangle size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">Temporarily Unverifiable</p>
            <p className="text-xs opacity-90">
              {error || result?.message || 'Verification is temporarily unavailable.'}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => void runVerification()}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-amber-600 text-white text-xs font-medium hover:bg-amber-700 transition-colors"
        >
          <RefreshCw size={14} aria-hidden="true" />
          Retry Verification
        </button>
      </div>
    );
  }

  if (result.outcome === 'authentic_confirmed' && result.authentic) {
    return (
      <div className="p-4 rounded-lg bg-emerald-500/10 border border-emerald-500/25 space-y-3 text-xs sm:text-sm text-emerald-900 dark:text-emerald-100">
        <div className="flex items-start gap-3">
          <ShieldCheck size={20} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold text-sm sm:text-base">Authentic and Confirmed</p>
            <p className="text-xs opacity-90">
              The server verified this receipt against its authoritative payment record and cryptographic signature.
            </p>
          </div>
        </div>
        <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-2 border-t border-emerald-500/20 text-xs">
          <div>
            <dt className="text-muted">Receipt Reference</dt>
            <dd className="font-mono font-semibold text-ink">{result.receiptNumber || receiptId}</dd>
          </div>
          <div>
            <dt className="text-muted">Payment Status</dt>
            <dd className="font-semibold uppercase text-ink">{result.status || 'CONFIRMED'}</dd>
          </div>
          {result.issuedAt && (
            <div className="sm:col-span-2">
              <dt className="text-muted">Issued At</dt>
              <dd className="font-mono text-ink">{new Date(result.issuedAt).toUTCString()}</dd>
            </div>
          )}
        </dl>
      </div>
    );
  }

  if (result.outcome === 'refunded_or_voided') {
    return (
      <div className="p-4 rounded-lg bg-amber-500/10 border border-amber-500/25 space-y-2 text-xs sm:text-sm text-amber-900 dark:text-amber-100">
        <div className="flex items-start gap-3">
          <AlertTriangle size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold">
              Receipt Status: {(result.status || 'REFUNDED / VOIDED').toUpperCase()}
            </p>
            <p className="text-xs opacity-90">{result.message}</p>
            {result.receiptNumber && (
              <p className="text-xs font-mono">Reference: {result.receiptNumber}</p>
            )}
          </div>
        </div>
      </div>
    );
  }

  const isAltered = result.outcome === 'signature_invalid_or_altered';
  return (
    <div className="p-4 rounded-lg bg-red-500/10 border border-red-500/25 flex items-start gap-3 text-xs sm:text-sm text-red-900 dark:text-red-100">
      <XCircle size={18} className="text-red-600 dark:text-red-400 shrink-0 mt-0.5" aria-hidden="true" />
      <div className="space-y-1">
        <p className="font-semibold">
          {isAltered ? 'Signature Invalid or Altered' : 'Invalid or Not Found'}
        </p>
        <p className="text-xs opacity-90">
          {result.message || 'Receipt authenticity could not be established.'}
        </p>
      </div>
    </div>
  );
}
