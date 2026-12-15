import { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { createServerSupabaseClient, hasUserAcceptedCurrentTerms } from '@/lib/supabase/server';
import { AcceptTermsForm } from './AcceptTermsForm';
import { sanitizeReturnTo } from '@/lib/security/redirect';
import { ShieldCheck } from 'lucide-react';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'Accept Updated Terms & Privacy Policy | DocuNexa',
  description: 'Review and accept DocuNexa updated international terms of service and privacy policy to continue.',
  alternates: { canonical: 'https://docunexa.pro.et/accept-terms' },
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AcceptTermsPage({
  searchParams,
}: {
  searchParams: Promise<{ redirect?: string }>;
}) {
  const { redirect: redirectUrl } = (await searchParams) || {};
  const safeRedirectUrl = sanitizeReturnTo(redirectUrl, '/account');
  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
    error: userError,
  } = await supabase.auth.getUser();

  // If unauthenticated, redirect to login
  if (userError || !user) {
    redirect(`/login?redirect=${encodeURIComponent(safeRedirectUrl)}`);
  }

  // Reject administratively blocked accounts (server-managed app_metadata)
  const appMeta = user.app_metadata || {};
  if (appMeta.consent_persistence_failed === true || appMeta.registration_failed === true) {
    redirect('/login');
  }

  // If user has already accepted the current terms in public.legal_acceptances, proceed to target
  const hasConsent = await hasUserAcceptedCurrentTerms(user.id);
  if (hasConsent) {
    redirect(safeRedirectUrl);
  }

  return (
    <main className="min-h-[calc(100vh-140px)] flex flex-col justify-center items-center px-4 py-12 sm:px-6 lg:px-8">
      <div className="max-w-md w-full space-y-8 bg-surface p-8 rounded-md border border-border shadow-subtle text-ink">
        <div className="text-center space-y-3">
          <div className="w-12 h-12 mx-auto rounded-md bg-brand/10 border border-brand/20 flex items-center justify-center text-brand">
            <ShieldCheck size={26} />
          </div>
          <h1 className="text-xl font-serif font-bold tracking-tight text-ink">
            Updated Legal Agreements
          </h1>
          <p className="text-xs text-muted max-w-sm mx-auto leading-relaxed">
            Please review and accept our updated Terms of Service and Privacy Policy (Version 2026.11) to continue
            accessing your DocuNexa account and features.
          </p>
        </div>

        <AcceptTermsForm userEmail={user.email || ''} />
      </div>
    </main>
  );
}

