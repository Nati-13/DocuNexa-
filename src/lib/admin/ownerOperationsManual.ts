import { buildManualCatalog, type ManualToolEntry } from '@/lib/manual/manualContent';

export interface OwnerOperationsSection {
  id: string;
  title: string;
  summary: string;
  checks: string[];
  actions: string[];
  links?: Array<{ label: string; href: string }>;
}

export interface OwnerErrorGuide {
  code: string;
  family: string;
  symptoms: string;
  investigate: string[];
  safeResponse: string[];
  severity: 'warning' | 'error' | 'critical';
}

export interface OwnerToolDiagnostic extends ManualToolEntry {
  route: string;
  diagnosticChecks: string[];
  categoryCaution: string;
}

export const OWNER_MANUAL_REVISION = '2026-12-31';

export const OWNER_OPERATIONS_SECTIONS: OwnerOperationsSection[] = [
  {
    id: 'first-response',
    title: '1. First response: establish scope before changing anything',
    summary: 'Use this procedure for every incident. First determine whether the failure is isolated to one user, one tool, one route, one deployment, or a shared service.',
    checks: [
      'Record the report time in UTC, the exact page URL, the tool slug if relevant, the browser/device, the visible error text, the expected result, and the actual result.',
      'Classify the scope: one visitor; multiple visitors; one tool; all tools; one page; all pages; authentication; payments; admin; or an external provider.',
      'Record environment (local, Preview, Staging, Production), Vercel deployment ID, Git commit SHA, and whether the issue began after a deployment or configuration change.',
      'Open Admin → Errors & Health. Review the heartbeat time, database probe, source, severity, error code, route, request ID, environment, occurrence count, first seen, last seen, and status.',
      'Check the matching deployment build/runtime logs and GitHub Actions results for the exact commit. Compare with the previous known-good deployment before deciding on rollback.',
      'Reproduce only with a synthetic, non-sensitive file or test account. Use the smallest input that reproduces the problem and preserve the original report and evidence.',
    ],
    actions: [
      'Do not begin by changing secrets, database rows, quotas, payment states, DNS, or Production aliases.',
      'Do not ask a customer to resend a payment or upload a private document just to reproduce an error.',
      'Create one incident record with a clear owner, impact, start time, affected routes/tools, evidence, mitigation, and follow-up.',
      'After mitigation, verify the original failure path and one neighboring workflow. Record what was actually tested; do not mark untested tools healthy.',
    ],
    links: [
      { label: 'Errors & Health', href: '/admin/monitoring' },
      { label: 'Audit Log', href: '/admin/audit' },
      { label: 'Security', href: '/admin/security' },
      { label: 'Tool Access', href: '/admin/tools' },
    ],
  },
  {
    id: 'severity',
    title: '2. Severity and incident handling',
    summary: 'Choose severity from actual customer and data impact, not merely from the HTTP status or the wording of a log line.',
    checks: [
      'Critical: suspected data exposure, account takeover, unauthorized admin access, payment corruption/duplicate fulfillment, widespread outage, or a security control bypass.',
      'High: a shared core workflow is unavailable, signup/login is broadly broken, payments cannot be safely reconciled, or several tools/pages fail after a release.',
      'Medium: one important tool or page fails for a subset of users, a provider is degraded with a safe fallback, or an administrative workflow is unavailable.',
      'Low: isolated recoverable user input errors, cosmetic defects, or non-blocking issues with a safe workaround.',
    ],
    actions: [
      'For critical security or payment incidents, stop the affected workflow using the existing documented kill switch or provider disable flag; preserve evidence and do not delete records.',
      'For an outage introduced by a release, compare deployment SHAs and use the approved Vercel rollback procedure only after identifying the last known-good Production deployment.',
      'Notify affected customers with the impact and safe next step. Avoid promising an unverified recovery time.',
      'Keep a timeline of detection, decisions, actions, and verification. Resolve the monitoring event only after the underlying cause is fixed and a successful retest is recorded.',
    ],
    links: [{ label: 'Errors & Health', href: '/admin/monitoring' }],
  },
  {
    id: 'http-errors',
    title: '3. HTTP, browser, and page failures',
    summary: 'Use the status code as a starting clue. Confirm the route, request ID, server log, environment, and actual response body before changing code.',
    checks: [
      '400: malformed or incomplete request, invalid field, unsupported payload, or request validation. Check the browser Network response and form payload shape; never collect private document contents.',
      '401: missing/expired session or invalid authentication. Check Supabase Auth availability, cookie/session refresh, and whether the endpoint is meant to allow guests.',
      '403: authenticated but not authorized, missing plan/role/permission, IP policy denial, or an intentional security boundary. Check the server-side entitlement/permission decision; do not weaken it to make the error disappear.',
      '404: route not deployed, wrong slug, hidden/retired route, stale link, missing resource, or deliberate beta/noindex guard. Compare the exact deployment route table and registry.',
      '408/504: browser or upstream timeout. Check request duration, file size/page count, worker completion, provider latency, and platform function timeout.',
      '409: state conflict, duplicate submission, concurrent update, or already-processed order. Read current persisted state before attempting another write.',
      '413: request body or upload exceeds the configured bound. Check the route-specific limit and whether the client is incorrectly sending a file/document body to a metadata-only API.',
      '422: structurally valid request with unsupported content or failed semantic validation. Check actual file signature, password protection, page bounds, format support, and tool limitations.',
      '429: per-tool allowance, endpoint rate limit, provider quota, or platform limit. Identify which limiter produced it; do not raise limits until abuse and cost are understood.',
      '500: application exception. Match timestamp/request ID to sanitized error events and deployment runtime logs; inspect the failing server function and dependency result.',
      '502: malformed/invalid upstream response, proxy/gateway issue, or provider response parsing failure. Inspect upstream status and response shape without recording tokens or raw private payloads.',
      '503: service disabled by feature flag/kill switch, missing configuration, unavailable database/provider, or fail-closed authorization dependency. Confirm intended enablement before treating it as a defect.',
      'Blank page, hydration error, or browser crash: inspect browser console, failed JavaScript/CSS chunks, hydration mismatch, memory use, blocked worker/CDN requests, and route-specific runtime logs.',
    ],
    actions: [
      'For one failing page, test the canonical route and the exact Preview deployment URL. Check the status code and title/meta separately; a page returning 200 can still have broken controls.',
      'For a site-wide failure, check Vercel deployment state, domain/alias, middleware, Supabase, and shared assets before editing individual pages.',
      'For a route-only 404, verify that the route is still published and not intentionally hidden, gated, beta-disabled, or guarded from crawlers.',
      'Never change an SEO assertion, security check, or access gate merely to make the browser test green. Fix the root cause and retain the regression test.',
    ],
    links: [
      { label: 'Errors & Health', href: '/admin/monitoring' },
      { label: 'GitHub Actions', href: 'https://github.com/Nati-13/DocuNexa-/actions' },
      { label: 'Vercel project', href: 'https://vercel.com/nati-13s-projects/docunexa' },
    ],
  },
  {
    id: 'tool-failures',
    title: '4. Repeatedly failing tools and document processing',
    summary: 'The tool catalogue below is generated from the published registry and the current SEO/tool reference data. It is a diagnostic inventory, not a live test result or a claim that every tool has passed an end-to-end test.',
    checks: [
      'Confirm the route slug exists in the public tool registry and is not hidden, retired, paused, beta-only, sign-in-required, or Pro/Admin restricted.',
      'Check the tool page accepted formats and compare both the filename extension and actual file signature. A renamed file is not a converted file.',
      'Reproduce with a small, non-sensitive fixture. Record page count, file size, browser, and exact action; do not use real customer documents in external AI trial endpoints.',
      'Check browser console and Network for failed chunks, worker scripts, WASM, CDN language data, blocked downloads, and unhandled promise errors.',
      'Check for encrypted/password-protected, corrupt, scanned/image-only, unsupported, very large, or malformed PDFs. Review page limits and browser memory constraints.',
      'Verify output exists, has a non-zero plausible size, opens in an independent PDF/Office viewer, and contains the expected pages/data. A green UI toast alone is not proof of a valid file.',
      'Check quota reservation/settlement and access enforcement separately from document processing. A processing success with a quota/accounting failure is not a complete success.',
    ],
    actions: [
      'Use the tool-specific diagnostic checklist on each card below. Group repeated incidents by the tool slug and error fingerprint rather than opening one incident per click.',
      'If only one tool fails, compare its route/component/processor and its dedicated tests with a known-good tool in the same category.',
      'If many unrelated tools fail together, investigate shared browser workers, PDF engine/assets, middleware, CSP, deployment chunks, memory pressure, or shared dependency changes.',
      'If output quality is wrong but the operation returns success, treat it as a correctness defect. Add a fixture that asserts the output contents/structure, not just HTTP 200.',
      'Never describe a tool as fixed until the failing case, an adjacent regression case, download integrity, and quota/access behavior have been tested.',
    ],
    links: [
      { label: 'Public tool directory', href: '/tools' },
      { label: 'Tool Access Management', href: '/admin/tools' },
    ],
  },
  {
    id: 'page-failures',
    title: '5. Failed pages, navigation, metadata, and rendering',
    summary: 'Separate route availability from page functionality, access policy, rendering, and discoverability. Each requires a different verification.',
    checks: [
      'Route inventory: compare the requested URL against Next.js route files, canonical URLs, the published tool registry, and the current deployment output.',
      'Navigation failure: inspect the rendered href, middleware redirects, query-string preservation, external link target, and whether the destination is intentionally gated.',
      'Page loads but controls fail: inspect client JavaScript hydration, network calls, browser console, form state, API response, and server actions.',
      'Page returns the wrong content: inspect route collision, static/dynamic rendering, metadata/template composition, cached data, and deployment commit SHA.',
      'Metadata failure: inspect the final document title and description in the rendered DOM, canonical link, robots meta, Open Graph data, structured data JSON, and duplicate title suffixes.',
      'Sitemap/robots/AI index failure: compare Production versus Preview policy. Preview is intentionally noindex; do not use Preview robots/sitemap results to judge Production indexing.',
      'Image/font/worker failures: check CSP, public asset path, content type, cache headers, and whether an asset was included in the build output.',
    ],
    actions: [
      'Record exact URL, status code, redirect chain, rendered title, meta description, canonical, robots directive, console errors, and relevant failed requests.',
      'A 404 in Preview for a deliberately hidden route is not automatically a defect. A public canonical page missing from Production is a release/SEO issue.',
      'For a post-deployment blank page, compare the deployment commit and static chunk requests; check whether a stale browser cache references old hashed assets.',
      'For a single failed route, add a route-specific browser acceptance test. For a shared layout/middleware failure, add a regression at the shared boundary.',
    ],
    links: [
      { label: 'Errors & Health', href: '/admin/monitoring' },
      { label: 'Tool directory', href: '/tools' },
      { label: 'SEO inventory tests', href: 'https://github.com/Nati-13/DocuNexa-/actions' },
    ],
  },
  {
    id: 'auth-signup',
    title: '6. Authentication, signup, email verification, and account deletion',
    summary: 'Authentication incidents require separate checks for Supabase Auth, profile initialization, email delivery, verification state, and admin membership.',
    checks: [
      'Signup: confirm the Auth user creation response, profile initialization, consent persistence, and email-verification state. A profile row alone is not proof the email is verified.',
      'Verification: the current customer flow uses an eight-character code with a 10-minute validity window and a 60-second resend cooldown. Verify server-side expiry and hash checks.',
      'Unverified signup cleanup: check the Staging/Production environment separately, cleanup function schedule, cron result, and whether only unverified records older than policy are deleted.',
      'Login: distinguish invalid credentials, expired session, account lockout, missing profile, consent gate, and Auth-provider outage. Never downgrade an Auth/database error to anonymous access.',
      'Password reset/email delivery: verify provider acceptance, sender/DNS configuration, bounce/suppression results, and the reset-token expiry. Never paste reset tokens into logs or tickets.',
      'Admin access: validate active admin_users membership, role, permissions, confirmed email, current session, terms acceptance, and administrator IP policy.',
      'Account deletion: verify authenticated request, server-side deletion result, related profile/session cleanup, retention exceptions, and audit evidence. Do not manually delete a user to bypass the application workflow.',
    ],
    actions: [
      'If Supabase Auth is unavailable, stop admin/security changes and keep authorization fail-closed. Do not grant a temporary allowlist based on a frontend claim.',
      'If signup creates an Auth user but not a profile, inspect profile initialization and its idempotent recovery path before retrying signup.',
      'If a verification code fails, verify server time and stored hash/expiry; do not ask the user to send the code to support.',
      'Use a test account in Preview/Staging for acceptance. Do not create fake customer records in Production.',
    ],
    links: [
      { label: 'Users', href: '/admin/users' },
      { label: 'Security & MFA', href: '/admin/security' },
      { label: 'Audit Log', href: '/admin/audit' },
      { label: 'Support tickets', href: '/admin/support' },
    ],
  },
  {
    id: 'plans-payments',
    title: '7. Plans, quotas, payments, and receipts',
    summary: 'Never repair a payment by guessing. Reconcile the existing order and chain/provider evidence before changing an entitlement.',
    checks: [
      'Confirm the plan catalog and current purchaseable plan state. Provisional yearly prices are not authorized merely because a plan definition exists.',
      'Check that the tool quota class is mapped, the selected tier is derived from a valid active entitlement, and the reset boundary uses 00:00 UTC.',
      'For crypto payments, compare order ID, token, network, exact amount, destination, transaction hash, confirmations, and the order expiry. The current checkout order validity window is 20 minutes.',
      'For Bybit UID, confirm the exact receiving account, transfer reference, amount, and reconciliation evidence using the configured provider integration.',
      'Check duplicate webhook/event delivery, idempotency keys, atomic fulfillment, payment-order state, entitlement expiry, and receipt persistence.',
      'If a provider reports success but entitlement is missing, inspect fulfillment transaction and reconciliation logs before creating a second entitlement.',
      'If a receipt is missing, inspect receipt generation/storage/read path separately from payment settlement. A missing receipt does not prove a payment failed.',
    ],
    actions: [
      'Never ask a customer to pay twice while an existing order is pending or under review.',
      'Do not mark a payment as paid, extend a plan, alter quotas, or delete an order without verifiable provider/chain evidence and an audit trail.',
      'For mismatched amount/network/address or suspected duplicate fulfillment, pause the affected payment path and escalate as a high/critical incident.',
      'Keep payment private keys, API credentials, wallet recovery phrases, and full card/account details out of the runbook and logs.',
    ],
    links: [
      { label: 'Payments', href: '/admin/payments' },
      { label: 'Plans', href: '/admin/plans' },
      { label: 'Audit Log', href: '/admin/audit' },
    ],
  },
  {
    id: 'database',
    title: '8. Supabase database, migrations, RLS, and data integrity',
    summary: 'Verify which project and environment you are looking at before running SQL. Preview/Staging and Production are separate systems.',
    checks: [
      'Confirm VERCEL_ENV, deployment branch, configured Supabase project reference, and the migration ledger. Never assume the connected SQL editor is the intended environment.',
      'Check Supabase service status, connection/query errors, database response latency, authentication availability, and whether the relevant schema migration is applied.',
      'For RLS failures, inspect table policy, role (anon/authenticated/service_role), function SECURITY DEFINER/INVOKER mode, search_path, grants, and the actual request JWT claims.',
      'For missing or duplicated records, inspect transaction boundaries, unique constraints, idempotency keys, event fingerprints, retry behavior, and concurrent requests.',
      'For cron or function errors, inspect function logs and the exact database error code; do not infer success because a dashboard row exists.',
      'For a migration failure, compare the SQL file version with schema_migrations and the current schema. Check whether it is partially applied before retrying.',
    ],
    actions: [
      'Take a verified backup/restore point before any destructive Production database operation.',
      'Prefer forward-only, reversible, narrowly scoped migrations. Test them on Staging first and verify resulting rows, RLS, grants, and rollback/recovery plan.',
      'Do not run DROP/TRUNCATE, bulk DELETE, reset, or ad hoc permission grants to make an error disappear.',
      'If the service-role path fails, preserve the error and fail closed. Do not move service-role credentials to the browser.',
    ],
    links: [{ label: 'Errors & Health', href: '/admin/monitoring' }, { label: 'Audit Log', href: '/admin/audit' }],
  },
  {
    id: 'cron',
    title: '9. Scheduled tasks, webhooks, and background maintenance',
    summary: 'A scheduled route is not healthy just because it exists. Verify the scheduler invocation, authentication, runtime result, idempotency, and persisted outcome.',
    checks: [
      'Identify the exact scheduled route and schedule from vercel.json or the deployment configuration. Confirm the cron belongs to the expected Preview/Staging/Production project.',
      'Inspect Vercel function logs for invocation time, status, duration, authorization failure, timeout, and dependency errors.',
      'For maintenance cleanup, verify the cutoff rule, eligible record count, rows affected, and that verified accounts/payment records are excluded.',
      'For receipt processing, verify queued/failed states, bounded retry behavior, duplicate prevention, storage write/read, and whether a failed retry is safe.',
      'For Telegram/webhook work, verify signature/secret configuration is present without printing it, request validation, outbox state, delivery response, and retry scheduling.',
    ],
    actions: [
      'Do not run a cleanup manually against Production until the exact query scope and affected row count are reviewed.',
      'Use idempotent retries and preserve an audit record of manual recovery. Do not replay a payment webhook blindly.',
      'If a cron has stopped, fix schedule/configuration and verify at least one new successful invocation plus the resulting database state.',
    ],
    links: [{ label: 'Errors & Health', href: '/admin/monitoring' }, { label: 'Audit Log', href: '/admin/audit' }],
  },
  {
    id: 'ai-providers',
    title: '10. AI models, provider failures, quota accounting, and trial restrictions',
    summary: 'The global/document-AI path and website Support Assistant are separate configurations. Never route customer data to an internal trial endpoint.',
    checks: [
      'Identify the role and route before debugging: document-AI tasks use the global model routing; the website Support Assistant has separate enablement, key, endpoint, model, price and kill-switch settings.',
      'Check feature flag, kill switch, provider health, endpoint hostname, pinned model, credential presence, pricing, timeout, provider response, and usage-ledger reservation/settlement.',
      '401/403 usually indicates credential, account entitlement, or endpoint authorization; 429 indicates quota/rate limit; 5xx indicates provider/upstream availability; timeout indicates latency or network abort.',
      'A provider key being present does not prove the account is authorized, the model is enabled, requests are accepted, or free usage is available.',
      'For an AI response that cannot be saved to usage accounting, preserve the reservation for reconciliation. Do not report a successful free response if settlement failed.',
      'Check model output validation, prompt-leak detection, pricing-claim rejection, and safe offline fallback before accepting a result.',
    ],
    actions: [
      'NVIDIA API Catalog trial is for internal synthetic evaluation only. Do not send customer documents, visitor text, personal data, or account/payment information to the trial endpoint.',
      'The current Support Assistant public flag is intentionally disabled. Owner-only synthetic test path does not prove visitor chat is safe or commercially authorized.',
      'Do not enable public support until a production-authorized commercial endpoint, correct non-zero pricing, reservation/settlement tests, rate limits, and fallback/handoff acceptance are complete.',
      'Do not change the Nemotron Ultra document-AI model when troubleshooting the separate Lightning Support Assistant model unless a reviewed routing change requires it.',
    ],
    links: [{ label: 'Errors & Health', href: '/admin/monitoring' }, { label: 'Support tickets', href: '/admin/support' }],
  },
  {
    id: 'security',
    title: '11. Security, administrator access, and privacy incidents',
    summary: 'Authorization, privacy, and payment integrity take priority over availability. Treat an unexpected permission success as more serious than a normal 403.',
    checks: [
      'Check owner/sub-admin role from the server-side admin_users membership table, active status, per-admin permissions, confirmed email, current session, terms acceptance, and IP allowlist.',
      'For MFA issues, distinguish enrollment started, factor verified, and current session assurance level. A pending TOTP factor is not active MFA.',
      'For suspicious access, inspect audit entries, repeated login failures, lockout events, role/permission changes, source route, time, and request IDs.',
      'For RLS/security findings, inspect effective database privileges and policy behavior as the actual anon/authenticated/service_role roles.',
      'For a suspected secret leak, revoke/rotate the affected credential with the provider, inspect use history, deployment history, and Git history, then re-run secret scanning.',
    ],
    actions: [
      'Never put secrets, service-role keys, MFA enrollment seeds, recovery codes, JWTs, customer documents, or full personal data into this manual or error logs.',
      'Do not temporarily grant owner privileges or disable IP/MFA/RLS controls to recover access. Use the documented owner recovery path and retain an audit trail.',
      'If customer data may have been exposed, stop the affected flow, preserve logs, establish scope, rotate credentials, and follow the incident notification process.',
    ],
    links: [{ label: 'Security & MFA', href: '/admin/security' }, { label: 'Audit Log', href: '/admin/audit' }, { label: 'Sub-admins', href: '/admin/sub-admins' }],
  },
  {
    id: 'deployment',
    title: '12. GitHub, Vercel deployments, CI failures, and rollback',
    summary: 'A green build is not full acceptance, and a READY Preview is not Production approval. Always use exact commit SHAs.',
    checks: [
      'Confirm release branch, PR head SHA, Vercel deployment SHA, alias, READY/ERROR/CANCELED state, and GitHub workflow conclusions all refer to the same candidate.',
      'Review dependency install, offline tests, TypeScript, ESLint, production build, route generation, and each browser acceptance phase independently.',
      'If a GitHub runner is queued, inspect Actions minutes/billing, runner availability, workflow permissions, and cancellation history. Do not repeatedly launch identical successful workflows.',
      'If Vercel reports build-rate limits, avoid repeated deployments and unnecessary rebuilds. Preserve the last READY Preview and use CI evidence while the provider limit clears.',
      'For a failed deployment, inspect the earliest build error, environment-variable names/targets (never values), Node/dependency versions, and the exact failing route/module.',
      'Before rollback, record the failing deployment SHA, last known-good Production deployment SHA, database migration compatibility, env compatibility, and any schema change made after the known-good version.',
    ],
    actions: [
      'Do not merge PR #25, mark it ready, promote a Preview, change Production environment variables, or switch aliases without explicit Owner release approval.',
      'Do not roll back application code across an incompatible database migration. Check forward/backward compatibility first.',
      'After a rollback or hotfix, verify public homepage, authentication, one core document tool, payments read-only state, support fallback, robots/sitemap, and monitoring.',
    ],
    links: [
      { label: 'GitHub Actions', href: 'https://github.com/Nati-13/DocuNexa-/actions' },
      { label: 'Release PR #25', href: 'https://github.com/Nati-13/DocuNexa-/pull/25' },
      { label: 'Vercel project', href: 'https://vercel.com/nati-13s-projects/docunexa' },
    ],
  },
  {
    id: 'seo',
    title: '13. SEO, AEO, GEO, indexing, and public page discoverability',
    summary: 'Technical discoverability needs its own operational checks. A page returning 200 does not prove it is indexed or eligible for AI answers.',
    checks: [
      'Verify canonical URLs, title, meta description, headings, robots directives, sitemap entries/lastmod, structured data validity, internal links, and server-rendered page content.',
      'Check Production separately from Preview. Preview noindex is intentional and should not be removed to improve a staging audit.',
      'Use Search Console to inspect crawl/index status, canonical chosen by Google, coverage errors, and impressions/queries. Use Analytics to distinguish crawl traffic from real visitors.',
      'Verify llms.txt and llms-full.txt are deployed only where intended, contain accurate public tool/plan descriptions, and do not expose owner/admin documentation.',
      'For AI/search discoverability, ensure FAQ answers and practical guides genuinely address user queries; keep content evidence-based and aligned with real tool limitations.',
    ],
    actions: [
      'Do not promise #1 rankings or treat an SEO tool score as actual search performance.',
      'Do not submit a URL for indexing until Production returns the correct canonical page and the intended robots directive.',
      'Record the audit date, sampled URLs, crawl cap, issues found, fixes deployed, and Search Console evidence. Re-audit after release rather than assuming Preview changes reached Production.',
    ],
    links: [{ label: 'GitHub SEO tests', href: 'https://github.com/Nati-13/DocuNexa-/actions' }],
  },
  {
    id: 'release-gates',
    title: '14. Current Production safeguards and release gates (2026-12-31)',
    summary: 'This dated snapshot records known blockers. Recheck live configuration, migration ledgers, Preview state and Owner approvals before acting; it is not a live deployment-status feed.',
    checks: [
      'Security/reconciliation PRs #42, #44, #45, #46 and #50 remain draft and require independent review before Production. On 2026-12-31, the follow-up migrations from PRs #45, #46 and #50 were applied to Staging after all exact-head checks passed; Production was not migrated.',
      'Consent: Staging has the hardened atomic replace and withdrawal RPCs. Production still has the earlier replacement function and lacks the withdrawal RPC. Reconcile the migration ledger and independently review the exact migration before any Production rollout.',
      'Database least privilege: Staging anon/authenticated have no direct privileges on admin_audit_logs, analytics_events, coupon_redemptions, coupons, password_resets, payment_orders, profiles, rate_limits, tool_access_settings or ai_usage_ledger; authenticated retains owner-scoped SELECT only on coupon_redemptions, payment_orders, profiles, support_tickets and payment_receipts. Production still grants anon and authenticated SELECT/INSERT/UPDATE/DELETE/TRUNCATE on admin_audit_logs, analytics_events, coupon_redemptions, coupons, password_resets, payment_orders, profiles, rate_limits and tool_access_settings; authenticated also retains all those privileges on payment_receipts. RLS policies currently restrict most ordinary row operations to service_role or owner/admin rows; this ACL finding does not mean all row operations bypass RLS. However, TRUNCATE bypasses RLS, so the client TRUNCATE grants remain dangerous. Production service_role can also TRUNCATE admin_audit_logs, payment_receipts and ai_usage_ledger. PRs #44/#45/#46/#49 follow-up ACL migrations are not applied in Production.',
      'AI usage ledger: anon and authenticated have no direct table privileges in either environment. The legacy authenticated own-row SELECT policy has been removed from Staging and Staging service_role TRUNCATE is revoked. Production still has the legacy authenticated own-row SELECT policy and service_role TRUNCATE grant until the reviewed PR #46 migration is separately authorized.',
      'Expired rate-limit retention: Staging contains 201 rate_limits rows; its PR #50 cleanup function is SECURITY DEFINER, owned by postgres, uses an empty search_path, is not executable by anon/authenticated/service_role, and has an active postgres-owned cron job every 15 minutes. The job deletes only rows expired for more than one day in batches of at most 5,000 with SKIP LOCKED. The function was not manually invoked during verification. Production has 366 rate_limits rows, 365 older than the one-day threshold, and no cleanup function/job because the PR #50 migration has not been applied there. Production also still grants anon/authenticated TRUNCATE on rate_limits; its service-role-only RLS policy does not prevent TRUNCATE, so the PR #46 ACL migration is a prerequisite for tamper-resistant rate limiting.',
      'Production receipt issuing is not provisioned: signing key-ring and PKCS#12 PDF certificate variables, the eligible payment-method allowlist, and verified issuer legal metadata were absent in the 2026-12-30 environment-presence audit. Issuance fails closed when signing material is missing or the allowlist is empty.',
      'The payment-receipts Storage bucket is private and PDF-only with a 5 MiB limit. Production receipt, receipt-event, email-outbox and issuance-job tables were empty at the audit; a successful receipt issuance and email delivery has not been verified.',
      'The receipt cron is configured at 03:00 UTC and requires CRON_SECRET. The inspected Vercel Hobby log window retained about one hour; no invocation appeared in the checked recent window. Do not claim daily cron success without a retained invocation and persisted result.',
      'Production AI and visitor Support Assistant are hard-disabled. Vercel Production has only the generic NVIDIA_API_KEY, NVIDIA_API_BASE_URL and NVIDIA_MODEL variable names; it does not contain WEBSITE_SUPPORT_API_KEY, WEBSITE_SUPPORT_API_BASE_URL, WEBSITE_SUPPORT_API_MODEL or the required WEBSITE_SUPPORT_API_PRICE_INPUT_PER_MILLION / WEBSITE_SUPPORT_API_PRICE_OUTPUT_PER_MILLION variables. Their secret values were not read. The public support adapter consumes WEBSITE_SUPPORT_* or AI_FALLBACK_* configuration and explicitly rejects the NVIDIA API Catalog trial endpoint. Before any public Support Assistant enablement, the Owner must approve a licensed/non-trial provider endpoint, key custody, model and non-zero per-token prices, configure the exact support-specific environment variables, and re-run entitlement, quota, cost and privacy tests. PR #50 proposes a 10/minute public route guard and a 100/day provider-call cap per hashed client-IP/action key, fail-closed rate-limit behavior, and reservation cancellation on blocked requests; these code changes are not enabled in Production. Keep the NVIDIA API Catalog trial restricted to fixed-prompt Owner-only synthetic evaluation; never send customer documents or visitor messages to it.',
      'Phase 7 IP access is not approved for enforcement. Keep mode off until Owner recovery, trusted ingress, concurrency/load, accessibility and lower-powered-device drills are completed.',
      'Supabase Production and Staging security advisors reported Leaked Password Protection Disabled. This requires an authorized Auth configuration change through Supabase Dashboard settings; do not attempt to change Auth configuration using database SQL.',
      'Production backup/restore readiness: the connected Supabase organization Nati-13 is on the Free plan. Supabase documentation states Free projects do not receive automatic daily backups; the recommended fallback is a manually created logical dump using the Supabase CLI (supabase db dump) and secure off-site retention. Pro and higher plans receive daily backups; PITR is a separately billed add-on and must not be enabled without explicit cost approval. The connected project metadata exposes ACTIVE_HEALTHY but no backup inventory/export action is available through the connected tools. No Production backup was created, listed, downloaded or restore-tested during this review. Before any Production ACL/schema migration, the Owner must create and verify a current manual dump outside this chat, preserve it securely, and test the restore/rollback plan in a disposable environment. See https://supabase.com/docs/guides/platform/backups.',
      'PDF Unit Cutter acceptance: the Grade 11 290-page transcript fixture has a regression check for the ten expected unit ranges, but the complete protected Preview upload, OCR, boundary review, cut, and PDF/ZIP download flow has not been accepted with an Owner-authenticated browser session. Do not describe the live end-to-end acceptance as complete.',
      'Exact-head validation on 2026-12-31: PR #39 has 12/12 GitHub workflows green, but its exact-head Vercel Preview is blocked by HTTP 402 (free build-rate limit); its earlier READY Preview belongs to an earlier SHA. PR #41 exact head 1b24e25b has 11/11 workflows green, 138/138 offline suites, zero-finding full/production dependency audits and an exact-head READY Preview. PR #42 has 11/11 workflows green and a READY Preview. PRs #44, #45 and #46 each have 11/11 workflows green; PR #48 has 2/2, PR #49 has 8/8, PR #50 has 6/6, and release-branch PR #52 has 5/5 plus a READY Preview. PR #47 exact head b55d8678 has 12/12 workflows green, Owner manual/PDF privacy checks, Phase 8 acceptance and an exact-head READY Preview. All these PRs remain Draft pending independent review; earlier READY Preview evidence always applies only to its exact SHA.',
      'Independent review status as of 2026-12-31: reviewer shadow-the13 submitted APPROVED reviews on exact current heads of PR #46 (5e075a53b7c2c4d44b5fd45e587c9ac16891c6c8; public-table ACL hardening) and PR #50 (b9dd1d8012e0ef0f24c5fb28c4180f0766bf2d75; Support Assistant quota). PR #47 was approved on c922fc0b48b90e796d3a209646182b73ef738d04, but that approval was dismissed after the runbook/test-only update to current head 27bb5301c727034c0282a756318192033cd0f1eb; shadow-the13 has been re-requested for the new head. No review has been submitted on PRs #39, #41, #42, #44, #45, #48 or #49; PR #52 also remains without review. PR #46 and PR #50 still need dependency-lock alignment to the validated node-forge 1.6.0 baseline before merge; any resulting code commit requires renewed exact-head validation/review. A requested reviewer or an approval on an older SHA is not approval of a newer head.',
    ],
    actions: [
      'Before any Production schema migration, obtain independent reviewer approval, capture and verify a current Production backup/restore point, test the rollback/forward-recovery plan, confirm the exact migration version and affected rows, then obtain explicit Owner authorization.',
      'Do not merge a Draft PR, promote a Preview, change Production aliases or environment variables, enable AI/receipt email/IP enforcement, or run a Production migration based only on green CI or a READY Preview.',
      'For receipts, the Owner must provision legitimate Ed25519 record signing and a non-self-signed PKCS#12 PDF certificate, public verification keys, a reviewed payment-method allowlist and verified legal issuer details before enabling issuance. Do not invent legal identity data or generate credentials without approved custody and backup procedures.',
      'After authorization, verify a controlled end-to-end issuance, private storage write/read, customer owner-scoped download, email-outbox result and cron invocation. Do not use a real customer payment as a test fixture.',
      'Record the code SHA, migration ledger version, deployment ID, backup/restore evidence, independent reviewer, Owner approval, validation output and remaining risk in the release checklist.',
    ],
    links: [
      { label: 'Release checklist', href: 'https://github.com/Nati-13/DocuNexa-/issues/16' },
      { label: 'Consent hardening PR #42', href: 'https://github.com/Nati-13/DocuNexa-/pull/42' },
      { label: 'Audit-log hardening PR #44', href: 'https://github.com/Nati-13/DocuNexa-/pull/44' },
      { label: 'Receipt ACL hardening PR #45', href: 'https://github.com/Nati-13/DocuNexa-/pull/45' },
      { label: 'Public-table ACL hardening PR #46', href: 'https://github.com/Nati-13/DocuNexa-/pull/46' },
      { label: 'Website Support Chat rate-limit and cleanup PR #50', href: 'https://github.com/Nati-13/DocuNexa-/pull/50' },
    ],
  },
  {
    id: 'verification',
    title: '15. Verification, evidence, and closure criteria',
    summary: 'An incident is resolved only when the original defect has been retested, the data state is checked, and monitoring is healthy enough to support the claim.',
    checks: [
      'Re-run the smallest focused regression first. Then run the relevant suite and the full offline test harness when the change affects shared behavior.',
      'For page defects, test the exact route in browser and verify status, rendered content, controls, responsive layout, and metadata.',
      'For tool defects, test a synthetic supported input, a relevant boundary case, output integrity, and access/quota behavior.',
      'For signup/payment/database defects, use Preview/Staging test identities and synthetic provider responses; production reconciliation requires real authoritative evidence.',
      'Re-check Errors & Health after mitigation. A clear error list is useful but not proof of all third-party dependencies, background jobs, or public pages being healthy.',
    ],
    actions: [
      'Record exact code SHA, Preview deployment, tests/results, affected route/tool, owner, mitigation, remaining risks, and any required Production action.',
      'Resolve the event only when new errors stop, a regression test covers the root cause, and customer impact is reconciled.',
      'Keep a post-incident note for recurring or high-severity failures: root cause, detection gap, prevention change, runbook update, and follow-up owner.',
    ],
    links: [{ label: 'Errors & Health', href: '/admin/monitoring' }, { label: 'Audit Log', href: '/admin/audit' }],
  },
];

