import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'Admin Security | DocuNexa',
  description: 'Private DocuNexa administrator workspace.',
  alternates: {
    canonical: 'https://docunexa.pro.et/admin/security',
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default function AdminSectionLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
