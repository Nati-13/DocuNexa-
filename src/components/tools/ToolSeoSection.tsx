import React from 'react';
import { ToolItem } from '@/types';
import { getToolSeoData } from '@/config/seoInventory';
import { getToolVersion } from '@/config/toolVersions';
import Link from 'next/link';
import { 
  CheckCircle2, 
  AlertCircle, 
  HelpCircle, 
  ShieldCheck, 
  Cpu, 
  Layers,
} from 'lucide-react';

interface ToolSeoSectionProps {
  tool: ToolItem;
}

export const ToolSeoSection: React.FC<ToolSeoSectionProps> = ({ tool }) => {
  const seo = getToolSeoData(tool.slug);

  return (
    <section 
      aria-label={`${tool.name} Specifications and Documentation`}
      className="mt-16 pt-12 border-t border-border text-left space-y-12"
    >
      {tool.slug === 'ocr-pdf' && (
        <p className="max-w-4xl text-sm leading-relaxed text-muted">
          Need help recognizing text from a scanned PDF or page image? Read our{' '}
          <Link href="/guides/ocr-scanned-pdf-extract-text" className="font-semibold text-brand hover:underline">
            guide to OCR a scanned PDF and extract text
          </Link>
          {' '}for supported image formats, language options, text outputs, and searchability limits.
        </p>
      )}
      {['pdf-to-word', 'pdf-to-excel', 'pdf-to-powerpoint'].includes(tool.slug) && (
        <p className="max-w-4xl text-sm leading-relaxed text-muted">
          Choosing an Office output? Read our{' '}
          <Link href="/guides/convert-pdf-to-word-excel-powerpoint" className="font-semibold text-brand hover:underline">
            guide comparing PDF to Word, Excel, and PowerPoint
          </Link>
          {' '}to understand editable text, table extraction, slide images, and page limits.
        </p>
      )}

      {tool.slug === 'pdf-unit-cutter' && (
        <p className="max-w-4xl text-sm leading-relaxed text-muted">
          Need help choosing a textbook splitting method? Read our{' '}
          <Link href="/guides/split-textbook-pdf-into-chapters" className="font-semibold text-brand hover:underline">
            guide to splitting textbook PDFs into chapters and units
          </Link>
          {' '}for a clear comparison of chapter detection, page-range splitting, and cropping.
        </p>
      )}

      {tool.slug === 'unlock-pdf' && (
        <p className="max-w-4xl text-sm leading-relaxed text-muted">
          Need to understand how to create an unencrypted PDF copy? Read our{' '}
          <Link href="/guides/unlock-pdf-with-password" className="font-semibold text-brand hover:underline">
            guide to removing a PDF password when you know it
          </Link>
          {' '}for the correct-password workflow, verification steps, and the limits of PDF unlocking.
        </p>
      )}

      {/* 1. What the Tool Does & Overview */}
      <div className="space-y-4 max-w-4xl">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-brand-50 dark:bg-brand-950/60 text-brand-700 dark:text-brand-300 text-xs font-semibold">
            <Layers size={14} />
            <span>Documentation & Specifications</span>
          </div>
          <span className="inline-flex items-center px-3 py-1 rounded-full border border-border bg-surface text-xs font-semibold text-muted">
            Version {getToolVersion(tool.slug)}
          </span>
        </div>
        <h2 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">
          What {tool.name} Does
        </h2>
        <p className="text-base text-ink leading-relaxed">
          {seo.whatItDoes}
        </p>
      </div>

      {/* 2. Key Capabilities vs Genuine Limitations Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* Capabilities Card */}
        <div className="p-6 rounded-md bg-surface border border-border shadow-sm space-y-4">
          <div className="flex items-center gap-2.5 text-emerald-600 dark:text-emerald-400">
            <CheckCircle2 size={20} className="shrink-0" />
            <h3 className="font-bold text-base text-ink">
              Key Capabilities
            </h3>
          </div>
          <ul className="space-y-2.5 text-xs sm:text-sm text-muted">
            {seo.capabilities.map((cap, idx) => (
              <li key={idx} className="flex items-start gap-2.5 leading-relaxed">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 mt-2 shrink-0" />
                <span>{cap}</span>
              </li>
            ))}
          </ul>
        </div>

        {/* Limitations Card */}
        <div className="p-6 rounded-md bg-surface border border-border shadow-sm space-y-4">
          <div className="flex items-center gap-2.5 text-amber-600 dark:text-amber-400">
            <AlertCircle size={20} className="shrink-0" />
            <h3 className="font-bold text-base text-ink">
              Technical Limitations & Considerations
            </h3>
          </div>
          <ul className="space-y-2.5 text-xs sm:text-sm text-muted">
            {seo.limitations.map((lim, idx) => (
              <li key={idx} className="flex items-start gap-2.5 leading-relaxed">
                <span className="w-1.5 h-1.5 rounded-full bg-amber-500 mt-2 shrink-0" />
                <span>{lim}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>

      {/* 3. How to Use Step-by-Step */}
      <div className="p-6 sm:p-8 rounded-md bg-slate-100/70 dark:bg-slate-900/50 border border-border space-y-6">
        <div>
          <h3 className="text-xl font-bold text-ink">
            How to Use {tool.name}
          </h3>
          <p className="text-xs sm:text-sm text-muted mt-1">
            Follow these steps using the workflow and limitations listed for this tool:
          </p>
        </div>

        <ol className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {seo.howToSteps.map((step, idx) => (
            <li
              key={idx}
              className="p-4 rounded-md bg-surface border border-border dark:border-slate-800 space-y-2 shadow-xs"
            >
              <span className="inline-flex items-center justify-center w-7 h-7 rounded-md bg-brand-50 dark:bg-brand-950/80 text-brand font-bold text-xs">
                {idx + 1}
              </span>
              <p className="text-xs sm:text-sm text-ink leading-relaxed font-medium">
                {step}
              </p>
            </li>
          ))}
        </ol>
      </div>

      {/* 4. Technical Specifications & Privacy Table */}
      <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
        <div className="p-4 rounded-md bg-surface border border-border space-y-1">
          <span className="text-[11px] font-semibold text-muted uppercase tracking-wider">
            Supported Input
          </span>
          <p className="text-sm font-bold text-ink">
            {seo.inputFormat}
          </p>
        </div>

        <div className="p-4 rounded-md bg-surface border border-border space-y-1">
          <span className="text-[11px] font-semibold text-muted uppercase tracking-wider">
            Generated Output
          </span>
          <p className="text-sm font-bold text-ink">
            {seo.outputFormat}
          </p>
        </div>

        <div className="p-4 rounded-md bg-surface border border-border space-y-1">
          <span className="text-[11px] font-semibold text-muted uppercase tracking-wider">
            Processing Engine
          </span>
          <p className="text-sm font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
            <Cpu size={14} />
            <span>Browser-based where supported</span>
          </p>
        </div>

        <div className="p-4 rounded-md bg-surface border border-border space-y-1">
          <span className="text-[11px] font-semibold text-muted uppercase tracking-wider">
            Privacy Guarantee
          </span>
          <p className="text-sm font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1.5">
            <ShieldCheck size={14} />
            <span>Review tool data-flow notes</span>
          </p>
        </div>
      </div>

      {/* 5. Tool-specific FAQs: answers are grounded in this tool's SEO record. */}
      {(() => {
        const faqItems = [
          {
            question: `What does ${tool.name} do?`,
            answer: seo.whatItDoes,
          },
          {
            question: `What file types does ${tool.name} accept and create?`,
            answer: `Supported input: ${seo.inputFormat}. Generated output: ${seo.outputFormat}.`,
          },
          {
            question: `How do I use ${tool.name}?`,
            answer: seo.howToSteps.map((step, index) => `Step ${index + 1}: ${step}`).join(' '),
          },
          {
            question: `What are the limitations of ${tool.name}?`,
            answer: seo.limitations.join(' '),
          },
          {
            question: `Is ${tool.name} free, and are there daily limits?`,
            answer: `DocuNexa offers a free, ad-supported tier, with a separate daily run allowance for each tool based on its workload. Allowances reset at 00:00 UTC. Paid Standard and Pro plans provide higher per-tool allowances and an ad-free workspace. The current allowance for this tool is shown above its workspace when available. ${tool.category === 'intelligence' ? 'PDF Intelligence workspaces currently require Pro or Admin test access.' : ''} See the pricing page for current plan details.`,
          },
          {
            question: `Can I use ${tool.name} completely offline?`,
            answer: `Do not assume the entire workflow is offline. Supported document transformations may run in your browser, but sign-in, entitlement checks, daily-usage accounting, first-use OCR or model downloads, and some provider or account services can require an internet connection. Keep the network available where the tool requests account or usage verification, and review any tool-specific data-flow notices before processing sensitive files.`,
          },
        ];
        const faqJsonLd = {
          '@context': 'https://schema.org',
          '@type': 'FAQPage',
          mainEntity: faqItems.map((item) => ({
            '@type': 'Question',
            name: item.question,
            acceptedAnswer: {
              '@type': 'Answer',
              text: item.answer,
            },
          })),
        };

        return (
          <div className="space-y-6 pt-4">
            <script
              type="application/ld+json"
              dangerouslySetInnerHTML={{ __html: JSON.stringify(faqJsonLd) }}
            />
            <div className="flex items-center gap-2.5 text-brand">
              <HelpCircle size={20} className="shrink-0" />
              <h3 className="font-bold text-xl text-ink">
                Frequently Asked Questions about {tool.name}
              </h3>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {faqItems.map((item, index) => (
                <details
                  key={item.question}
                  open={index === 0}
                  className="p-5 rounded-md bg-surface border border-border space-y-2"
                >
                  <summary className="font-bold text-sm text-ink cursor-pointer">
                    {item.question}
                  </summary>
                  <p className="pt-2 text-xs sm:text-sm text-muted leading-relaxed">
                    {item.answer}
                  </p>
                </details>
              ))}
            </div>
          </div>
        );
      })()}
    </section>
  );
};
