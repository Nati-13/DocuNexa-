import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { LegalPageLayout } from '@/components/legal/LegalPageLayout';
import { Server, ShieldCheck, CheckCircle2, ExternalLink, Globe } from 'lucide-react';

export const metadata: Metadata = {
  title: 'DocuNexa Subprocessors & Data Processing Directory',
  description:
    'See which infrastructure, authentication, email, payment, advertising, OCR CDN, and support providers process operational data for DocuNexa.',
  alternates: {
    canonical: 'https://docunexa.pro.et/subprocessors',
  },
};

const TOC = [
  { id: 'overview', title: '1. Subprocessor Policy Overview' },
  { id: 'zero-document-transfer', title: '2. Browser-Local Document Processing & Data Classification' },
  { id: 'active-subprocessors', title: '3. List of Active Subprocessors' },
  { id: 'data-transfers', title: '4. International Data Transfers & Safeguards' },
  { id: 'updates', title: '5. Subprocessor Notification & Changes' },
  { id: 'contact', title: '6. Privacy & Vendor Inquiries' },
];

interface SubprocessorEntry {
  name: string;
  role: string;
  dataProcessed: string;
  location: string;
  website: string;
}

const SUBPROCESSORS: SubprocessorEntry[] = [
  {
    name: 'Vercel Inc.',
    role: 'Cloud Hosting & Edge Distribution',
    dataProcessed: 'HTTP request headers, transient routing logs, and coarse 2-letter country codes.',
    location: 'United States & Global Edge Network',
    website: 'https://vercel.com',
  },
  {
    name: 'Supabase Inc.',
    role: 'Managed Database & Authentication',
    dataProcessed: 'Optional user emails, encrypted password hashes, plan status, consent proofs, support tickets, and payment order records.',
    location: 'United States / AWS Data Centers',
    website: 'https://supabase.com',
  },
  {
    name: 'Bybit Fintech Ltd',
    role: 'Cryptocurrency Deposit Verification API',
    dataProcessed: 'Public on-chain transaction hashes, internal transfer IDs, and USDT/USDC deposit records.',
    location: 'International / Distributed',
    website: 'https://www.bybit.com',
  },
  {
    name: 'Aptos Labs & Polygon Public RPCs',
    role: 'Supported Blockchain RPC & Indexer Nodes',
    dataProcessed: 'Public on-chain transaction hashes and transfer verification queries on the supported Aptos Mainnet and Polygon PoS networks.',
    location: 'International / Distributed',
    website: 'https://aptoslabs.com',
  },
  {
    name: 'Google LLC (Gmail SMTP via Nodemailer)',
    role: 'Transactional Email Delivery',
    dataProcessed: 'Recipient email addresses for password recovery codes and optional welcome emails (Resend is not active).',
    location: 'United States & Global',
    website: 'https://workspace.google.com',
  },
  {
    name: 'Monetag (al5sm.com / quge5.com)',
    role: 'Third-Party Advertising (Consent-Gated Free Plan Only)',
    dataProcessed: 'Advertising tag requests, anti-fraud telemetry, and browser user-agent. Blocked pre-consent and disabled for Ad-Free users, private/admin/auth routes, and non-production builds.',
    location: 'European Union / International',
    website: 'https://monetag.com',
  },
  {
    name: 'jsDelivr (ProspectOne SP. Z O.O.)',
    role: 'Open-Source Public CDN (OCR Model Weights)',
    dataProcessed: 'Public client-side download of compressed Tesseract OCR language traineddata dictionary files. Zero user documents or personal data transmitted.',
    location: 'Global CDN Network (EU / Cloudflare / Fastly)',
    website: 'https://www.jsdelivr.com',
  },
  {
    name: 'Google Fonts (Google LLC)',
    role: 'Web Font Delivery',
    dataProcessed: 'Standard browser/build font asset requests (Fraunces and Public Sans via next/font/google). Zero user documents or personal data transmitted.',
    location: 'United States & Global Edge Network',
    website: 'https://fonts.google.com',
  },
  {
    name: 'Telegram FZ-LLC',
    role: 'Support Bot & Optional Mini App',
    dataProcessed: 'Support ticket references/messages via Telegram Bot API (api.telegram.org) and Telegram Mini App SDK (telegram.org) when visiting /telegram-app.',
    location: 'International / Distributed',
    website: 'https://telegram.org',
  },
];

