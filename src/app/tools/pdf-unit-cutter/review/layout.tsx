import type { Metadata } from 'next';

export const metadata: Metadata = {
  title: 'PDF Unit Cutter Review Workspace | DocuNexa',
  description: 'Internal review workspace for evaluating PDF Unit Cutter batch detection corrections.',
  alternates: {
    canonical: 'https://docunexa.pro.et/tools/pdf-unit-cutter/review',
  },
  openGraph: {
    title: 'PDF Unit Cutter Review Workspace | DocuNexa',
    description: 'Internal review workspace for evaluating PDF Unit Cutter batch detection corrections.',
    url: 'https://docunexa.pro.et/tools/pdf-unit-cutter/review',
    siteName: 'DocuNexa',
    type: 'website',
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default function PdfUnitCutterReviewLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return children;
}
