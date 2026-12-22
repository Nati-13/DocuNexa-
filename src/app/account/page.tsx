import { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { getCurrentProfile, createServerSupabaseClient, hasUserAcceptedCurrentTerms } from '@/lib/supabase/server';
import { AccountView } from './AccountView';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'Your Account',
  description: 'Manage your DocuNexa account, plan entitlement, and preferences.',
  alternates: { canonical: 'https://docunexa.pro.et/account' },
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const params = await searchParams;
  const profile = await getCurrentProfile();

  const searchEntries = Object.entries(params || {}).filter(([_, v]) => typeof v === 'string');
  const searchStr = new URLSearchParams(searchEntries as [string, string][]).toString();
  const returnUrl = `/account${searchStr ? `?${searchStr}` : ''}`;

  if (!profile) {
    redirect(`/login?redirect=${encodeURIComponent(returnUrl)}`);
  }

  // Authoritative consent check: redirect users without current acceptance in public.legal_acceptances
  const hasConsent = await hasUserAcceptedCurrentTerms(profile.id);
  if (!hasConsent) {
    redirect(`/accept-terms?redirect=${encodeURIComponent(returnUrl)}`);
  }

  const supabase = await createServerSupabaseClient();
  const { data: orders } = await supabase
    .from('payment_orders')
    .select('*')
    .eq('user_id', profile.id)
    .order('created_at', { ascending: false });

  return (
    <main className="min-h-[calc(100vh-140px)] py-10 px-4 sm:px-6 lg:px-8 max-w-4xl mx-auto">
      <AccountView user={profile} payments={orders || []} />
    </main>
  );
}
