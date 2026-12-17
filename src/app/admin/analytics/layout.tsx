import type { Metadata } from 'next';
import { AdminPermissionGate } from '@/components/admin/AdminPermissionGate';

export const metadata: Metadata = {
  title: 'Admin Analytics | DocuNexa',
  description: 'Private DocuNexa administrator workspace.',
  alternates: {
    canonical: 'https://docunexa.pro.et/admin/analytics',
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminSectionLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return <AdminPermissionGate permission="analytics.view">{children}</AdminPermissionGate>;
}
