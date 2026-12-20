import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ALL_TOOLS } from '@/config/tools';
import {
  ShieldCheck,
  Lock,
  Cpu,
  Key,
  EyeOff,
  FileCode,
  CheckCircle2,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
  HardDrive
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'PDF Security & Browser Processing Architecture | DocuNexa',
  description:
    'Learn how supported DocuNexa PDF workflows process files in the browser, how PDF password protection works, and which account and network services remain separate.',
  alternates: {
    canonical: 'https://docunexa.pro.et/security',
  },
};

export default function SecurityPage() {
  const publicToolCount = ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden').length;
  const securityPillars = [
    {
      title: 'In-Memory Volatile Processing',
      desc: 'For supported browser-local workflows, selected files are processed in browser memory. Authentication, entitlements, daily-usage checks, payments, and support use separate network services.',
      icon: Cpu,
    },
    {
      title: 'Standard AES-256 PDF Encryption',
      desc: 'PDF password protection uses the listed AES-256 and AES-128 algorithms through the browser encryption engine. The document password is supplied to the local PDF protection workflow, not to the account or quota service.',
      icon: Key,
    },
    {
      title: 'MIME & Header Byte Validation',
      desc: 'All file drops undergo strict binary header inspection (e.g. verifying "%PDF-" magic bytes) to prevent corrupt files or disguised executables from loading.',
      icon: ShieldCheck,
    },
    {
      title: 'Automatic Filename Sanitization',
      desc: 'Output filenames automatically strip illegal filesystem characters (such as "/", "\\", ":", "*", "?", "<", ">", "|") to protect against path traversal.',
      icon: HardDrive,
    },
  ];

  return (
    <main className="min-h-screen bg-paper text-ink py-16 md:py-24 transition-colors">
      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
        {/* Header */}
        <div className="text-center space-y-4 max-w-3xl mx-auto">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-50 dark:bg-emerald-950/40 text-emerald-600 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-800 text-xs font-bold uppercase tracking-wider">
            <ShieldCheck size={14} />
            <span>Architecture & Standards</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight">
            Security & Privacy Architecture
          </h1>
          <p className="text-ink text-base sm:text-lg leading-relaxed">
            DocuNexa replaces risky cloud-upload workflows with client-side cryptography and in-browser WebAssembly execution.
          </p>
        </div>

        {/* Security Pillars */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          {securityPillars.map((p, i) => (
            <div
              key={i}
              className="p-8 rounded-md bg-surface border border-border shadow-sm space-y-4"
            >
              <div className="w-12 h-12 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                <p.icon size={24} />
              </div>
              <h2 className="text-lg font-bold text-ink">{p.title}</h2>
              <p className="text-xs sm:text-sm text-muted leading-relaxed">{p.desc}</p>
            </div>
          ))}
        </div>

        {/* Deep Dive: How Encryption & Decryption Work */}
        <div className="p-8 sm:p-10 rounded-md bg-surface border border-border shadow-sm space-y-6">
          <h2 className="text-2xl font-bold text-ink flex items-center gap-2">
            <Lock size={22} className="text-brand" />
            PDF Password Protection & Cryptography
          </h2>
          <div className="space-y-4 text-xs sm:text-sm text-ink leading-relaxed">
            <p>
              When protecting a PDF document using our <strong>Protect PDF</strong> tool, DocuNexa applies the standard PDF encryption specification (ISO 32000) using client-side WebAssembly engines compiled from audited open-source libraries (<code>@pdfsmaller/pdf-encrypt</code>).
            </p>
            <p>
              Both user passwords (required to open and view the document) and owner passwords (used to manage modification permissions) are processed in local memory. The password string and the resulting encrypted document never traverse the network.
            </p>
            <p>
              Similarly, our <strong>Unlock PDF</strong> tool uses <code>@pdfsmaller/pdf-decrypt</code> to verify the provided password and remove standard encryption dictionaries directly inside the browser session.
            </p>
          </div>
        </div>

        {/* Honest Security Boundaries & Disclosures */}
        <div className="p-8 sm:p-10 rounded-md bg-slate-900 text-white space-y-6 shadow-subtle border border-slate-800">
          <div className="flex items-center gap-2">
            <AlertTriangle size={22} className="text-amber-400" />
            <h2 className="text-2xl font-bold">Verifiable Technical Boundaries</h2>
          </div>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            We believe transparent engineering builds true trust. We explicitly document where client-side browser tools differ from enterprise desktop forensic software:
          </p>

          <div className="space-y-4 text-xs sm:text-sm">
            <div className="p-5 rounded-md bg-slate-800/80 border border-slate-700 space-y-2">
              <h3 className="font-bold text-amber-300">
                1. Sign PDF: Visual Appearance Stamping
              </h3>
              <p className="text-slate-300 leading-relaxed">
                The Sign PDF tool allows users to draw, type, or upload a visual signature image and stamp it onto document pages. It is an appearance-placement utility and does <em>not</em> provide cryptographic digital signatures backed by X.509 PKI certificate authorities or cryptographic tamper-evident hashes.
              </p>
            </div>

            <div className="p-5 rounded-md bg-slate-800/80 border border-slate-700 space-y-2">
              <h3 className="font-bold text-amber-300">
                2. Redact PDF: Visual Blackout Rectangles
              </h3>
              <p className="text-slate-300 leading-relaxed">
                The Redact PDF tool draws opaque, permanent vector blackout rectangles directly into the PDF content stream over user-selected coordinates. While this completely obscures the text visually from screen rendering and printing, it does not strip low-level binary text streams embedded in raw font dictionaries. For classified government or medical redaction, specialized forensic sanitizers should be used.
              </p>
            </div>

            <div className="p-5 rounded-md bg-slate-800/80 border border-slate-700 space-y-2">
              <h3 className="font-bold text-amber-300">
                3. PDF/A Metadata Preparation
              </h3>
              <p className="text-slate-300 leading-relaxed">
                The PDF to PDF/A tool injects ISO 19005-1 (PDF/A-1b) metadata markers and color profiles. It is marked as experimental because full pre-press compliance validation requires desktop preflight verification software.
              </p>
            </div>

            <div className="p-5 rounded-md bg-slate-800/80 border border-slate-700 space-y-2">
              <h3 className="font-bold text-amber-300">
                4. Local Document Summarization
              </h3>
              <p className="text-slate-300 leading-relaxed">
                The Document Summarizer uses deterministic rule-based algorithms to analyze headings, paragraph boundaries, and key sentences directly in your browser. It does not send your document data to external cloud LLM providers.
              </p>
            </div>

            <div className="p-5 rounded-md bg-slate-800/80 border border-slate-700 space-y-2">
              <h3 className="font-bold text-amber-300">
                5. OCR Language Data Retrieval vs. Document Processing
              </h3>
              <p className="text-slate-300 leading-relaxed">
                Optical character recognition (OCR PDF) analyzes document pages locally in your browser using a Tesseract.js WebAssembly worker. To execute recognition, the engine retrieves required public language model files (such as English or Amharic <code>.traineddata.gz</code>) on-demand from the public jsDelivr CDN repository into local browser cache/IndexedDB. Document pages, rendered canvas pixels, and extracted text are processed locally in browser memory without cloud server transmission.
              </p>
            </div>
          </div>
        </div>

        {/* External Resources & Technical Boundaries */}
        <div className="p-8 sm:p-10 rounded-md bg-surface border border-border shadow-sm space-y-4">
          <h2 className="text-xl font-bold text-ink">
            External Network Resources & Boundaries
          </h2>
          <p className="text-xs sm:text-sm text-muted leading-relaxed">
            DocuNexa strictly separates user document processing from external resource downloads:
          </p>
          <div className="space-y-3 text-xs sm:text-sm text-muted">
            <div className="p-4 rounded-md bg-paper border border-border dark:border-slate-700/60 space-y-1">
              <p className="font-bold text-ink">A. Document Processing (Local Only):</p>
              <p>
                For supported browser-local document transformations, selected file bytes are handled in browser memory (ArrayBuffer/Uint8Array) and processed in the browser or a Web Worker rather than uploaded to DocuNexa for that transformation. Do not assume every operation or website feature is offline: sign-in, entitlement checks, daily-usage accounting, payments, support, and some provider or public-asset requests use network services.
              </p>
            </div>
            <div className="p-4 rounded-md bg-paper border border-border dark:border-slate-700/60 space-y-1">
              <p className="font-bold text-ink">B. On-Demand OCR Language Data Retrieval:</p>
              <p>
                When using OCR PDF, Tesseract.js may retrieve required public language trained data models (such as English or Amharic <code>.traineddata.gz</code>) from standard open-source CDN repositories (jsdelivr) on-demand when a language is first selected. The downloaded language file is cached locally in your browser so it is not re-downloaded repeatedly. This download is strictly a retrieval of public optical character recognition model weights; your PDF pages or images are NEVER transmitted externally.
              </p>
            </div>
            <div className="p-4 rounded-md bg-paper border border-border dark:border-slate-700/60 space-y-1">
              <p className="font-bold text-ink">C. Other External Resources:</p>
              <ul className="list-disc pl-5 space-y-1">
                <li>
                  <strong>Google Fonts:</strong> Typography stylesheets and font files (Inter and JetBrains Mono) loaded from Google&apos;s font CDN (<code>fonts.googleapis.com</code> and <code>fonts.gstatic.com</code>).
                </li>
                <li>
                  <strong>Static Website Delivery:</strong> Standard web hosting delivery (e.g. edge CDN) to serve the static HTML, JavaScript, and CSS bundle of DocuNexa.
                </li>
              </ul>
            </div>
          </div>
          <p className="text-xs sm:text-sm text-muted">
            Review the <Link href="/privacy-policy" className="font-semibold text-brand hover:underline">Privacy Policy</Link>
            {' '}for the complete data-flow disclosure, and browse the <Link href="/guides" className="font-semibold text-brand hover:underline">PDF guides</Link>
            {' '}for tool-specific formats, workflows, and limitations.
          </p>
        </div>

        {/* Security Best Practices */}
        <div className="p-8 sm:p-10 rounded-md bg-surface border border-border shadow-sm space-y-4">
          <h2 className="text-xl font-bold text-ink">
            Recommended Security Practices for Users
          </h2>
          <ul className="space-y-2.5 text-xs sm:text-sm text-muted">
            <li className="flex items-start gap-2.5">
              <CheckCircle2 size={16} className="text-emerald-500 shrink-0 mt-0.5" />
              <span>Always verify the SSL lock in your address bar: <code>https://docunexa.pro.et</code>.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 size={16} className="text-emerald-500 shrink-0 mt-0.5" />
              <span>Use strong, unique passwords when protecting sensitive documents.</span>
            </li>
            <li className="flex items-start gap-2.5">
              <CheckCircle2 size={16} className="text-emerald-500 shrink-0 mt-0.5" />
              <span>Close your browser tab when finished to immediately free document buffers from device RAM.</span>
            </li>
          </ul>
        </div>

        {/* Navigation Footer */}
        <div className="flex flex-wrap items-center justify-between gap-4 pt-4 border-t border-border text-xs font-semibold text-muted">
          <div className="flex items-center gap-4">
            <Link href="/privacy-policy" className="text-brand hover:underline">
              Privacy Policy
            </Link>
            <Link href="/terms-of-service" className="text-brand hover:underline">
              Terms of Service
            </Link>
            <Link href="/contact" className="text-brand hover:underline">
              Contact Maintainer
            </Link>
          </div>
          <Link
            href="/tools"
            className="inline-flex items-center gap-1.5 text-brand hover:underline"
          >
            <span>{`Explore all ${publicToolCount} PDF & Document Tools`}</span>
            <ArrowRight size={14} />
          </Link>
        </div>
      </div>
    </main>
  );
}
