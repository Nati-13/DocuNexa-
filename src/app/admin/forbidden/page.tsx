import Link from 'next/link';
import { ShieldAlert, ArrowLeft } from 'lucide-react';

export const dynamic = 'force-dynamic';
export const metadata = {
  title: 'Access Restricted | DocuNexa Admin',
  robots: { index: false, follow: false },
};

export default function AdminForbiddenPage() {
  return (
    <div className="mx-auto max-w-xl py-16">
      <section role="alert" className="rounded-2xl border border-rose-300/50 bg-surface/75 p-8 text-center shadow-xl backdrop-blur-2xl space-y-4">
        <ShieldAlert size={30} className="mx-auto text-rose-500" />
        <h1 className="text-xl font-bold text-ink">Administrator permission required</h1>
        <p className="text-sm text-muted">The Owner has not granted your account access to this section. Ask the Owner to review your Sub-admin permissions.</p>
        <Link href="/admin" className="inline-flex items-center gap-2 rounded-xl bg-brand px-4 py-2.5 text-xs font-semibold text-brand-fg">
          <ArrowLeft size={14} /> Return to Admin
        </Link>
      </section>
    </div>
  );
}
