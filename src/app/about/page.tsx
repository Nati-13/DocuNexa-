import React from 'react';
import type { Metadata } from 'next';
import Link from 'next/link';
import { ALL_TOOLS } from '@/config/tools';
import {
  ShieldCheck,
  Lock,
  Zap,
  BookOpen,
  Heart,
  ArrowRight,
  CheckCircle2,
  Cpu,
  Layers,
  FileText,
  ExternalLink,
  HelpCircle
} from 'lucide-react';

export const metadata: Metadata = {
  title: 'About DocuNexa — Online PDF & Document Tools',
  description:
    'Learn about DocuNexa PDF tools, textbook chapter workflows, browser-based document processing, free-tier allowances, and paid plans.',
  alternates: {
    canonical: 'https://docunexa.pro.et/about',
  },
};

export default function AboutPage() {
  const publicToolCount = ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden').length;
  const values = [
    {
      title: 'Browser-Based Document Processing',
      desc: 'Supported document workflows run in your browser using JavaScript, WebAssembly, and Web Workers. Sign-in, entitlement, and daily-usage checks may still communicate with DocuNexa services.',
      icon: Lock,
    },
    {
      title: 'Built for Education & Students',
      desc: 'Created with students, teachers, and researchers in mind, making massive multi-chapter textbooks manageable as modular unit PDFs through PDF Unit Cutter.',
      icon: BookOpen,
    },
    {
      title: 'Workflow-Specific PDF Output',
      desc: 'Output behavior depends on the tool: some workflows preserve PDF page objects, while OCR and presentation conversion may create image-based pages or text layers. Each tool page documents its limits.',
      icon: Zap,
    },
    {
      title: 'Free Tier and Paid Plans',
      desc: 'Start with a free, ad-supported tier that has a separate daily run allowance for each tool. Paid plans provide higher allowances and ad-free access.',
      icon: Heart,
    },
  ];

  return (
    <main className="min-h-screen bg-paper text-ink py-16 md:py-24 transition-colors">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 space-y-16">
        {/* Header Section */}
        <div className="text-center space-y-4 max-w-3xl mx-auto">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-brand-50 dark:bg-brand-950/40 text-brand border border-brand-200 dark:border-brand-800 text-xs font-bold uppercase tracking-wider">
            <span>Our Mission & Technology</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight">
            PDF and document tools for practical everyday workflows.
          </h1>
          <p className="text-ink text-base sm:text-lg leading-relaxed">
            DocuNexa is an online PDF and document workspace with a free, ad-supported tier and paid plans. Supported document-processing workflows run locally in modern browsers, with clear access requirements and per-tool limits.
          </p>
        </div>

        {/* What DocuNexa Is */}
        <div className="p-8 sm:p-10 rounded-md bg-surface border border-border shadow-sm space-y-6">
          <h2 className="text-2xl font-bold text-ink">
            What is DocuNexa?
          </h2>
          <div className="space-y-4 text-sm sm:text-base text-ink leading-relaxed">
            <p>
              DocuNexa provides {publicToolCount} public PDF and document tool pages across organization, optimization, conversion, editing, PDF security, and document intelligence. Its flagship feature, <strong>PDF Unit Cutter</strong>, solves a common academic frustration by automatically analyzing educational textbook structures (including outlines and Tables of Contents) to slice multi-hundred-page textbooks into neatly structured chapter units.
            </p>
            <p>
              For supported browser-local workflows, document transformations run in client-side browser memory rather than uploading the selected file to DocuNexa for processing. Check each tool page for workflow-specific behavior and limitations.
            </p>
          </div>
        </div>

        {/* Core Values Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
          {values.map((v, i) => (
            <div
              key={i}
              className="p-8 rounded-md bg-surface border border-border shadow-sm space-y-4"
            >
              <div className="w-12 h-12 rounded-md bg-brand-50 dark:bg-brand-950/60 text-brand flex items-center justify-center">
                <v.icon size={24} />
              </div>
              <h3 className="text-lg font-bold text-ink">{v.title}</h3>
              <p className="text-xs sm:text-sm text-muted leading-relaxed">{v.desc}</p>
            </div>
          ))}
        </div>

        {/* What Client-Side Means & Technical Reality */}
        <div className="p-8 sm:p-10 rounded-md bg-surface border border-border shadow-sm space-y-6">
          <div className="flex items-center gap-3">
            <Cpu size={24} className="text-brand" />
            <h2 className="text-2xl font-bold text-ink">
              Understanding Client-Side Document Processing
            </h2>
          </div>
          <div className="space-y-4 text-sm sm:text-base text-ink leading-relaxed">
            <p>
              When you use a tool on DocuNexa, your PDF or document is loaded into your web browser&apos;s local memory using standardized JavaScript APIs (such as <code>ArrayBuffer</code> and <code>Uint8Array</code>). Operations like page merging, splitting, watermarking, password encryption, and rotation are executed locally on your device using WebAssembly and Web Worker threads.
            </p>
            <p>
              For browser-local processing, the selected document remains in browser memory and is cleared when the workspace is closed or reset. Account, entitlement, usage, and some service checks may still use the network.
            </p>
          </div>

          <div className="pt-4 border-t border-border">
            <h3 className="text-base font-bold text-ink mb-3">
              Technical Limitations & Honest Boundaries
            </h3>
            <ul className="space-y-3 text-xs sm:text-sm text-muted">
              <li className="flex items-start gap-2.5">
                <CheckCircle2 size={16} className="text-brand shrink-0 mt-0.5" />
                <span>
                  <strong>Device Memory Limits:</strong> Practical file-size and page limits vary by tool, PDF complexity, and device memory. Large files can exceed browser memory budgets even on desktop, so check each tool&apos;s published limits and split large documents into smaller ranges when needed.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 size={16} className="text-brand shrink-0 mt-0.5" />
                <span>
                  <strong>Visual Signatures vs. Cryptographic Certificates:</strong> The Sign PDF tool stamps a visual signature appearance (drawn, typed, or uploaded) onto document pages. It does not issue or sign with X.509 cryptographic digital certificates.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 size={16} className="text-brand shrink-0 mt-0.5" />
                <span>
                  <strong>Visual Blackouts vs. Low-Level Sanitization:</strong> The Redact PDF beta rasterizes affected pages into a new PDF output to remove the underlying page content beneath selected regions. Inspect every page and the exported file before sharing; this is not a forensic certification.
                </span>
              </li>
              <li className="flex items-start gap-2.5">
                <CheckCircle2 size={16} className="text-brand shrink-0 mt-0.5" />
                <span>
                  <strong>Heuristic Summarization:</strong> The Document Summarizer uses local rule-based heuristics to extract key structural sections, overview sentences, and study prompts without sending document text to external AI or cloud LLM APIs.
                </span>
              </li>
            </ul>
          </div>
        </div>

        {/* External Resources & Data Handling */}
        <div className="p-8 sm:p-10 rounded-md bg-surface border border-border shadow-sm space-y-4">
          <h2 className="text-xl font-bold text-ink">
            External Resources & Technical Network Behavior
          </h2>
          <p className="text-xs sm:text-sm text-muted leading-relaxed">
            DocuNexa strictly separates user document processing from external resource downloads:
          </p>
          <div className="space-y-3 text-xs sm:text-sm text-muted">
            <div className="p-4 rounded-md bg-paper border border-border dark:border-slate-700/60 space-y-1">
              <p className="font-bold text-ink">A. Browser-Local Document Processing (Supported Workflows):</p>
              <p>
                For supported browser-local workflows, document bytes are handled in browser memory (ArrayBuffer/Uint8Array) and processed by the browser or a Web Worker. Account sign-in, entitlement checks, quota accounting, and other service features may make network requests. Consult the individual tool page for its exact data flow.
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
                  <strong>Google Fonts:</strong> Typography stylesheets and font files (Fraunces and Public Sans, bundled via <code>next/font/google</code> / Google Fonts CDN <code>fonts.googleapis.com</code> and <code>fonts.gstatic.com</code>).
                </li>
                <li>
                  <strong>Static Website Delivery:</strong> Standard web hosting delivery (e.g. edge CDN) to serve the static HTML, JavaScript, and CSS bundle of DocuNexa.
                </li>
              </ul>
            </div>
          </div>
        </div>

        {/* Free Model & Future Advertising */}
        <div className="p-8 sm:p-10 rounded-md bg-slate-900 text-white space-y-4 shadow-subtle">
          <h2 className="text-xl font-bold">
            How DocuNexa Is Supported
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
            DocuNexa offers a free, ad-supported tier with a separate daily run allowance for each tool; the allowance depends on the tool&apos;s workload. Paid Weekly, Monthly, Standard, and Pro options provide higher allowances and/or an ad-free workspace according to the selected plan. Advertising and subscriptions help support hosting and ongoing development. Supported browser-local document workflows keep file processing on the user&apos;s device, while account and usage checks may still use the network.
          </p>
          <div className="pt-2 flex flex-wrap gap-4 text-xs font-semibold">
            <Link href="/privacy-policy" className="text-brand-400 hover:text-brand-300 underline underline-offset-4">
              Read Our Privacy Policy
            </Link>
            <Link href="/terms-of-service" className="text-brand-400 hover:text-brand-300 underline underline-offset-4">
              Review Terms of Service
            </Link>
            <Link href="/security" className="text-brand-400 hover:text-brand-300 underline underline-offset-4">
              Explore Security Architecture
            </Link>
            <Link href="/contact" className="text-brand-400 hover:text-brand-300 underline underline-offset-4">
              Contact Maintainer
            </Link>
          </div>
        </div>

        {/* CTA */}
        <div className="text-center space-y-4 pt-4">
          <h3 className="text-xl font-bold">Ready to explore our tools?</h3>
          <Link
            href="/tools"
            className="inline-flex items-center gap-2 px-8 py-3.5 rounded-md bg-brand-600 hover:bg-brand-700 text-white font-bold text-sm shadow-subtle shadow-brand-500/25 transition-all hover:scale-[1.02]"
          >
            <span>{`Explore all ${publicToolCount} PDF & Document Tools`}</span>
            <ArrowRight size={16} />
          </Link>
        </div>
      </div>
    </main>
  );
}
