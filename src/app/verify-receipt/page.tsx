import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ShieldCheck, AlertTriangle, XCircle } from 'lucide-react';
import { VerifyReceiptClient } from './VerifyReceiptClient';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Verify Payment Receipt — DocuNexa',
  description: 'Public cryptographic verification for official DocuNexa payment confirmation receipts.',
  alternates: { canonical: 'https://docunexa.pro.et/verify-receipt' },
  robots: { index: false, follow: false },
};

export default async function VerifyReceiptPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; token?: string }>;
}) {
  const params = await searchParams;
  const receiptId = params.id?.trim() || '';
  const token = params.token?.trim() || '';

  return (
    <main className="min-h-screen bg-paper text-ink py-16 px-4 sm:px-6">
      <div className="max-w-xl mx-auto bg-surface border border-border rounded-xl p-6 sm:p-8 shadow-subtle space-y-6">
        <div className="flex items-center gap-3 border-b border-border pb-4">
          <div className="w-10 h-10 rounded-lg bg-brand/10 border border-brand/20 text-brand flex items-center justify-center">
            <ShieldCheck size={20} aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-serif font-bold text-ink">
              Payment Receipt Verification
            </h1>
            <p className="text-xs text-muted">
              Authoritative cryptographic verification against DocuNexa records
            </p>
          </div>
        </div>

        {!receiptId || !token ? (
          <div className="p-4 rounded-lg bg-amber-500/10 border border-amber-500/25 flex items-start gap-3 text-xs sm:text-sm text-amber-800 dark:text-amber-200">
            <AlertTriangle size={18} className="shrink-0 mt-0.5" aria-hidden="true" />
            <div className="space-y-1">
              <p className="font-semibold">Verification Reference Required</p>
              <p className="text-xs opacity-90">
                Scan the QR code on an official DocuNexa payment receipt PDF to verify its authenticity.
              </p>
            </div>
          </div>
        ) : (
          <VerifyReceiptClient receiptId={receiptId} token={token} />
        )}

        <div className="pt-2 flex items-center justify-between text-xs text-muted border-t border-border">
          <span className="inline-flex items-center gap-1.5">
            <XCircle size={13} aria-hidden="true" />
            Zero personal data is exposed publicly
          </span>
          <Link href="/" className="text-brand font-semibold hover:underline">
            Return to DocuNexa
          </Link>
        </div>
      </div>
    </main>
  );
}
