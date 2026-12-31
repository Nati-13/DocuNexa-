'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Activity, AlertTriangle, BookOpen, CheckCircle2, ChevronDown, Database,
  Download, Search, ShieldAlert, Wrench, ExternalLink,
} from 'lucide-react';
import type {
  OwnerErrorGuide, OwnerOperationsSection, OwnerToolDiagnostic,
} from '@/lib/admin/ownerOperationsManual';

interface OwnerOperationsManualProps {
  sections: OwnerOperationsSection[];
  errors: OwnerErrorGuide[];
  tools: OwnerToolDiagnostic[];
  revision: string;
}

export function OwnerOperationsManual({ sections, errors, tools, revision }: OwnerOperationsManualProps) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('all');
  const [errorQuery, setErrorQuery] = useState('');

  const categories = useMemo(() => {
    const values = new Map<string, string>();
    tools.forEach((tool) => values.set(tool.categoryId, tool.categoryName));
    return Array.from(values.entries()).map(([id, name]) => ({ id, name }));
  }, [tools]);

  const filteredTools = useMemo(() => {
    const term = query.trim().toLowerCase();
    return tools.filter((tool) => {
      const categoryMatch = category === 'all' || tool.categoryId === category;
      const text = [
        tool.name, tool.slug, tool.categoryName, tool.whatItDoes, tool.inputFormat,
        tool.outputFormat, tool.access, tool.categoryCaution,
        ...tool.capabilities, ...tool.limitations, ...tool.diagnosticChecks,
      ].join(' ').toLowerCase();
      return categoryMatch && (!term || text.includes(term));
    });
  }, [category, query, tools]);

  const filteredErrors = useMemo(() => {
    const term = errorQuery.trim().toLowerCase();
    return errors.filter((item) => !term || [
      item.code, item.family, item.symptoms, ...item.investigate, ...item.safeResponse,
    ].join(' ').toLowerCase().includes(term));
  }, [errorQuery, errors]);

  return (
    <div className="space-y-7">
      <header className="rounded-2xl border border-border bg-surface p-6 shadow-subtle sm:p-8">
        <div className="flex flex-wrap items-center gap-2 text-xs font-bold uppercase tracking-wider text-brand">
          <ShieldAlert size={15} /> Private operations reference · Owner only
        </div>
        <h1 className="mt-3 text-2xl font-black tracking-tight text-ink sm:text-4xl">
          DocuNexa Operations & Recovery Manual
        </h1>
        <p className="mt-3 max-w-4xl text-sm leading-7 text-muted">
          Internal troubleshooting and incident runbook for failed pages, repeatedly failing tools,
          browser processing, authentication, payments, database, scheduled jobs, AI providers,
          security, deployments, and search visibility.
        </p>
        <div className="mt-5 flex flex-wrap gap-2 text-xs text-muted">
          <span className="rounded-full border border-border px-3 py-1">Revision {revision}</span>
          <span className="rounded-full border border-border px-3 py-1">{tools.length} published tools indexed</span>
          <span className="rounded-full border border-border px-3 py-1">{sections.length} runbook chapters</span>
          <span className="rounded-full border border-border px-3 py-1">{errors.length} known error-code guides</span>
        </div>
        <div className="mt-6 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950 dark:border-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
          <strong>Important:</strong> this is a diagnostic guide, not a live health report.
          Tool entries are generated from the registry/reference catalogue and do not mean that each
          tool has just passed an end-to-end test. Use current deployment logs, monitoring, and
          controlled tests to establish actual health. Never put secrets or customer document data here.
        </div>
        <div className="mt-6 flex flex-wrap gap-3 text-sm font-semibold">
          <a
            href="/admin/owner-manual/download-pdf"
            download
            className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2.5 text-brand-fg"
          >
            Download Owner Manual PDF
          </a>
          <Link href="/admin/monitoring" className="inline-flex items-center gap-2 rounded-md bg-brand px-4 py-2.5 text-brand-fg">
            <Activity size={15} /> Errors & Health
          </Link>
          <Link href="/admin/audit" className="inline-flex items-center gap-2 rounded-md border border-border px-4 py-2.5 text-ink">
            Audit Log <ExternalLink size={13} />
          </Link>
          <Link href="/admin/security" className="inline-flex items-center gap-2 rounded-md border border-border px-4 py-2.5 text-ink">
            Security & MFA <ExternalLink size={13} />
          </Link>
          <Link href="/admin/tools" className="inline-flex items-center gap-2 rounded-md border border-border px-4 py-2.5 text-ink">
            Tool Access <ExternalLink size={13} />
          </Link>
          <a href="/api/admin/owner-manual/download-pdf" className="inline-flex items-center gap-2 rounded-md border border-border px-4 py-2.5 text-ink" rel="nofollow">
            <Download size={15} /> Download private PDF
          </a>
        </div>
      </header>

      <section className="rounded-xl border border-border bg-surface p-5 sm:p-7">
        <div className="flex items-center gap-2">
          <Activity size={19} className="text-brand" />
          <h2 className="text-xl font-bold text-ink">Live monitoring: what it really checks</h2>
        </div>
        <p className="mt-3 text-sm leading-7 text-muted">
          The existing Errors & Health page requests a fresh Admin API/database check while an
          authorized administrator has the page open. It probes a profiles read, writes and reads
          the admin-console heartbeat, and lists up to 100 recent system_error_events. It is not an
          always-on worker and does not prove that every public page, tool, payment provider, mail
          service, AI provider, or cron job is healthy.
        </p>
        <div className="mt-4 grid gap-3 md:grid-cols-3">
          <div className="rounded-lg border border-border bg-paper p-4">
            <Database size={17} className="text-brand" />
            <h3 className="mt-2 text-sm font-bold text-ink">Heartbeat / database</h3>
            <p className="mt-1 text-xs leading-6 text-muted">Healthy means the current probe and heartbeat write/read succeeded. A failed write must not be interpreted as a fresh successful sample.</p>
          </div>
          <div className="rounded-lg border border-border bg-paper p-4">
            <AlertTriangle size={17} className="text-brand" />
            <h3 className="mt-2 text-sm font-bold text-ink">Error events</h3>
            <p className="mt-1 text-xs leading-6 text-muted">Grouped by fingerprint and code. Inspect source, severity, route, request ID, environment, occurrence count, and last-seen time.</p>
          </div>
          <div className="rounded-lg border border-border bg-paper p-4">
            <ShieldAlert size={17} className="text-brand" />
            <h3 className="mt-2 text-sm font-bold text-ink">Sanitization limits</h3>
            <p className="mt-1 text-xs leading-6 text-muted">The tracker redacts emails, bearer tokens, common keys and JWT-like tokens; it intentionally does not store full stacks or request/document bodies.</p>
          </div>
        </div>
        <p className="mt-4 text-xs leading-6 text-muted">
          An empty event list means no rows were returned by that query, not that every service is healthy.
          If the monitoring API fails, health/error counts are unknown—not zero.
        </p>
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-bold text-ink">Runbook chapters</h2>
          <p className="mt-1 text-sm text-muted">Expand a chapter and follow its checks before making a change.</p>
        </div>
        <div className="space-y-3">
          {sections.map((section) => (
            <details key={section.id} id={section.id} className="group rounded-xl border border-border bg-surface p-4 sm:p-5">
              <summary className="flex cursor-pointer list-none items-start justify-between gap-3">
                <span>
                  <span className="block text-base font-bold text-ink">{section.title}</span>
                  <span className="mt-1 block text-sm leading-6 text-muted">{section.summary}</span>
                </span>
                <ChevronDown size={18} className="mt-1 shrink-0 text-muted transition-transform group-open:rotate-180" />
              </summary>
              <div className="mt-4 grid gap-5 border-t border-border pt-4 lg:grid-cols-2">
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-bold text-ink"><Search size={14} /> Investigation checklist</h3>
                  <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-6 text-ink/90">
                    {section.checks.map((item, index) => <li key={index}>{item}</li>)}
                  </ol>
                </div>
                <div>
                  <h3 className="flex items-center gap-2 text-sm font-bold text-ink"><CheckCircle2 size={14} /> Safe response</h3>
                  <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-ink/90">
                    {section.actions.map((item, index) => <li key={index}>{item}</li>)}
                  </ul>
                  {section.links?.length ? (
                    <div className="mt-4 flex flex-wrap gap-x-4 gap-y-2 border-t border-border pt-3 text-sm font-semibold">
                      {section.links.map((link) => <Link key={link.href} href={link.href} className="text-brand underline-offset-4 hover:underline">{link.label} ↗</Link>)}
                    </div>
                  ) : null}
                </div>
              </div>
            </details>
          ))}
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-ink">Known application error-code guide</h2>
            <p className="mt-1 text-sm text-muted">These are confirmed codes in the current Admin authorization/monitoring implementation. Other codes can exist; search the runtime event and relevant route source.</p>
          </div>
          <span className="text-xs text-muted">{filteredErrors.length} of {errors.length} codes</span>
        </div>
        <label className="block">
          <span className="mb-1.5 block text-xs font-semibold text-muted">Search error code or symptom</span>
          <input value={errorQuery} onChange={(event) => setErrorQuery(event.target.value)} type="search" placeholder="e.g. ADMIN_MONITORING_READ_FAILED" className="w-full rounded-md border border-border bg-surface px-3 py-2.5 text-sm text-ink outline-none focus:ring-2 focus:ring-brand" />
        </label>
        <div className="space-y-3">
          {filteredErrors.map((item) => (
            <details key={item.code} className="rounded-xl border border-border bg-surface p-4">
              <summary className="flex cursor-pointer flex-wrap items-center gap-2">
                <code className="font-mono text-xs font-bold text-ink">{item.code}</code>
                <span className="rounded border border-border px-2 py-0.5 text-[10px] font-bold uppercase text-muted">{item.severity}</span>
                <span className="text-xs text-muted">{item.family}</span>
              </summary>
              <p className="mt-3 text-sm leading-6 text-muted">{item.symptoms}</p>
              <h3 className="mt-3 text-xs font-bold uppercase tracking-wide text-ink">Investigate</h3>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6 text-ink/90">{item.investigate.map((step, index) => <li key={index}>{step}</li>)}</ul>
              <h3 className="mt-3 text-xs font-bold uppercase tracking-wide text-ink">Safe response</h3>
              <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6 text-ink/90">{item.safeResponse.map((step, index) => <li key={index}>{step}</li>)}</ul>
            </details>
          ))}
          {filteredErrors.length === 0 ? <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted">No known error code matches. Search the current error text or route in runtime logs.</p> : null}
        </div>
      </section>

      <section className="space-y-4">
        <div>
          <h2 className="text-xl font-bold text-ink">Tool-by-tool failure diagnostics</h2>
          <p className="mt-1 text-sm leading-6 text-muted">
            Every published tool is indexed by its real route, category, access note, input/output reference,
            daily allowance, current status label, limitations and category-specific diagnostic checks.
            The latest user-facing tool page and current runtime logs remain authoritative.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-muted">Search by tool, slug, format, limitation, or failure symptom</span>
            <input value={query} onChange={(event) => setQuery(event.target.value)} type="search" placeholder="Search tools and error symptoms..." className="w-full rounded-md border border-border bg-surface px-3 py-2.5 text-sm text-ink outline-none focus:ring-2 focus:ring-brand" />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-xs font-semibold text-muted">Filter category</span>
            <select value={category} onChange={(event) => setCategory(event.target.value)} className="w-full rounded-md border border-border bg-surface px-3 py-2.5 text-sm text-ink outline-none focus:ring-2 focus:ring-brand">
              <option value="all">All categories</option>
              {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
        </div>
        <div className="flex items-center justify-between text-xs text-muted">
          <span>{filteredTools.length} of {tools.length} tools</span>
          <Link href="/tools" className="font-semibold text-brand hover:underline">Open public directory ↗</Link>
        </div>
        <div className="space-y-3">
          {filteredTools.map((tool) => (
            <details key={tool.slug} className="rounded-xl border border-border bg-surface p-4 sm:p-5">
              <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-3">
                <span>
                  <span className="block text-base font-bold text-ink">{tool.name}</span>
                  <span className="mt-1 block font-mono text-xs text-muted">/tools/{tool.slug} · {tool.categoryName}</span>
                </span>
                <span className="flex flex-wrap gap-2 text-[10px] font-bold uppercase">
                  <span className="rounded border border-border px-2 py-1 text-muted">{tool.status}</span>
                  <span className="rounded border border-border px-2 py-1 text-muted">{tool.workload}</span>
                </span>
              </summary>
              <div className="mt-4 border-t border-border pt-4">
                <p className="text-sm leading-6 text-ink/90">{tool.whatItDoes}</p>
                <dl className="mt-3 grid gap-x-4 gap-y-2 text-xs sm:grid-cols-[135px_minmax(0,1fr)]">
                  <dt className="font-bold text-ink">Access</dt><dd className="text-muted">{tool.access}</dd>
                  <dt className="font-bold text-ink">Input</dt><dd className="text-muted">{tool.inputFormat}</dd>
                  <dt className="font-bold text-ink">Output</dt><dd className="text-muted">{tool.outputFormat}</dd>
                  <dt className="font-bold text-ink">Quota / day</dt><dd className="text-muted">Free {tool.quotas.free} · Standard {tool.quotas.standard} · Pro {tool.quotas.pro} · Lifetime {tool.quotas.lifetime}; per tool, resets 00:00 UTC.</dd>
                </dl>
                <div className="mt-4 grid gap-4 lg:grid-cols-2">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-ink">Owner diagnostic checks</h3>
                    <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-sm leading-6 text-ink/90">{tool.diagnosticChecks.map((item, index) => <li key={index}>{item}</li>)}</ol>
                  </div>
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wide text-ink">Verified limitations and cautions</h3>
                    <p className="mt-2 text-sm leading-6 text-muted">{tool.categoryCaution}</p>
                    <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm leading-6 text-ink/90">{tool.limitations.map((item, index) => <li key={index}>{item}</li>)}</ul>
                    <Link href={tool.route} className="mt-3 inline-flex items-center gap-1 text-sm font-semibold text-brand hover:underline">Open tool page <ExternalLink size={13} /></Link>
                  </div>
                </div>
              </div>
            </details>
          ))}
          {filteredTools.length === 0 ? <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted">No published tools match the current search.</p> : null}
        </div>
      </section>

      <footer className="rounded-xl border border-border bg-paper p-5 text-xs leading-6 text-muted">
        <div className="flex items-center gap-2 font-semibold text-ink"><BookOpen size={14} /> Owner operations reference · revision {revision}</div>
        <p className="mt-2">This manual is private operational guidance. It is not a credential store, a live incident feed, or an authorization bypass. If implementation, policy, and this text disagree, verify current server-side code, current configuration metadata, migration state, and runtime evidence before acting. Update this runbook when a confirmed incident reveals a missing diagnostic step.</p>
      </footer>
    </div>
  );
}
