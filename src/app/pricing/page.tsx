import type { Metadata } from 'next';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  CircleDollarSign,
  Clock3,
  Info,
  LockKeyhole,
  ShieldCheck,
  X,
} from 'lucide-react';
import { PLAN_CATALOG } from '@/lib/planCatalog';
import { DAILY_TOOL_RUN_LIMITS } from '@/lib/tools/toolUsagePolicy';

export const metadata: Metadata = {
  title: 'Pricing & Usage Limits',
  description:
    'Compare DocuNexa subscription prices, daily per-tool processing allowances, billing periods, and plan access.',
  alternates: {
    canonical: 'https://docunexa.pro.et/pricing',
  },
};

const plans = [
  { plan: PLAN_CATALOG.free, quotaTier: 'free' as const, availability: 'Available' },
  { plan: PLAN_CATALOG.weekly, quotaTier: 'standard' as const, availability: 'Available' },
  { plan: PLAN_CATALOG.weekly_pro, quotaTier: 'pro' as const, availability: 'Available' },
  { plan: PLAN_CATALOG.monthly, quotaTier: 'standard' as const, availability: 'Available' },
  { plan: PLAN_CATALOG.monthly_pro, quotaTier: 'pro' as const, availability: 'Available' },
  { plan: PLAN_CATALOG.yearly, quotaTier: 'standard' as const, availability: 'Provisional price' },
  { plan: PLAN_CATALOG.yearly_pro, quotaTier: 'pro' as const, availability: 'Provisional price' },
  { plan: PLAN_CATALOG.ad_free, quotaTier: 'lifetime' as const, availability: 'Existing accounts only' },
];

const quotaColumns = [
  { key: 'light', label: 'Light text' },
  { key: 'standard', label: 'Standard PDF' },
  { key: 'conversion', label: 'Conversions' },
  { key: 'heavy', label: 'Resource-intensive' },
] as const;

