import { Suspense } from 'react';
import { Metadata } from 'next';
import { SignupForm } from './SignupForm';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Sign Up',
  description: 'Create an optional DocuNexa account to manage your PDF tools and preferences.',
  alternates: { canonical: 'https://docunexa.pro.et/signup' },
  robots: {
    index: false,
    follow: false,
  },
};

export default function SignupPage() {
  return (
    <main className="min-h-[calc(100vh-140px)] flex flex-col justify-center items-center px-4 py-12 sm:px-6 lg:px-8">
      <Suspense fallback={<div className="p-8 text-center text-sm text-muted">Loading sign up...</div>}>
        <SignupForm />
      </Suspense>
    </main>
  );
}
