'use client';

import Link from 'next/link';
import { useMemo, useState } from 'react';
import type { ManualChapter, ManualFaq, ManualToolEntry } from '@/lib/manual/manualContent';

interface ManualClientProps {
  chapters: ManualChapter[];
  faq: ManualFaq[];
  tools: ManualToolEntry[];
  revision: string;
}

const tierLabels: Array<{ key: keyof ManualToolEntry['quotas']; label: string }> = [
  { key: 'free', label: 'Free' },
  { key: 'standard', label: 'Standard' },
  { key: 'pro', label: 'Pro' },
  { key: 'lifetime', label: 'Lifetime' },
];
const printStyles = '@media print { .manual-screen-only{display:none!important} .manual-print-card{break-inside:avoid;box-shadow:none!important} .manual-print-details{display:block!important} .manual-print-details>summary{display:none!important} .manual-print-details>div{display:block!important}.manual-print-details:not([open])>div{display:block!important} a{color:inherit!important;text-decoration:none!important} main{background:white!important} }';

export function ManualClient({ chapters, faq, tools, revision }: ManualClientProps) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('all');

  const categories = useMemo(() => {
    const seen = new Map<string, string>();
    tools.forEach((tool) => seen.set(tool.categoryId, tool.categoryName));
    return Array.from(seen, ([id, name]) => ({ id, name }));
  }, [tools]);

  const filteredTools = useMemo(() => {
    const query = search.trim().toLowerCase();
    return tools.filter((tool) => {
      const matchesCategory = category === 'all' || tool.categoryId === category;
      const haystack = [
        tool.name, tool.categoryName, tool.whatItDoes, tool.inputFormat, tool.outputFormat,
        ...tool.capabilities, ...tool.limitations, ...tool.keywords,
      ].join(' ').toLowerCase();
      return matchesCategory && (!query || haystack.includes(query));
    });
  }, [category, search, tools]);

  return (
    <main className="min-h-screen bg-paper text-ink">
      <style>{printStyles}</style>
      <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 lg:px-8">
        <header className="rounded-2xl border border-border bg-surface p-6 shadow-subtle sm:p-8">
          <nav aria-label="Breadcrumb" className="mb-4 text-xs text-muted">
            <Link href="/" className="hover:text-ink">Home</Link>
            <span aria-hidden="true" className="px-2">/</span>
            <span aria-current="page">User Manual</span>
          </nav>
          <div className="text-xs font-bold uppercase tracking-[0.16em] text-brand">Customer help and reference</div>
          <h1 className="mt-2 text-3xl font-black tracking-tight sm:text-5xl">DocuNexa User Manual</h1>
          <p className="mt-4 max-w-3xl text-sm leading-7 text-muted sm:text-base">
            A practical guide to the public PDF and document tools, plans, account access,
            privacy, support, troubleshooting, and safe recovery steps.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-3 text-xs text-muted">
            <span className="rounded-full border border-border px-3 py-1">Revision {revision}</span>
            <span className="rounded-full border border-border px-3 py-1">{tools.length} public tools</span>
            <span className="rounded-full border border-border px-3 py-1">{categories.length} categories</span>
          </div>
          <div className="manual-screen-only mt-6 flex flex-wrap gap-3">
            <a href="/manual/download-pdf" className="inline-flex items-center rounded-md border border-border px-4 py-2.5 text-sm font-semibold text-ink hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
              Download PDF
            </a>
            <a href="/manual/download" className="inline-flex items-center rounded-md bg-brand px-4 py-2.5 text-sm font-semibold text-brand-fg hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
              Download offline HTML
            </a>
            <button type="button" onClick={() => window.print()} className="rounded-md border border-border px-4 py-2.5 text-sm font-semibold text-ink hover:bg-paper focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand">
              Print manual
            </button>
            <Link href="/support" className="rounded-md border border-border px-4 py-2.5 text-sm font-semibold text-ink hover:bg-paper">Contact support</Link>
          </div>
        </header>

        <div className="mt-7 grid items-start gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
          <details className="manual-screen-only rounded-xl border border-border bg-surface p-4 lg:sticky lg:top-5 lg:block lg:max-h-[calc(100vh-2.5rem)] lg:overflow-y-auto" open>
            <summary className="cursor-pointer text-sm font-bold text-ink lg:hidden">Manual contents</summary>
            <div className="mt-3 lg:mt-0">
              <h2 className="mb-3 hidden text-sm font-bold text-ink lg:block">Contents</h2>
              <nav aria-label="Manual contents" className="space-y-1">
                {chapters.filter((chapter) => chapter.id !== 'tool-catalogue').map((chapter) => (
                  <a key={chapter.id} href={'#' + chapter.id} className="block rounded-md px-2 py-1.5 text-sm text-muted hover:bg-paper hover:text-ink">{chapter.title}</a>
                ))}
                <a href="#tool-catalogue" className="block rounded-md px-2 py-1.5 text-sm text-muted hover:bg-paper hover:text-ink">3. Public tool catalogue</a>
                <a href="#faq" className="block rounded-md px-2 py-1.5 text-sm text-muted hover:bg-paper hover:text-ink">Frequently asked questions</a>
              </nav>
              <div className="mt-4 border-t border-border pt-4">
                <p className="mb-2 text-xs font-bold uppercase tracking-wide text-muted">Tool categories</p>
                <nav aria-label="Tool categories" className="space-y-1">
                  {categories.map((item) => <a key={item.id} href={'#category-' + item.id} className="block rounded-md px-2 py-1.5 text-sm text-muted hover:bg-paper hover:text-ink">{item.name}</a>)}
                </nav>
              </div>
            </div>
          </details>

          <div className="min-w-0 space-y-5">
            {chapters.filter((chapter) => chapter.id !== 'tool-catalogue').map((chapter) => (
              <section key={chapter.id} id={chapter.id} className="scroll-mt-5 rounded-xl border border-border bg-surface p-5 shadow-subtle sm:p-7">
                <h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">{chapter.title}</h2>
                <p className="mt-3 text-sm leading-7 text-muted sm:text-base">{chapter.intro}</p>
                {chapter.paragraphs?.map((paragraph, index) => <p key={index} className="mt-3 text-sm leading-7 text-ink/85">{paragraph}</p>)}
                {chapter.steps?.length ? <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm leading-7 text-ink/90">{chapter.steps.map((step, index) => <li key={index}>{step}</li>)}</ol> : null}
                {chapter.bullets?.length ? <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-7 text-ink/90">{chapter.bullets.map((item, index) => <li key={index}>{item}</li>)}</ul> : null}
                {chapter.links?.length ? (
                  <div className="mt-5 flex flex-wrap gap-x-4 gap-y-2 border-t border-border pt-4 text-sm font-semibold">
                    {chapter.links.map((item) => <Link key={item.href} href={item.href} className="text-brand underline-offset-4 hover:underline">{item.label} ↗</Link>)}
                  </div>
                ) : null}
              </section>
            ))}

            <section id="tool-catalogue" className="scroll-mt-5 rounded-xl border border-border bg-surface p-5 shadow-subtle sm:p-7">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">3. Public tool catalogue</h2>
                  <p className="mt-2 max-w-3xl text-sm leading-7 text-muted">Generated from the current registry and reference records. Search by tool, task, feature, or format. Expand a tool for exact steps and limitations.</p>
                </div>
                <span className="rounded-full border border-border px-3 py-1 text-xs font-semibold text-muted">{filteredTools.length} of {tools.length} tools</span>
              </div>
              <div className="manual-screen-only mt-5 grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-muted">Search tools</span>
                  <input type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search tool, format, or task..." className="w-full rounded-md border border-border bg-paper px-3 py-2.5 text-sm text-ink outline-none focus:ring-2 focus:ring-brand" aria-label="Search the public tool catalogue" />
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-xs font-semibold text-muted">Filter category</span>
                  <select value={category} onChange={(event) => setCategory(event.target.value)} className="w-full rounded-md border border-border bg-paper px-3 py-2.5 text-sm text-ink outline-none focus:ring-2 focus:ring-brand">
                    <option value="all">All categories</option>
                    {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                </label>
              </div>

              {categories.map((item) => {
                const categoryTools = filteredTools.filter((tool) => tool.categoryId === item.id);
                if (categoryTools.length === 0) return null;
                return (
                  <section key={item.id} id={'category-' + item.id} className="mt-7 scroll-mt-5">
                    <h3 className="mb-3 border-b border-border pb-2 text-lg font-bold">{item.name}</h3>
                    <div className="space-y-3">
                      {categoryTools.map((tool) => (
                        <article key={tool.slug} className="manual-print-card rounded-lg border border-border bg-paper p-4 sm:p-5">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div>
                              <h4 className="text-base font-bold"><Link href={'/tools/' + tool.slug} className="underline decoration-brand/40 underline-offset-4 hover:text-brand">{tool.name}</Link></h4>
                              <p className="mt-2 text-sm leading-6 text-muted">{tool.whatItDoes}</p>
                            </div>
                            <span className={'rounded-full px-2.5 py-1 text-[11px] font-bold ' + (tool.status === 'Beta' ? 'bg-amber-100 text-amber-900 dark:bg-amber-950 dark:text-amber-200' : 'bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200')}>{tool.status}{tool.badge ? ' · ' + tool.badge : ''}</span>
                          </div>
                          <dl className="mt-4 grid gap-x-5 gap-y-2 text-xs sm:grid-cols-[150px_minmax(0,1fr)]">
                            <dt className="font-bold text-ink">Input</dt><dd className="text-muted">{tool.inputFormat}</dd>
                            <dt className="font-bold text-ink">Output</dt><dd className="text-muted">{tool.outputFormat}</dd>
                            <dt className="font-bold text-ink">Access</dt><dd className="text-muted">{tool.access}</dd>
                            <dt className="font-bold text-ink">Workload</dt><dd className="text-muted">{tool.workload}</dd>
                            <dt className="font-bold text-ink">Daily allowance</dt>
                            <dd className="text-muted">{tierLabels.map((tier) => tier.label + ' ' + tool.quotas[tier.key] + '/day').join(' · ')} per tool; resets 00:00 UTC.</dd>
                          </dl>
                          <details className="manual-print-details mt-4 border-t border-border pt-3">
                            <summary className="manual-screen-only cursor-pointer text-sm font-semibold text-brand">Steps, capabilities, and limitations</summary>
                            <div className="mt-3 space-y-3">
                              <div><h5 className="text-xs font-bold uppercase tracking-wide text-muted">How to use</h5><ol className="mt-2 list-decimal space-y-1 pl-5 text-sm leading-6">{tool.howToSteps.map((step, index) => <li key={index}>{step}</li>)}</ol></div>
                              <div><h5 className="text-xs font-bold uppercase tracking-wide text-muted">Capabilities</h5><ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6">{tool.capabilities.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
                              <div><h5 className="text-xs font-bold uppercase tracking-wide text-muted">Limitations</h5><ul className="mt-2 list-disc space-y-1 pl-5 text-sm leading-6">{tool.limitations.map((item, index) => <li key={index}>{item}</li>)}</ul></div>
                            </div>
                          </details>
                        </article>
                      ))}
                    </div>
                  </section>
                );
              })}
              {filteredTools.length === 0 ? <p className="mt-6 rounded-md border border-dashed border-border p-5 text-sm text-muted">No tools match this search. Try another term or select All categories.</p> : null}
            </section>

            <section id="faq" className="scroll-mt-5 rounded-xl border border-border bg-surface p-5 shadow-subtle sm:p-7">
              <h2 className="text-xl font-extrabold tracking-tight sm:text-2xl">Frequently asked questions</h2>
              <div className="mt-4 divide-y divide-border">
                {faq.map((item) => <details key={item.question} className="py-4"><summary className="cursor-pointer text-sm font-bold">{item.question}</summary><p className="mt-3 text-sm leading-7 text-muted">{item.answer}</p></details>)}
              </div>
            </section>

            <section className="rounded-xl border border-border bg-surface p-5 text-sm text-muted sm:p-7">
              <h2 className="font-bold text-ink">Revision and source links</h2>
              <p className="mt-2 leading-7">This manual is generated from the current public tool registry, SEO/tool reference records, and daily usage policy. It is customer guidance, not a live service-status feed or a substitute for current notices on individual tool pages.</p>
              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 font-semibold">
                <Link href="/terms-of-service" className="text-brand hover:underline">Terms</Link>
                <Link href="/privacy-policy" className="text-brand hover:underline">Privacy</Link>
                <Link href="/payment-policy" className="text-brand hover:underline">Payments</Link>
                <Link href="/refund-policy" className="text-brand hover:underline">Refunds</Link>
                <Link href="/accessibility" className="text-brand hover:underline">Accessibility</Link>
              </div>
              <p className="mt-4 text-xs">DocuNexa User Manual · Revision {revision} · https://docunexa.pro.et/manual</p>
            </section>
          </div>
        </div>
      </div>
    </main>
  );
}