export default function PricingPage() {
  return (
    <main className="flex-1 w-full">
      <section className="relative overflow-hidden border-b border-border bg-surface">
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-br from-brand/10 via-transparent to-transparent" />
        <div className="relative max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-brand/20 bg-brand/10 px-3 py-1 text-xs font-semibold text-brand">
              <CircleDollarSign size={14} />
              Clear plans. Clear limits.
            </div>
            <h1 className="mt-5 text-4xl sm:text-5xl font-serif font-bold tracking-tight text-ink">
              The right tools, with no pricing surprises.
            </h1>
            <p className="mt-5 max-w-2xl text-base sm:text-lg leading-relaxed text-muted">
              Compare plan prices, daily processing allowances, and included access before you subscribe.
              All prices are shown in US dollars (USD).
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/choose-plan"
                className="inline-flex items-center gap-2 rounded-md bg-brand px-5 py-3 text-sm font-semibold text-brand-fg transition-colors hover:bg-brand/90"
              >
                Choose a plan <ArrowRight size={16} />
              </Link>
              <Link
                href="#usage-limits"
                className="inline-flex items-center rounded-md border border-border bg-paper px-5 py-3 text-sm font-semibold text-ink transition-colors hover:border-brand/40"
              >
                Compare daily limits
              </Link>
            </div>
            <div className="mt-9 grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border bg-paper/80 p-4">
                <p className="text-sm font-semibold text-ink">Per-tool allowances</p>
                <p className="mt-1 text-xs leading-relaxed text-muted">Each tool has its own daily run limit.</p>
              </div>
              <div className="rounded-lg border border-border bg-paper/80 p-4">
                <p className="text-sm font-semibold text-ink">Manual renewal</p>
                <p className="mt-1 text-xs leading-relaxed text-muted">Subscriptions do not automatically renew.</p>
              </div>
              <div className="rounded-lg border border-border bg-paper/80 p-4">
                <p className="text-sm font-semibold text-ink">USD pricing</p>
                <p className="mt-1 text-xs leading-relaxed text-muted">Check the final checkout amount before paying.</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-16">
        <section aria-labelledby="subscription-prices">
          <div className="max-w-3xl mb-6">
            <p className="text-xs font-bold uppercase tracking-wider text-brand">Subscription plans</p>
            <h2 id="subscription-prices" className="mt-2 text-2xl sm:text-3xl font-serif font-bold text-ink">
              Compare prices and access
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              Paid subscriptions are ad-free. Pro plans include Pro-tier allowances and early access to eligible beta features.
              The Yearly prices are provisional and are clearly marked below.
            </p>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {plans.map(({ plan, availability, quotaTier }) => {
              const limits = DAILY_TOOL_RUN_LIMITS[quotaTier];
              const isGrandfathered = plan.id === 'ad_free';

              return (
                <article
                  key={plan.id}
                  className={`flex h-full flex-col rounded-xl border bg-surface p-5 shadow-sm ${
                    plan.popular ? 'border-brand ring-1 ring-brand/20' : 'border-border'
                  }`}
                >
                  <div className="flex min-h-7 flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold text-ink">{plan.name}</h3>
                    {plan.badge && (
                      <span className="inline-flex rounded-full border border-brand/20 bg-brand/10 px-2 py-1 text-[10px] font-bold text-brand">
                        {plan.badge}
                      </span>
                    )}
                  </div>
                  <div className="mt-5">
                    <p className="text-3xl font-bold tracking-tight text-ink tabular-nums">{plan.formattedPrice}</p>
                    <p className="mt-1 text-xs text-muted">{plan.periodLabel}</p>
                  </div>
                  <p className="mt-4 text-xs font-medium text-muted">{availability}</p>
                  <div className="mt-4 flex flex-wrap gap-2">
                    <span className="rounded-full bg-paper px-2.5 py-1 text-xs text-muted">
                      {plan.isAdFree ? 'Ad-free' : 'Ad-supported'}
                    </span>
                    <span className="rounded-full bg-paper px-2.5 py-1 text-xs text-muted">
                      {plan.isPro ? 'Pro tier' : 'Standard tier'}
                    </span>
                  </div>
                  <ul className="mt-5 flex-1 space-y-2 text-sm text-muted">
                    <li className="flex items-start gap-2">
                      <Check size={15} className="mt-0.5 shrink-0 text-brand" />
                      {plan.isPro ? 'Early access to eligible beta features' : 'Access to published public tools'}
                    </li>
                    <li className="flex items-start gap-2">
                      <Check size={15} className="mt-0.5 shrink-0 text-brand" />
                      {limits.light} light runs per tool per day
                    </li>
                    <li className="flex items-start gap-2">
                      <Check size={15} className="mt-0.5 shrink-0 text-brand" />
                      {limits.standard} standard PDF runs per tool per day
                    </li>
                  </ul>
                  {isGrandfathered ? (
                    <p className="mt-6 rounded-md bg-paper px-3 py-2 text-center text-xs font-semibold text-muted">
                      Reserved for existing eligible accounts
                    </p>
                  ) : (
                    <Link
                      href="/choose-plan"
                      className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-md border border-border bg-paper px-4 py-2.5 text-sm font-semibold text-ink transition-colors hover:border-brand/40 hover:text-brand"
                    >
                      {plan.id === 'free' ? 'Continue with Free' : 'Select this plan'}
                      <ArrowRight size={15} />
                    </Link>
                  )}
                </article>
              );
            })}
          </div>

          <div className="mt-6 hidden overflow-x-auto rounded-xl border border-border bg-surface md:block">
            <table className="w-full min-w-[900px] border-collapse text-left text-sm">
              <caption className="sr-only">Detailed comparison of DocuNexa prices, billing periods and access</caption>
              <thead className="bg-paper text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-4 py-4 font-semibold">Plan</th>
                  <th scope="col" className="px-4 py-4 font-semibold">Price (USD)</th>
                  <th scope="col" className="px-4 py-4 font-semibold">Term</th>
                  <th scope="col" className="px-4 py-4 font-semibold">Advertising</th>
                  <th scope="col" className="px-4 py-4 font-semibold">Pro features</th>
                  <th scope="col" className="px-4 py-4 font-semibold">PDF Intelligence</th>
                  <th scope="col" className="px-4 py-4 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {plans.map(({ plan, availability }) => (
                  <tr key={plan.id} className="align-top">
                    <th scope="row" className="px-4 py-4 font-semibold text-ink whitespace-nowrap">{plan.name}</th>
                    <td className="px-4 py-4 font-semibold tabular-nums text-ink whitespace-nowrap">{plan.formattedPrice}</td>
                    <td className="px-4 py-4 text-muted whitespace-nowrap">{plan.periodLabel}</td>
                    <td className="px-4 py-4">
                      {plan.isAdFree ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300"><Check size={14} /> Ad-free</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-muted"><X size={14} /> Ads shown</span>
                      )}
                    </td>
                    <td className="px-4 py-4 text-muted">{plan.isPro ? 'Included' : 'Not included'}</td>
                    <td className="px-4 py-4 text-muted">{plan.isPro ? 'Pro / Admin policy' : 'Pro / Admin only'}</td>
                    <td className="px-4 py-4 text-muted">{availability}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 flex items-start gap-3 rounded-lg border border-border bg-paper p-4 text-sm text-muted">
            <Info size={18} className="mt-0.5 shrink-0 text-brand" />
            <p>
              Lifetime Ad-Free is a grandfathered entitlement for existing eligible accounts and is not available for new purchase.
              The $27 Yearly and $54 Yearly Pro prices are provisional; the final amount shown at checkout takes precedence.
              PDF Intelligence access is restricted to Pro subscribers and Admins by policy; its hosted AI functions are currently paused.
            </p>
          </div>
        </section>

        <section id="usage-limits" aria-labelledby="usage-limits-title" className="scroll-mt-24">
          <div className="max-w-3xl mb-6">
            <p className="text-xs font-bold uppercase tracking-wider text-brand">Processing allowance</p>
            <h2 id="usage-limits-title" className="mt-2 text-2xl sm:text-3xl font-serif font-bold text-ink">
              Daily limits for each tool
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              These are run-start limits, not a shared pool. Every published tool has its own daily allowance based on its workload class.
              Allowances reset at 00:00 UTC.
            </p>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border bg-surface">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <caption className="sr-only">Per-tool daily run limits by subscription tier and workload class</caption>
              <thead className="bg-paper text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-4 py-4 font-semibold">Plan tier</th>
                  {quotaColumns.map((column) => (
                    <th scope="col" key={column.key} className="px-4 py-4 font-semibold">{column.label}</th>
                  ))}
                  <th scope="col" className="px-4 py-4 font-semibold">Reset</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {([
                  { id: 'Free', tier: 'free' },
                  { id: 'Standard (Weekly / Monthly / Yearly)', tier: 'standard' },
                  { id: 'Pro (Weekly / Monthly / Yearly)', tier: 'pro' },
                  { id: 'Lifetime Ad-Free', tier: 'lifetime' },
                ] as const).map(({ id, tier }) => (
                  <tr key={tier}>
                    <th scope="row" className="px-4 py-4 font-semibold text-ink">{id}</th>
                    {quotaColumns.map((column) => (
                      <td key={column.key} className="px-4 py-4 tabular-nums text-ink">
                        {DAILY_TOOL_RUN_LIMITS[tier][column.key]} runs / tool / day
                      </td>
                    ))}
                    <td className="px-4 py-4 whitespace-nowrap text-muted">00:00 UTC</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-border bg-paper p-5">
              <h3 className="font-semibold text-ink">How per-tool limits work</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Each tool tracks its own daily allowance. For example, a Free account can start up to 15 runs per day in each light-text tool
                and up to 1 run per day in each resource-intensive tool. Using one tool does not reduce another tool&apos;s allowance.
              </p>
            </div>
            <div className="rounded-lg border border-border bg-paper p-5">
              <h3 className="font-semibold text-ink">What counts as a run?</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                A run is a request to start processing with a tool. Repeated requests can use additional runs.
                A daily allowance is not a promise of unlimited file size, processing time, or successful completion.
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="billing-notes">
          <div className="max-w-3xl mb-6">
            <p className="text-xs font-bold uppercase tracking-wider text-brand">Billing details</p>
            <h2 id="billing-notes" className="mt-2 text-2xl sm:text-3xl font-serif font-bold text-ink">
              Know how your subscription works
            </h2>
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <div className="rounded-lg border border-border bg-surface p-5">
              <ShieldCheck size={20} className="text-brand" />
              <h3 className="mt-3 font-semibold text-ink">Manual renewal</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Subscriptions do not automatically rebill. Renew manually when you are ready to continue.
              </p>
            </div>
            <div className="rounded-lg border border-border bg-surface p-5">
              <Clock3 size={20} className="text-brand" />
              <h3 className="mt-3 font-semibold text-ink">Access duration</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Weekly access lasts 7 days, monthly access 30 days, and yearly access 365 days from activation.
              </p>
            </div>
            <div className="rounded-lg border border-border bg-surface p-5">
              <LockKeyhole size={20} className="text-brand" />
              <h3 className="mt-3 font-semibold text-ink">Checkout and discounts</h3>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Available payment methods and accepted networks appear during checkout. Valid coupons are applied before you confirm the final amount.
              </p>
            </div>
          </div>
        </section>

        <section className="rounded-xl border border-brand/20 bg-brand/5 p-6 sm:p-8 flex flex-col md:flex-row md:items-center md:justify-between gap-5">
          <div>
            <h2 className="text-xl sm:text-2xl font-serif font-bold text-ink">Ready to choose your plan?</h2>
            <p className="mt-2 text-sm text-muted">Review your options and continue to the plan selection page.</p>
          </div>
          <Link
            href="/choose-plan"
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-md bg-brand px-5 py-3 text-sm font-semibold text-brand-fg transition-colors hover:bg-brand/90"
          >
            View and choose plans <ArrowRight size={16} />
          </Link>
        </section>
      </div>
    </main>
  );
}
