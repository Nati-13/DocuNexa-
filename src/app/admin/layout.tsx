import { Metadata } from 'next';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getCurrentProfile, hasUserAcceptedCurrentTerms, createServerSupabaseClient } from '@/lib/supabase/server';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
import { getAdminMembership, isAuthSessionMissingError } from '@/lib/admin/auth';
import { AdminNav } from '@/components/admin/AdminNav';
import { assertCurrentAdminIpAllowed } from '@/lib/security/adminIpAccess';
import { ShieldCheck, ShieldAlert, ArrowLeft } from 'lucide-react';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: 'Admin Control Center | DocuNexa',
  description: 'Private administrative management for DocuNexa.',
  alternates: { canonical: 'https://docunexa.pro.et/admin' },
  robots: {
    index: false,
    follow: false,
  },
};

function AdminAccessUnavailable({ message }: { message: string }) {
  return (
    <div className="min-h-screen bg-paper flex flex-col justify-center items-center px-4 py-16 text-center">
      <div role="alert" className="max-w-md w-full p-8 rounded-md bg-surface border border-amber-300 dark:border-amber-900 shadow-subtle space-y-4">
        <div className="w-12 h-12 mx-auto rounded-md bg-amber-50 dark:bg-amber-950/60 border border-amber-200 dark:border-amber-900 flex items-center justify-center text-amber-700 dark:text-amber-300">
          <ShieldAlert size={24} />
        </div>
        <h1 className="text-xl font-bold text-ink">Administrator verification temporarily unavailable</h1>
        <p className="text-xs text-muted">{message} No administrator access has been granted. Retry after the authorization service recovers.</p>
        <Link href="/admin" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-brand-600 text-white text-xs font-semibold hover:bg-brand-500 transition-all shadow-sm">
          Retry verification
        </Link>
      </div>
    </div>
  );
}

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const headersList = await headers();
  const reqUrl = headersList.get('x-pathname') || headersList.get('next-url') || '';
  if (reqUrl.includes('/admin/setup')) {
    return <>{children}</>;
  }

  // Verify the session separately so a real guest can be redirected to
  // login while a backend outage is shown as unavailable, not unauthenticated.
  let sessionUser: any = null;
  try {
    const sessionClient = await createServerSupabaseClient();
    const { data, error } = await sessionClient.auth.getUser();
    if (error && isAuthSessionMissingError(error) && !data?.user) {
      sessionUser = null;
    } else if (error) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_LAYOUT_SESSION_LOOKUP_FAILED',
        message: 'The Admin layout could not verify the current session.',
        route: '/admin',
        details: { authCode: (error as any).code || 'AUTH_SESSION_LOOKUP_FAILED' },
      });
      return <AdminAccessUnavailable message="Authentication status could not be verified." />;
    } else {
      sessionUser = data?.user || null;
    }
  } catch (error) {
    await recordSystemError({
      source: 'api',
      severity: 'error',
      code: 'ADMIN_LAYOUT_SESSION_LOOKUP_EXCEPTION',
      message: 'The Admin layout session lookup threw an exception.',
      route: '/admin',
      details: { errorType: error instanceof Error ? error.name : 'UNKNOWN' },
    });
    return <AdminAccessUnavailable message="Authentication status could not be verified." />;
  }

  if (!sessionUser) {
    redirect('/login?redirect=/admin');
  }

  const appMeta = sessionUser.app_metadata || {};
  const accountBlocked =
    appMeta.consent_persistence_failed === true ||
    appMeta.registration_failed === true;

  const profile = accountBlocked ? null : await getCurrentProfile();
  if (!profile && !accountBlocked) {
    await recordSystemError({
      source: 'database',
      severity: 'error',
      code: 'ADMIN_LAYOUT_PROFILE_LOOKUP_FAILED',
      message: 'The Admin layout could not resolve an authenticated user profile.',
      route: '/admin',
      userId: sessionUser.id,
    });
    return <AdminAccessUnavailable message="Account permissions could not be loaded." />;
  }

  if (accountBlocked) {
    return (
      <div className="min-h-screen bg-paper flex flex-col justify-center items-center px-4 py-16 text-center">
        <div className="max-w-md w-full p-8 rounded-md bg-surface border border-border shadow-subtle space-y-4">
          <div className="w-12 h-12 mx-auto rounded-md bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 flex items-center justify-center text-rose-600 dark:text-rose-400">
            <ShieldAlert size={24} />
          </div>
          <h1 className="text-xl font-bold text-ink">403 — Account access restricted</h1>
          <p className="text-xs text-muted">This account is not eligible for administrator access. No administrative permissions have been granted.</p>
          <Link href="/" className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-brand-600 text-white text-xs font-semibold hover:bg-brand-500 transition-all shadow-sm">
            Return to Home
          </Link>
        </div>
      </div>
    );
  }

  const hasConsent = await hasUserAcceptedCurrentTerms(profile!.id);
  if (!hasConsent) {
    redirect('/accept-terms?redirect=/admin');
  }

  // Resolve the exact role and permission set from the service-role-only
  // admin membership table. Sub-admin permissions are never read from client data.
  let adminMembership: Awaited<ReturnType<typeof getAdminMembership>> = null;
  try {
    adminMembership = await getAdminMembership(profile!.id);
  } catch (error: any) {
    if (error?.statusCode !== 503) throw error;
    return <AdminAccessUnavailable message="Administrator membership could not be verified." />;
  }
  if (!adminMembership) {
    return (
      <div className="min-h-screen bg-paper flex flex-col justify-center items-center px-4 py-16 text-center">
        <div className="max-w-md w-full p-8 rounded-md bg-surface border border-border shadow-subtle space-y-4">
          <div className="w-12 h-12 mx-auto rounded-md bg-rose-50 dark:bg-rose-950/60 border border-rose-200 dark:border-rose-900 flex items-center justify-center text-rose-600 dark:text-rose-400">
            <ShieldAlert size={24} />
          </div>
          <h1 className="text-xl font-bold text-ink">403 — Access Forbidden</h1>
          <p className="text-xs text-muted">
            Administrator privileges are required to access this portal. Your account is not authorized for administrative access.
          </p>
          <div className="pt-2">
            <Link
              href="/"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-brand-600 text-white text-xs font-semibold hover:bg-brand-500 transition-all shadow-sm"
            >
              <ArrowLeft size={14} /> Return to Home
            </Link>
          </div>
        </div>
      </div>
    );
  }

  try {
    await assertCurrentAdminIpAllowed();
  } catch (error: any) {
    if (error?.statusCode === 403) {
      return (
        <div className="min-h-screen bg-paper flex flex-col justify-center items-center px-4 py-16 text-center">
          <div role="alert" className="max-w-md w-full rounded-2xl border border-rose-400/30 bg-surface/75 p-8 shadow-xl backdrop-blur-2xl space-y-4">
            <ShieldAlert size={28} className="mx-auto text-rose-500" />
            <h1 className="text-xl font-bold text-ink">Administrator IP access restricted</h1>
            <p className="text-xs text-muted">This network is not on the active administrator IP policy. Contact an authorized administrator from an approved network.</p>
            <Link href="/" className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-xs font-semibold text-brand-fg">Return to DocuNexa</Link>
          </div>
        </div>
      );
    }
    if (error?.statusCode === 503) {
      return <AdminAccessUnavailable message="The administrator IP policy could not be verified." />;
    }
    throw error;
  }

  return (
    <div className="min-h-screen bg-paper text-ink flex flex-col">
      {/* Admin Top Banner */}
      <header className="sticky top-0 z-40 border-b border-white/30 bg-surface/70 shadow-xl shadow-slate-950/5 backdrop-blur-2xl supports-[backdrop-filter]:bg-surface/55 dark:border-white/10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors"
            >
              <ArrowLeft size={14} /> Back to Site
            </Link>
            <div className="h-4 w-px bg-border" />
            <div className="inline-flex items-center gap-2">
              <div className="p-1 rounded-lg bg-brand-500/10 text-brand">
                <ShieldCheck size={18} />
              </div>
              <span className="font-extrabold text-sm sm:text-base tracking-tight text-ink">
                DocuNexa <span className="text-brand">Admin</span>
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <span className="hidden sm:inline-block text-muted">
              Admin: <strong className="text-ink">{profile!.email}</strong>
            </span>
            <div className="px-2 py-0.5 rounded-full bg-brand/10 border border-brand/20 text-brand font-bold text-[10px] uppercase tracking-wider">
              {adminMembership.role === 'owner' ? 'Owner' : 'Sub-admin'}
            </div>
          </div>
        </div>

        {/* Admin Navigation Tabs */}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 border-t border-white/20 bg-white/20 backdrop-blur-xl dark:bg-white/5">
          <AdminNav role={adminMembership.role} permissions={adminMembership.permissions} />
        </div>
      </header>

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto p-4 sm:p-6 lg:p-8 [transform:translateZ(0)]">
        {children}
      </main>
    </div>
  );
}