export const OWNER_ERROR_GUIDES: OwnerErrorGuide[] = [
  {
    code: 'ADMIN_MEMBERSHIP_LOOKUP_FAILED',
    family: 'Administrator authorization / database',
    symptoms: 'Admin pages or API routes show verification unavailable; server logs record a membership lookup failure.',
    investigate: [
      'Check Supabase availability and the current environment/project reference.',
      'Verify admin_users row exists, is_active is true, role is owner or sub_admin, and the lookup uses the service-role server client.',
      'Check the exact database error code and migration state. Confirm service-role configuration exists without printing the secret.',
    ],
    safeResponse: [
      'Keep the request denied or unavailable. Do not bypass the membership query or accept client-provided role metadata.',
      'Restore the database/configuration path, then retest with an authorized owner and an unauthorized account.',
    ],
    severity: 'critical',
  },
  {
    code: 'ADMIN_AUTH_METADATA_LOOKUP_FAILED',
    family: 'Administrator authorization / Auth',
    symptoms: 'An admin membership exists but the Auth metadata lookup fails or owner access cannot be verified.',
    investigate: [
      'Check Supabase Auth Admin API availability and service-role permission.',
      'Verify the requested Auth user exists and email verification state can be read.',
      'Compare the Auth user ID with admin_users.user_id; do not use email text as the sole membership key.',
    ],
    safeResponse: [
      'Fail closed. Do not mark the account confirmed or grant owner membership manually to bypass the provider outage.',
      'Retry after Auth recovers and record the authorization verification result.',
    ],
    severity: 'critical',
  },
  {
    code: 'ADMIN_SESSION_VERIFICATION_FAILED',
    family: 'Administrator authorization / session',
    symptoms: 'Admin requests return authentication service unavailable instead of a normal signed-out redirect.',
    investigate: [
      'Check Supabase getUser/session response, cookie forwarding, middleware, and auth provider status.',
      'Distinguish AuthSessionMissingError (legitimate no-session state) from timeouts or other Auth errors.',
      'Check browser cookie domain, secure/same-site settings, and whether the failure affects all authenticated routes.',
    ],
    safeResponse: [
      'Keep session verification fail-closed. Ask the owner to sign in again only when the provider confirms the session is invalid.',
      'Do not convert network/database failures into anonymous Free access.',
    ],
    severity: 'error',
  },
  {
    code: 'ADMIN_PROFILE_RESOLUTION_FAILED',
    family: 'Profile / database',
    symptoms: 'The authenticated user cannot be mapped to a current application profile.',
    investigate: [
      'Compare the authenticated Auth user ID with the profile primary key.',
      'Inspect profile initialization, signup transaction, and any failed recovery/cleanup process.',
      'Check RLS/service-role path and database read errors.',
    ],
    safeResponse: [
      'Do not create a second account or duplicate profile before confirming existing state.',
      'Use a reviewed idempotent profile-recovery path in Preview/Staging first.',
    ],
    severity: 'error',
  },
  {
    code: 'ADMIN_HEARTBEAT_DATABASE_CHECK_FAILED',
    family: 'Monitoring / database',
    symptoms: 'Errors & Health reports a degraded database probe or heartbeat write failure.',
    investigate: [
      'The current heartbeat probes a read from profiles and writes system_heartbeats for component admin-console.',
      'Check both the probe error and the heartbeat upsert error; a failed write is not a new heartbeat.',
      'Confirm whether system_heartbeats and system_error_events migrations exist in the active environment.',
    ],
    safeResponse: [
      'Treat the heartbeat as unavailable/degraded, not healthy. Do not reuse a stale row as a successful current check.',
      'Check Supabase and migration state, then reload the monitoring page to create a fresh heartbeat.',
    ],
    severity: 'critical',
  },
  {
    code: 'ADMIN_MONITORING_READ_FAILED',
    family: 'Monitoring / database',
    symptoms: 'The monitoring API cannot read the current heartbeat or recent error events.',
    investigate: [
      'Check heartbeatReadError and errorReadError database codes separately.',
      'Verify table names, columns, RLS/server-role access, migration version, and query permissions.',
      'Inspect whether the monitoring RPC/table migration was applied in the same environment as the deployed application.',
    ],
    safeResponse: [
      'Show monitoring as unavailable and do not report zero errors.',
      'Restore the migration/read path, then verify both heartbeat and error list can be read.',
    ],
    severity: 'critical',
  },
  {
    code: 'ADMIN_MONITORING_EVENT_UPDATE_FAILED',
    family: 'Monitoring / event state',
    symptoms: 'Acknowledge/resolve action fails in Errors & Health.',
    investigate: [
      'Check event UUID validation, status transition, database update result, and monitoring.manage permission.',
      'Verify the event exists and confirm the update did not commit despite a client timeout.',
      'Check database constraints and audit history before retrying.',
    ],
    safeResponse: [
      'Refresh the event state before retrying. Do not create a duplicate event or assume it was resolved.',
      'Only resolve after the underlying defect has stopped and the fix is verified.',
    ],
    severity: 'warning',
  },
  {
    code: 'ADMIN_MONITORING_REQUEST_FAILED',
    family: 'Monitoring / API',
    symptoms: 'GET /api/admin/monitoring returns an unexpected error.',
    investigate: [
      'Check request ID, route, environment, exact status code, and the server runtime log.',
      'Separate requireAdminPermission failure (401/403) from the monitor/database query failure (5xx).',
      'Check the latest heartbeat and monitoring table read errors.',
    ],
    safeResponse: [
      'Do not report healthy status or zero errors when the monitoring endpoint cannot load.',
      'Fix the failed dependency and confirm a new heartbeat can be written/read.',
    ],
    severity: 'error',
  },
  {
    code: 'ADMIN_MONITORING_UPDATE_REQUEST_FAILED',
    family: 'Monitoring / API',
    symptoms: 'PATCH /api/admin/monitoring cannot update an error event.',
    investigate: [
      'Check monitoring.manage authorization, request body limits, UUID, status value, and database update result.',
      'Read the stored event status before any retry.',
    ],
    safeResponse: [
      'Leave the stored event status unchanged until the server confirms a successful update.',
      'Use the audit log to preserve manual incident closure evidence if the UI is unavailable.',
    ],
    severity: 'error',
  },
  {
    code: 'ADMIN_LAYOUT_SESSION_LOOKUP_FAILED',
    family: 'Admin page / session',
    symptoms: 'The admin layout cannot verify the current session and displays access unavailable.',
    investigate: [
      'Check Supabase Auth, getUser response, middleware cookie handling, and Vercel runtime logs.',
      'Check if only /admin fails or all authenticated pages fail.',
    ],
    safeResponse: [
      'Do not bypass the layout or remove its session guard.',
      'Retry only after the Auth dependency is available and verify owner and sub-admin access boundaries.',
    ],
    severity: 'error',
  },
  {
    code: 'ADMIN_LAYOUT_PROFILE_LOOKUP_FAILED',
    family: 'Admin page / profile',
    symptoms: 'The admin layout has a valid session but cannot resolve the profile.',
    investigate: [
      'Compare Auth user ID and profile row, profile read status, and signup/profile initialization logs.',
      'Check that the active database and environment are correct.',
    ],
    safeResponse: [
      'Keep admin area unavailable until the profile can be resolved.',
      'Do not insert or link a profile without confirming identity and existing rows.',
    ],
    severity: 'error',
  },
  {
    code: 'ADMIN_AUTHORIZATION_CHECK_EXCEPTION',
    family: 'Administrator authorization / unexpected exception',
    symptoms: 'The authorization check threw an unexpected exception and is recorded as critical.',
    investigate: [
      'Match error code, timestamp, request ID, route, and deployment runtime event.',
      'Inspect the first thrown dependency failure in admin membership/Auth/profile/IP-policy code.',
    ],
    safeResponse: [
      'Keep access denied/unavailable until owner membership and IP policy are verified.',
      'Add a regression test for the exact failing branch before closing the incident.',
    ],
    severity: 'critical',
  },
  {
    code: 'ADMIN_MEMBERSHIP_ROLE_INVALID',
    family: 'Administrator authorization / role integrity',
    symptoms: 'An admin_users row contains a role other than the supported owner or sub_admin values.',
    investigate: [
      'Inspect the affected membership row and the migration/schema constraint that governs role values.',
      'Check recent manual writes, seed/bootstrap scripts, and role-changing audit events.',
    ],
    safeResponse: [
      'Do not reinterpret the unexpected role as owner or sub-admin.',
      'Correct the row only after verifying the intended person and approved role, with an audit trail.',
    ],
    severity: 'critical',
  },
];

