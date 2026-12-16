import { Suspense } from 'react';
import { Metadata } from 'next';
import { VerifyEmailForm } from './VerifyEmailForm';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Verify Email',
  description: 'Verify your DocuNexa account email address using a one-time code.',
  alternates: { canonical: 'https://docunexa.pro.et/verify-email' },
  robots: { index: false, follow: false },
};

export default function VerifyEmailPage() {
  return (
    <main className="min-h-[calc(100vh-140px)] flex flex-col justify-center items-center px-4 py-12 sm:px-6 lg:px-8">
      <Suspense fallback={<div className="p-8 text-center text-sm text-muted">Loading email verification...</div>}>
        <VerifyEmailForm />
      </Suspense>
    </main>
  );
}
