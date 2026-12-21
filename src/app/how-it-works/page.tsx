import React from 'react';
import Link from 'next/link';
import { ALL_TOOLS } from '@/config/tools';
import { 
  Scissors, 
  UploadCloud, 
  Search, 
  Sparkles, 
  Download, 
  ShieldCheck, 
  ArrowRight,
  Cpu,
  Layers,
  FileCheck
} from 'lucide-react';

export const metadata = {
  title: 'How DocuNexa PDF Tools Work — Browser Processing & Limits',
  description:
    'Learn how DocuNexa PDF tools process supported documents in your browser, how daily limits work, and how PDF Unit Cutter suggests textbook chapter boundaries.',
  alternates: {
    canonical: 'https://docunexa.pro.et/how-it-works',
  },
};

export default function HowItWorksPage() {
  const publicToolCount = ALL_TOOLS.filter((tool) => !tool.isHidden && tool.status !== 'hidden').length;
  const steps = [
    {
      step: '01',
      title: 'Choose Any PDF Tool',
      description: `Choose from ${publicToolCount} public PDF and document tools covering organization, optimization, conversion, editing, security, and document intelligence. Individual pages list supported formats, access requirements, and limits.`,
      icon: Search,
    },
    {
      step: '02',
      title: 'Drop Your Files Locally',
      description: 'For supported browser-local tools, select or drag a file into the workspace and process it in device memory. Sign-in, entitlement, and usage checks may still need an internet connection.',
      icon: UploadCloud,
    },
    {
      step: '03',
      title: 'Process & Download Instantly',
      description: 'Supported document transformations use browser technologies such as JavaScript, WebAssembly, and Web Workers. Output formats vary by tool; account, quota, and provider services may require network access.',
      icon: Download,
    },
  ];

  const unitCutterSteps = [
    { num: '1', title: 'Upload Textbook', desc: 'Drag in your full multi-chapter or multi-unit PDF book.' },
    { num: '2', title: 'Automatic Analysis', desc: 'Our engine extracts text baselines and Table of Contents.' },
    { num: '3', title: 'Detect Units & Chapters', desc: 'Identifies Unit 1, Unit 2, Chapter 3, and front matter ranges.' },
    { num: '4', title: 'Interactive Review', desc: 'Inspect confidence scores and adjust page boundaries or create manual sections within supported file and usage limits.' },
    { num: '5', title: 'Custom Filenames', desc: 'Apply custom naming patterns with automatic filesystem character sanitization.' },
    { num: '6', title: 'Lossless Slicing', desc: 'Extracts selected PDF pages without converting the page artwork into screenshots.' },
    { num: '7', title: 'Download Bundle', desc: 'Export as organized individual files, a single ZIP, or save to your folder.' },
  ];

  return (
    <main className="min-h-screen bg-paper text-ink py-16 md:py-24 transition-colors">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-20">
        {/* Header */}
        <div className="text-center max-w-3xl mx-auto space-y-4">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-brand-50 dark:bg-brand-950/40 text-brand border border-brand-200 dark:border-brand-800 text-xs font-bold uppercase tracking-wider">
            <span>Seamless Workflow</span>
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight">
            How DocuNexa Works
          </h1>
          <p className="text-ink text-base sm:text-lg leading-relaxed">
            A browser-based document workspace. Supported PDF transformations run locally; sign-in, quota accounting, payments, support, and some public resources still use network services.
          </p>
        </div>

        {/* 3 Core Steps */}
        <h2 className="sr-only">Three core steps</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-8 max-w-5xl mx-auto">
          {steps.map((s, idx) => (
            <div
              key={idx}
              className="p-8 rounded-md bg-surface border border-border shadow-sm hover:shadow-subtle hover:-translate-y-1 transition-all duration-200 ease-out relative overflow-hidden flex flex-col justify-between"
            >
              <div className="absolute top-4 right-4 text-4xl font-extrabold text-slate-100 dark:text-slate-800/80 pointer-events-none">
                {s.step}
              </div>
              <div className="space-y-4 relative z-10">
                <div className="w-12 h-12 rounded-md bg-brand-50 dark:bg-brand-950/60 text-brand flex items-center justify-center shadow-xs">
                  <s.icon size={24} />
                </div>
                <h3 className="text-lg font-bold text-ink">{s.title}</h3>
                <p className="text-xs text-ink leading-relaxed">{s.description}</p>
              </div>
            </div>
          ))}
        </div>

        {/* Specialized Unit Cutter Deep Dive */}
        <div className="p-8 md:p-12 rounded-md bg-surface border border-border shadow-subtle space-y-8 max-w-5xl mx-auto">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div className="space-y-1">
              <div className="flex items-center gap-2">
                <Scissors size={20} className="text-brand" />
                <h2 className="text-2xl font-bold text-ink">The PDF Unit Cutter Workflow</h2>
              </div>
              <p className="text-xs sm:text-sm text-ink">
                Use PDF Unit Cutter as a textbook PDF chapter splitter: it reads PDF bookmarks, table-of-contents entries, and headings to suggest unit boundaries you can review and edit.
              </p>
            </div>
            <Link
              href="/guides/split-textbook-pdf-into-chapters"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md border border-border text-ink font-bold text-xs hover:border-brand transition-all self-start md:self-auto shrink-0"
            >
              Read the textbook chapter splitting guide
            </Link>
            <Link
              href="/tools/pdf-unit-cutter"
              className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-brand-600 hover:bg-brand-700 text-white font-bold text-xs shadow-md shadow-brand-500/25 transition-all self-start md:self-auto shrink-0 focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:outline-hidden"
            >
              <span>Launch Unit Cutter</span>
              <ArrowRight size={14} />
            </Link>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {unitCutterSteps.map((uc, i) => (
              <div
                key={i}
                className="p-4 rounded-md bg-white/90 dark:bg-slate-800/80 border border-border dark:border-slate-700/60 shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 ease-out flex flex-col justify-between"
              >
                <div className="space-y-2">
                  <span className="w-6 h-6 rounded-full bg-brand-100 dark:bg-brand-900/60 text-brand-700 dark:text-brand-300 font-bold text-xs flex items-center justify-center">
                    {uc.num}
                  </span>
                  <h3 className="font-bold text-xs text-ink">{uc.title}</h3>
                  <p className="text-[11px] text-ink leading-relaxed">{uc.desc}</p>
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="max-w-5xl mx-auto text-center space-y-3">
          <h2 className="text-2xl font-bold">Choose the right document workflow</h2>
          <p className="text-sm text-muted leading-relaxed">
            Need to split a textbook by chapter, OCR a scanned PDF, or convert a PDF to Word, Excel, or PowerPoint? Browse the practical
            <Link href="/guides" className="ml-1 font-semibold text-brand hover:underline">PDF guides and tutorials</Link>
            {' '}to compare supported workflows, outputs, and limitations.
          </p>
        </div>

        {/* Client-Side Architecture Section */}
        <div className="max-w-4xl mx-auto p-8 rounded-md bg-surface border border-border shadow-sm space-y-6 text-center">
          <div className="w-12 h-12 mx-auto rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <Cpu size={24} />
          </div>
          <div className="space-y-2">
            <h3 className="text-xl font-bold text-ink">
              Why Browser-Side Processing Matters
            </h3>
            <p className="text-xs sm:text-sm text-ink max-w-2xl mx-auto leading-relaxed">
              For supported browser-local PDF workflows, the selected document is processed in device memory rather than uploaded to DocuNexa for that transformation. This does not mean the entire website is offline: account authentication, entitlement checks, daily-usage accounting, payment and support services, fonts, and first-use OCR language data may use network connections.
            </p>
          </div>
        </div>
      </div>
    </main>
  );
}
