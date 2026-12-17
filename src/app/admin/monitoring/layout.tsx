import type { Metadata } from 'next';
import { AdminPermissionGate } from '@/components/admin/AdminPermissionGate';

export const metadata: Metadata = {
  title: 'Admin System Monitoring | DocuNexa',
  description: 'Private DocuNexa administrator workspace.',
  alternates: {
    canonical: 'https://docunexa.pro.et/admin/monitoring',
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminSectionLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return <AdminPermissionGate permission="monitoring.view">{children}</AdminPermissionGate>;
}