const CATEGORY_DIAGNOSTICS: Record<string, { checks: string[]; caution: string }> = {
  organize: {
    checks: [
      'Check page count, page index conventions, selected ranges, ordering, bookmark/TOC availability, and range overlap/gaps.',
      'For thumbnail/reorder UI, check PDF render worker and page preview load separately from export.',
      'For ZIP/multi-file output, check file count, duplicate names, ZIP generation, and downloaded archive contents.',
    ],
    caution: 'Textbook detection is a suggestion: validate boundaries and compare the first/last page of every exported section. When initial text extraction identifies a scanned/low-text PDF, the first Analyze & Detect Units action routes it through browser OCR; use Run OCR Recognition to retry with another language when needed.',
  },
  optimize: {
    checks: [
      'For compression, compare the output bytes and measured size; this implementation may only re-serialize PDF structure and may not shrink embedded images.',
      'For repair, confirm the exact supported recoverable condition; a damaged XREF table or lost page stream is not guaranteed recoverable.',
      'For OCR, check worker download, language-data availability, scan quality, page count, rendered pixel limits, browser memory, and transcript/PDF output separately.',
    ],
    caution: 'OCR and Repair PDF are Beta. Verify language support and documented page/pixel limits. For recognized Ethiopic/Amharic text, OCR PDF attempts to embed the bundled Noto Sans Ethiopic font and checks that the Ethiopic character sequence extracted from the generated PDF exactly matches the sequence recognized by OCR; if the sequences differ, the UTF-8 transcript remains the complete text deliverable.',
  },
  'convert-to': {
    checks: [
      'Check the actual source format and accepted MIME/extension; test one small input file before a batch.',
      'Inspect font embedding, page size/orientation, image dimensions, Office package validity, and any unsupported legacy format.',
      'Verify output page count, text readability, images, tables, fonts and download integrity in an independent viewer.',
    ],
    caution: 'Conversion can reflow layout. Do not promise pixel-identical Office-to-PDF output unless that exact format/layout is validated.',
  },
  'convert-from': {
    checks: [
      'Check source PDF parsing, page count, embedded fonts/images, text layer availability, and conversion-worker execution.',
      'For image output, verify resolution, page selection, image dimensions, and archive/download behavior.',
      'For spreadsheet/slide/document output, verify row/column structure, text extraction, table boundaries, fonts, and whether slide artwork is image-based.',
    ],
    caution: 'PDF exports may reconstruct content. PDF-to-PowerPoint may create image-based slide artwork rather than editable native shapes; verify actual editability before promising it.',
  },
  edit: {
    checks: [
      'Check that page indexes and rotation state agree between preview and exported document.',
      'For crop/watermark/page numbering/annotations, validate coordinates at different page sizes and rotations.',
      'Open the exported PDF and confirm overlays are on the intended pages and no original content was unexpectedly clipped.',
    ],
    caution: 'If preview looks correct but export differs, reproduce with one-page synthetic files at multiple page sizes and rotations before changing coordinate transforms.',
  },
  security: {
    checks: [
      'For Protect/Unlock, verify the supported PDF encryption mode, exact password handling, and that the output opens/closes as expected.',
      'For visible signing, verify signature placement and page output; distinguish visual stamps from certificate-backed digital signatures.',
      'For redaction, inspect every output page and confirm pixels/content are not merely visually covered when true removal is required.',
    ],
    caution: 'Sign PDF is a visible signature appearance, not a certificate-backed cryptographic digital signature. Secure PDF Redaction is experimental rasterization and is not a certified legal/forensic workflow.',
  },
  intelligence: {
    checks: [
      'Check whether the workflow is truly browser-local or calls a server AI route; inspect the model/worker download and entitlement path separately.',
      'Verify active Pro/Admin access, feature flags, quota reservation/settlement, model routing, timeout, and offline fallback.',
      'Check supported source text/language, selectable text versus scanned image, and whether the generated result preserves the required layout.',
    ],
    caution: 'AI/translation beta results must not be described as full translation or layout-preserving unless the current implementation and a real output test prove that capability. NVIDIA trial endpoints accept synthetic evaluation only.',
  },
};

export function buildOwnerToolDiagnostics(): OwnerToolDiagnostic[] {
  return buildManualCatalog().map((tool) => {
    const category = CATEGORY_DIAGNOSTICS[tool.categoryId] || CATEGORY_DIAGNOSTICS.organize;
    return {
      ...tool,
      route: '/tools/' + tool.slug,
      diagnosticChecks: [
        'Confirm this slug is still published and that the visitor is entitled to use it. Compare the live route with its access banner and current feature flag.',
        'Confirm the input format and file signature, then reproduce with the smallest supported synthetic file. Record browser, file size, page count, and exact failed action.',
        ...category.checks,
        'Inspect browser console and Network for worker, JavaScript chunk, WASM, font/language data, and download failures. Check for memory exhaustion on large jobs.',
        'Validate the downloaded output in an independent viewer and confirm quota/usage settlement. Do not infer success from a completed spinner alone.',
      ],
      categoryCaution: category.caution,
    };
  });
}
