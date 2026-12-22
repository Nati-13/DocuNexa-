import type { Metadata } from 'next';
import { AdminPermissionGate } from '@/components/admin/AdminPermissionGate';

export const metadata: Metadata = {
  title: 'Admin Plans | DocuNexa',
  description: 'Private DocuNexa administrator workspace.',
  alternates: {
    canonical: 'https://docunexa.pro.et/admin/plans',
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminSectionLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return <AdminPermissionGate permission="plans.view">{children}</AdminPermissionGate>;
}
