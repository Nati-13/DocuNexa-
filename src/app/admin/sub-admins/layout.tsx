import type { Metadata } from 'next';
import { AdminOwnerGate } from '@/components/admin/AdminOwnerGate';

export const metadata: Metadata = {
  title: 'Sub-admin Management | DocuNexa',
  description: 'Owner-only access management for DocuNexa administrators.',
  alternates: { canonical: 'https://docunexa.pro.et/admin/sub-admins' },
  robots: { index: false, follow: false },
};

export default async function SubAdminLayout({ children }: { children: React.ReactNode }) {
  return <AdminOwnerGate>{children}</AdminOwnerGate>;
}
