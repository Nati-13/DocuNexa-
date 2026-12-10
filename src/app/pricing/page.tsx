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
  Sparkles,
  X,
} from 'lucide-react';
import { PLAN_CATALOG } from '@/lib/planCatalog';
import { DAILY_TOOL_RUN_LIMITS } from '@/lib/tools/toolUsagePolicy';

export const metadata: Metadata = {
  title: 'Pricing & Usage Limits',
  description:
    'Compare DocuNexa subscription prices, per-tool daily processing limits, Pro access, and the current AI token and pricing status.',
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

const aiRows = [
  { name: 'Free', quota: 'Not published', access: 'AI is currently paused' },
  { name: 'Standard subscriptions', quota: 'Not published', access: 'AI is currently paused' },
  { name: 'Pro subscriptions', quota: 'Not published', access: 'AI is currently paused' },
  { name: 'Grandfathered Lifetime', quota: 'Not published', access: 'AI is currently paused' },
  { name: 'Admin', quota: 'Separately controlled', access: 'AI is currently paused' },
];

export default function PricingPage() {
  return (
    <main className="flex-1 w-full">
      <section className="relative overflow-hidden border-b border-border bg-surface">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 sm:py-20">
          <div className="max-w-3xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-brand/20 bg-brand/10 px-3 py-1 text-xs font-semibold text-brand">
              <CircleDollarSign size={14} />
              Transparent pricing & usage
            </div>
            <h1 className="mt-5 text-4xl sm:text-5xl font-serif font-bold tracking-tight text-ink">
              Know what you get. Know what you use.
            </h1>
            <p className="mt-5 max-w-2xl text-base sm:text-lg leading-relaxed text-muted">
              Compare subscription prices, daily processing allowances, Pro access, and AI token status before choosing a plan.
              Subscription prices are in US dollars.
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
                View usage limits
              </Link>
            </div>
          </div>
        </div>
      </section>

      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-12 sm:py-16 space-y-16">
        <section aria-labelledby="subscription-prices">
          <div className="max-w-3xl mb-6">
            <p className="text-xs font-bold uppercase tracking-wider text-brand">Subscription plans</p>
            <h2 id="subscription-prices" className="mt-2 text-2xl sm:text-3xl font-serif font-bold text-ink">
              Prices and included access
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              Paid plans remove advertising. Pro plans add early access to eligible beta features.
              Annual prices are still marked provisional in the plan catalogue.
            </p>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border bg-surface">
            <table className="w-full min-w-[1040px] border-collapse text-left text-sm">
              <caption className="sr-only">DocuNexa plan prices, billing periods, access and purchase status</caption>
              <thead className="bg-paper text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-4 py-4 font-semibold">Plan</th>
                  <th scope="col" className="px-4 py-4 font-semibold">Price (USD)</th>
                  <th scope="col" className="px-4 py-4 font-semibold">Term</th>
                  <th scope="col" className="px-4 py-4 font-semibold">Ads</th>
                  <th scope="col" className="px-4 py-4 font-semibold">Pro access</th>
                  <th scope="col" className="px-4 py-4 font-semibold">PDF Intelligence</th>
                  <th scope="col" className="px-4 py-4 font-semibold">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {plans.map(({ plan, availability }) => (
                  <tr key={plan.id} className="align-top">
                    <th scope="row" className="px-4 py-4 font-semibold text-ink whitespace-nowrap">
                      <span>{plan.name}</span>
                      {plan.badge && (
                        <span className="ml-2 inline-flex rounded-full border border-brand/20 bg-brand/10 px-2 py-0.5 text-[10px] font-bold text-brand">
                          {plan.badge}
                        </span>
                      )}
                    </th>
                    <td className="px-4 py-4 font-semibold tabular-nums text-ink whitespace-nowrap">
                      {plan.formattedPrice}
                    </td>
                    <td className="px-4 py-4 text-muted whitespace-nowrap">{plan.periodLabel}</td>
                    <td className="px-4 py-4">
                      {plan.isAdFree ? (
                        <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300"><Check size={14} /> Ad-free</span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-muted"><X size={14} /> Ads shown</span>
                      )}
                    </td>
                    <td className="px-4 py-4 text-muted">{plan.isPro ? 'Included' : 'Not included'}</td>
                    <td className="px-4 py-4 text-muted">{plan.isPro ? 'Pro policy (AI paused)' : 'Pro/Admin only'}</td>
                    <td className="px-4 py-4 text-muted">{availability}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-3 text-xs leading-relaxed text-muted">
            Lifetime Ad-Free is a grandfathered entitlement for existing accounts and is not available for new purchase.
            The $27 Yearly and $54 Yearly Pro prices are provisional; review the final amount shown at checkout before paying.
          </p>
        </section>

        <section id="usage-limits" aria-labelledby="usage-limits-title" className="scroll-mt-24">
          <div className="max-w-3xl mb-6">
            <p className="text-xs font-bold uppercase tracking-wider text-brand">Processing allowance</p>
            <h2 id="usage-limits-title" className="mt-2 text-2xl sm:text-3xl font-serif font-bold text-ink">
              Daily limits for each tool
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              These are run-start limits, not a shared pool. Each published tool has its own daily allowance based on its workload class.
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

          <div className="mt-4 flex items-start gap-3 rounded-lg border border-border bg-paper p-4 text-sm text-muted">
            <Info size={18} className="mt-0.5 shrink-0 text-brand" />
            <p>
              Example: a Free account can start up to 15 runs per day in each light-text tool, and up to 1 run per day in each resource-intensive tool.
              Using one tool does not consume another tool&apos;s allowance. The exact class is assigned per tool.
            </p>
          </div>
        </section>

        <section aria-labelledby="ai-token-pricing">
          <div className="max-w-3xl mb-6">
            <p className="text-xs font-bold uppercase tracking-wider text-brand">AI tokens and model costs</p>
            <h2 id="ai-token-pricing" className="mt-2 text-2xl sm:text-3xl font-serif font-bold text-ink">
              AI token limits and prices
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              AI usage is measured as input tokens sent to a model and output tokens generated by it.
              The total is the sum of both. Token limits and model rates will be published before hosted AI is enabled.
            </p>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border bg-surface">
            <table className="w-full min-w-[760px] border-collapse text-left text-sm">
              <caption className="sr-only">Current AI token allowance and status by account tier</caption>
              <thead className="bg-paper text-xs uppercase tracking-wide text-muted">
                <tr>
                  <th scope="col" className="px-4 py-4 font-semibold">Account tier</th>
                  <th scope="col" className="px-4 py-4 font-semibold">AI tokens / day</th>
                  <th scope="col" className="px-4 py-4 font-semibold">Input price / 1M tokens</th>
                  <th scope="col" className="px-4 py-4 font-semibold">Output price / 1M tokens</th>
                  <th scope="col" className="px-4 py-4 font-semibold">Availability</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {aiRows.map((row) => (
                  <tr key={row.name}>
                    <th scope="row" className="px-4 py-4 font-semibold text-ink">{row.name}</th>
                    <td className="px-4 py-4 text-muted">{row.quota}</td>
                    <td className="px-4 py-4 text-muted">Not published</td>
                    <td className="px-4 py-4 text-muted">Not published</td>
                    <td className="px-4 py-4 text-muted">{row.access}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <div className="rounded-lg border border-border bg-paper p-5">
              <div className="flex items-center gap-2 text-ink font-semibold">
                <Sparkles size={17} className="text-brand" />
                Current AI status
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Hosted AI inference is currently disabled. No AI tokens are being consumed and no AI token-based charges are being applied.
                PDF Intelligence access is restricted by policy to Pro subscribers and Admins, but its hosted AI functions remain paused.
              </p>
            </div>
            <div className="rounded-lg border border-border bg-paper p-5">
              <div className="flex items-center gap-2 text-ink font-semibold">
                <LockKeyhole size={17} className="text-brand" />
                What must be published before launch
              </div>
              <p className="mt-2 text-sm leading-relaxed text-muted">
                Confirmed input and output rates, daily token allowances for each tier, a platform spending ceiling, and the provider terms.
                Until those controls are approved, token quotas and per-token prices remain unavailable.
              </p>
            </div>
          </div>
        </section>

        <section aria-labelledby="billing-notes" className="grid gap-4 lg:grid-cols-3">
          <div className="rounded-lg border border-border bg-surface p-5">
            <ShieldCheck size={20} className="text-brand" />
            <h3 className="mt-3 font-semibold text-ink">No automatic card rebills</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Subscriptions use the manual checkout and renewal flow. Review the payment details and final amount before confirming.
            </p>
          </div>
          <div className="rounded-lg border border-border bg-surface p-5">
            <Clock3 size={20} className="text-brand" />
            <h3 className="mt-3 font-semibold text-ink">Clear billing duration</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Weekly access lasts 7 days, monthly access lasts 30 days, and yearly access lasts 365 days from activation.
            </p>
          </div>
          <div className="rounded-lg border border-border bg-surface p-5">
            <Info size={20} className="text-brand" />
            <h3 id="billing-notes" className="mt-3 font-semibold text-ink">Payment and discounts</h3>
            <p className="mt-2 text-sm leading-relaxed text-muted">
              Available payment methods and accepted networks are displayed during checkout. Valid coupons are applied before the final amount is confirmed.
            </p>
          </div>
        </section>

        <section className="rounded-xl border border-brand/20 bg-brand/5 p-6 sm:p-8 flex flex-col md:flex-row md:items-center md:justify-between gap-5">
          <div>
            <h2 className="text-xl sm:text-2xl font-serif font-bold text-ink">Ready to choose your plan?</h2>
            <p className="mt-2 text-sm text-muted">Compare the options again or continue to the secure plan selection page.</p>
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