export default function SubprocessorsPage() {
  const lastUpdated = 'December 20, 2026';
  const version = '2026.12';

  return (
    <LegalPageLayout
      title="Subprocessors & Infrastructure"
      subtitle="Directory of infrastructure and service providers that support hosting, authentication, email, payments, advertising, OCR resources, and customer support."
      badge="Cloud Infrastructure"
      badgeIcon={Server}
      lastUpdated={lastUpdated}
      version={version}
      canonicalPath="/subprocessors"
      toc={TOC}
    >
      {/* 1. Overview */}
      <section id="overview" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          1. Subprocessor Policy Overview
        </h2>
        <p>
          To deliver reliable, high-performance, and secure services to users worldwide, DocuNexa engages third-party infrastructure
          and service providers (&quot;Subprocessors&quot;).
        </p>
        <p>
          We hold all vendors to stringent security, privacy, and compliance standards. This page provides a transparent list of all
          entities that process data on behalf of DocuNexa.
        </p>
      </section>

      {/* 2. Zero Document Transfer Guarantee */}
      <section id="zero-document-transfer" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          2. Zero Document Transfer Guarantee &amp; Data Classification
        </h2>
        <div className="p-5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs sm:text-sm text-emerald-950 dark:text-emerald-100 space-y-3">
          <p className="font-bold text-emerald-700 dark:text-emerald-300 flex items-center gap-2">
            <ShieldCheck size={16} />
            Browser-local processing for supported document workflows
          </p>
          <p className="leading-relaxed">
            Supported PDF transformations are designed to process the selected document in browser memory rather than upload it to DocuNexa for that transformation. This is not a guarantee that the entire website is offline or that every page script is isolated from document state.
          </p>
          <div className="pt-2 border-t border-emerald-200 dark:border-emerald-800/60 space-y-2">
            <p className="font-semibold text-emerald-900 dark:text-emerald-200">
              Data movement and service boundaries:
            </p>
            <ul className="list-disc pl-5 space-y-1 text-emerald-950 dark:text-emerald-100 text-xs">
              <li><strong>Document transformations:</strong> For supported browser-local workflows, source files and rendered pages are processed in browser memory. Check each tool page for its current data flow and technical limitations.</li>
              <li><strong>Account and usage services:</strong> Authentication, plan status, access decisions, daily-usage accounting, support tickets, payment records, and security logs are separate network operations and may be processed by the providers listed below.</li>
              <li><strong>OCR language data:</strong> Tesseract.js may download public <code>.traineddata.gz</code> model weights from jsDelivr on first use. This is a public model download, not a document upload.</li>
              <li><strong>Advertising and fonts:</strong> Consented advertising tags and public font assets can make third-party requests. Review the Privacy Policy for data categories and consent controls.</li>
              <li><strong>Hosted document AI:</strong> Hosted generative AI inference is disabled for the current public release. Local heuristic and glossary workflows do not send PDF files or extracted document text to a hosted LLM. Any future remote AI provider must be disclosed before the feature is enabled.</li>
              <li><strong>Gated NVIDIA integration:</strong> NVIDIA API Catalog integration code exists for <code>/api/ai/tool-planner</code>, <code>/api/ai/instruction-parser</code>, and optional Telegram AI. These paths require separate feature flags and fail closed; global AI is hard-disabled on Vercel Production, and Telegram AI is disabled by default. The NVIDIA API Catalog trial endpoint accepts synthetic evaluation content only and rejects real customer instructions, Telegram chat text, document content, and personal data. Customer traffic requires a separately approved commercial endpoint and a separate commercial agreement before activation. For merge-order planning, an approved non-trial provider may receive the number of selected files, anonymous one-based file indices, per-file page counts, and per-file byte sizes; original filenames and document contents are excluded. The presence of these routes does not mean customer inference is active.</li>
              <li><strong>Separate website support rewrite API:</strong> <code>/api/ai/support-chat</code> is not the NVIDIA tool-planner or instruction-parser integration. When its dedicated feature flag and an external OpenAI-compatible provider credential are configured outside Production, it sends a verified knowledge-base answer and a fixed rewrite instruction; it does not forward the visitor&apos;s original message or chat history. If the provider is not configured, the route uses the offline guide/human-support fallback. Vercel Production is hard-disabled.</li>
            </ul>
          </div>
        </div>
      </section>

      {/* 3. List */}
      <section id="active-subprocessors" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          3. List of Active Subprocessors
        </h2>
        <div className="space-y-4">
          {SUBPROCESSORS.map((sub, idx) => (
            <div
              key={idx}
              className="p-5 rounded-md bg-surface border border-border space-y-2 text-xs sm:text-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-2">
                <span className="font-bold text-ink text-base">
                  {sub.name}
                </span>
                <a
                  href={sub.website}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 text-xs text-brand hover:underline"
                >
                  <span>Visit Provider</span>
                  <ExternalLink size={12} />
                </a>
              </div>
              <p><strong>Service Role:</strong> {sub.role}</p>
              <p className="text-muted">
                <strong>Data Categories:</strong> {sub.dataProcessed}
              </p>
              <p className="text-slate-500 dark:text-muted text-xs">
                <strong>Data Processing Location:</strong> {sub.location}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* 4. Data Transfers */}
      <section id="data-transfers" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          4. International Data Transfers &amp; Safeguards
        </h2>
        <p className="text-xs sm:text-sm text-muted leading-relaxed">
          Where personal account metadata or technical telemetry crosses international borders, transfers are governed by
          Standard Contractual Clauses (SCCs), robust Data Processing Addenda (DPAs), and encryption in transit (TLS 1.3)
          and at rest (AES-256).
        </p>
      </section>

      {/* 5. Updates */}
      <section id="updates" className="space-y-4">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          5. Subprocessor Notification &amp; Updates
        </h2>
        <p className="text-xs sm:text-sm text-muted leading-relaxed">
          DocuNexa periodically evaluates its vendor relationships to guarantee maximum performance and security.
          Material additions or replacements to this subprocessor directory will be published here with an updated effective date.
        </p>
      </section>

      {/* 6. Contact */}
      <section id="contact" className="space-y-4 pt-4 border-t border-border">
        <h2 className="text-xl sm:text-2xl font-bold text-ink">
          6. Privacy &amp; Vendor Inquiries
        </h2>
        <p className="text-xs sm:text-sm text-muted">
          For questions regarding our vendors or data processing addenda, contact:{' '}
          <a href="mailto:docunexa.security@gmail.com" className="text-brand font-semibold hover:underline">
            docunexa.security@gmail.com
          </a>.
        </p>
      </section>
    </LegalPageLayout>
  );
}

