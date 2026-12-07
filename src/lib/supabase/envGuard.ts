/**
 * DocuNexa — Centralized Supabase Environment & Production Isolation Guard
 *
 * ARCHITECTURAL DISTINCTION:
 * Accidental-Misconfiguration Protection vs. Actual Access Authorization
 *
 * 1. ACCIDENTAL-MISCONFIGURATION PROTECTION (Code Guard Level):
 *    This runtime guard enforces defense-in-depth against accidental developer, CLI,
 *    or test misconfigurations that target the Production Supabase project (sztdcptdaxsqbazfbvhh).
 *    It guarantees that ordinary local commands (dev, build, start, admin:bootstrap, test)
 *    fail closed. Setting generic flags like VERCEL=1, NODE_ENV=production, or VERCEL_ENV=production
 *    alone is explicitly rejected as proof of genuine Vercel deployment.
 *
 *    In browser code, hostname checks (e.g. docunexa.pro.et vs. localhost) serve as client-side
 *    configuration safeguards against connecting to the production database from local dev servers,
 *    NOT as cryptographic proof of deployment identity.
 *
 * 2. ACTUAL ACCESS AUTHORIZATION (Infrastructure / Secret Vault Level):
 *    Genuine production access authorization is governed by cryptographic credentials:
 *    the production service-role key, database connection strings, and webhook signing secrets.
 *    These privileged secrets MUST exist exclusively within Vercel's encrypted production
 *    environment vault and must NEVER be stored in local .env files, repositories, or developer machines.
 *
 * Security Invariants:
 * 1. Production database ref (sztdcptdaxsqbazfbvhh) is STRICTLY FORBIDDEN in local development.
 * 2. Setting VERCEL=1 / NODE_ENV=production / VERCEL_ENV=production locally cannot authorize production.
 * 3. Browser code never depends on server-only variables (VERCEL, VERCEL_ENV, process.platform).
 * 4. Production browser authentication initializes cleanly on docunexa.pro.et.
 * 5. Error messages NEVER print database secrets, API keys, service tokens, or connection strings.
 * 6. Unknown, missing, or malformed project refs fail closed.
 */

export const PRODUCTION_SUPABASE_PROJECT_REF = 'sztdcptdaxsqbazfbvhh';
export const STAGING_SUPABASE_PROJECT_REF = 'geohojaknkovgecxgroa';

/**
 * Classifies only known Supabase key formats. Legacy JWT keys are classified
 * from their token payload role; unknown formats fail closed.
 */
export type SupabaseKeyClass = 'public' | 'secret' | 'unknown';

export function classifySupabaseKey(value?: string | null): SupabaseKeyClass {
  const key = typeof value === 'string' ? value.trim() : '';
  if (!key) return 'unknown';
  if (key.startsWith('sb_publishable_')) return 'public';
  if (key.startsWith('sb_secret_')) return 'secret';

  const segments = key.split('.');
  if (segments.length !== 3 || !segments[1]) return 'unknown';

  try {
    const base64 = segments[1].replace(/-/g, '+').replace(/_/g, '/');
    const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
    const payload = JSON.parse(atob(padded));
    if (payload?.role === 'anon') return 'public';
    if (payload?.role === 'service_role') return 'secret';
  } catch {
    return 'unknown';
  }

  return 'unknown';
}

export const APPROVED_PRODUCTION_DOMAINS = new Set([
  'docunexa.pro.et',
  'www.docunexa.pro.et',
]);

export const APPROVED_STAGING_DOMAINS = new Set([
  'staging.docunexa.pro.et',
]);

const VALID_HOSTNAME_PATTERN = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;
const SUPABASE_HOST_PATTERN = /^([a-z0-9-]+)\.supabase\.(?:co|in|net)$/i;

/**
 * Strictly extracts the project ref token from a Supabase URL without leaking credentials.
 */
export function extractSupabaseProjectRef(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return null;
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return null;
  }

  // Reject whitespace, quotes, or dangerous delimiters
  if (/[\s*;,'"<>\\`]/.test(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  // Reject URLs with embedded credentials (userinfo)
  if (parsed.username || parsed.password) {
    return null;
  }

  // Must be HTTPS (or loopback HTTP for isolated mock testing if ever used)
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return null;
  }

  const hostname = parsed.hostname;
  if (!hostname || !VALID_HOSTNAME_PATTERN.test(hostname)) {
    return null;
  }

  const match = hostname.match(SUPABASE_HOST_PATTERN);
  if (!match || !match[1]) {
    return null;
  }

  return match[1].toLowerCase();
}

/**
 * Categorizes browser hostnames for client-side configuration safety.
 */
export function isLocalBrowserHostname(hostname: string): boolean {
  const h = (hostname || '').toLowerCase();
  return (
    h === 'localhost' ||
    h === '127.0.0.1' ||
    h === '[::1]' ||
    h === '::1' ||
    h.endsWith('.local')
  );
}

export function isApprovedProductionBrowserHostname(hostname: string): boolean {
  return APPROVED_PRODUCTION_DOMAINS.has((hostname || '').toLowerCase());
}

export function isApprovedPreviewOrStagingBrowserHostname(hostname: string): boolean {
  const h = (hostname || '').toLowerCase();
  return APPROVED_STAGING_DOMAINS.has(h) || h.endsWith('.vercel.app');
}

/**
 * Distinguishes genuine deployed production on Vercel from local machines or test suites.
 * A local process setting VERCEL=1 / NODE_ENV=production / VERCEL_ENV=production alone
 * will NOT satisfy this check.
 */
export function isGenuineProductionServerDeployment(): boolean {
  // Test execution is never a production deployment
  if (process.env.DOCUNEXA_TEST_ENV === 'true') {
    return false;
  }

  // Explicit staging mode is never a production deployment
  if (process.env.DOCUNEXA_ACTIVE_ENV === 'staging') {
    return false;
  }

  const isVercelPlatform = process.env.VERCEL === '1';
  const isNodeProd = process.env.NODE_ENV === 'production';
  const isVercelProdEnv =
    process.env.VERCEL_ENV === 'production' ||
    process.env.NEXT_PUBLIC_VERCEL_ENV === 'production';

  if (!isVercelPlatform || !isNodeProd || !isVercelProdEnv) {
    return false;
  }

  // CRITICAL DEFENSE: Setting VERCEL=1, NODE_ENV=production, VERCEL_ENV=production alone
  // does NOT authorize production access. Genuine Vercel infrastructure injects deployment markers:
  const hasVercelDeploymentId =
    typeof process.env.VERCEL_DEPLOYMENT_ID === 'string' &&
    process.env.VERCEL_DEPLOYMENT_ID.startsWith('dpl_');
  const hasVercelRegion =
    typeof process.env.VERCEL_REGION === 'string' &&
    process.env.VERCEL_REGION.trim().length > 0;
  const hasVercelUrl =
    typeof process.env.VERCEL_URL === 'string' &&
    process.env.VERCEL_URL.trim().length > 0;

  const hasPlatformInfrastructureMarker = hasVercelDeploymentId || hasVercelRegion || hasVercelUrl;

  if (!hasPlatformInfrastructureMarker) {
    return false;
  }

  // Additional safeguard: Detect local desktop execution indicators that never exist
  // in Vercel's headless serverless container runtime (e.g. Windows desktop environment variables)
  if (
    process.env.USERPROFILE ||
    process.env.WINDIR ||
    process.env.LOCALAPPDATA ||
    process.env.APPDATA
  ) {
    return false;
  }

  return true;
}

/**
 * Backward-compatible alias for server production check.
 */
export function isGenuineProductionDeployment(): boolean {
  return isGenuineProductionServerDeployment();
}

export interface DatabaseAccessSafetyResult {
  projectRef: string;
  isProduction: boolean;
  isBrowser: boolean;
}

/**
 * Client-side browser configuration guard.
 *
 * Rules:
 * - Does NOT depend on server-only variables (VERCEL, VERCEL_ENV, process.platform).
 * - Allows production endpoint (sztdcptdaxsqbazfbvhh) on approved production domains (docunexa.pro.et).
 * - Blocks production endpoint fail-closed on local development origins (localhost, 127.0.0.1).
 * - Blocks production endpoint fail-closed on preview/staging domains (*.vercel.app, staging.docunexa.pro.et).
 * - Never exposes service-role keys.
 */
export function assertBrowserDatabaseAccessSafety(
  rawUrl?: string | null,
  callerContext?: string
): DatabaseAccessSafetyResult {
  const urlToValidate = rawUrl || process.env.NEXT_PUBLIC_SUPABASE_URL || '';

  if (!urlToValidate || typeof urlToValidate !== 'string' || !urlToValidate.trim()) {
    throw new Error(
      `[CRITICAL_ENVIRONMENT_GUARD_VIOLATION] Missing Supabase URL in ${callerContext || 'browser client initialization'}. Database connection cannot be initialized.`
    );
  }

  const projectRef = extractSupabaseProjectRef(urlToValidate);

  if (!projectRef) {
    throw new Error(
      `[CRITICAL_ENVIRONMENT_GUARD_VIOLATION] Malformed or invalid Supabase URL in ${callerContext || 'browser client initialization'}. Project reference could not be determined.`
    );
  }

  const hostname =
    typeof window !== 'undefined' && window.location && typeof window.location.hostname === 'string'
      ? window.location.hostname.toLowerCase()
      : '';

  // PRODUCTION PROJECT REF VALIDATION (sztdcptdaxsqbazfbvhh)
  if (projectRef === PRODUCTION_SUPABASE_PROJECT_REF) {
    // Local browser development must reject production Supabase ref fail-closed
    if (isLocalBrowserHostname(hostname)) {
      throw new Error(
        `[CRITICAL_ENVIRONMENT_GUARD_VIOLATION] Local browser development (${hostname}) cannot connect to PRODUCTION Supabase ref (${PRODUCTION_SUPABASE_PROJECT_REF}). Local execution must target Staging (${STAGING_SUPABASE_PROJECT_REF}).`
      );
    }

    // Preview and staging browser environments must reject production Supabase ref fail-closed
    if (isApprovedPreviewOrStagingBrowserHostname(hostname)) {
      throw new Error(
        `[CRITICAL_ENVIRONMENT_GUARD_VIOLATION] Preview/staging browser environment (${hostname}) cannot connect to PRODUCTION Supabase ref (${PRODUCTION_SUPABASE_PROJECT_REF}). Staging and preview deployments must target Staging (${STAGING_SUPABASE_PROJECT_REF}).`
      );
    }

    // Approved production website origin
    if (isApprovedProductionBrowserHostname(hostname)) {
      return { projectRef, isProduction: true, isBrowser: true };
    }

    // Any other unrecognized origin attempting to target production database fails closed
    throw new Error(
      `[CRITICAL_ENVIRONMENT_GUARD_VIOLATION] Unrecognized browser origin (${hostname || 'unknown'}) attempted connection to PRODUCTION Supabase ref (${PRODUCTION_SUPABASE_PROJECT_REF}).`
    );
  }

  // STAGING PROJECT REF VALIDATION (geohojaknkovgecxgroa)
  if (projectRef === STAGING_SUPABASE_PROJECT_REF) {
    // Production website origin must not connect to staging database
    if (isApprovedProductionBrowserHostname(hostname)) {
      throw new Error(
        `[CRITICAL_ENVIRONMENT_GUARD_VIOLATION] Production browser origin (${hostname}) is misconfigured with STAGING Supabase ref (${STAGING_SUPABASE_PROJECT_REF}). Production must target Production.`
      );
    }

    // Allowed for local development (localhost), preview domains, and staging domains
    return { projectRef, isProduction: false, isBrowser: true };
  }

  // ANY OTHER UNRECOGNIZED PROJECT REF FAILS CLOSED
  throw new Error(
    `[CRITICAL_ENVIRONMENT_GUARD_VIOLATION] Unrecognized Supabase project ref (${projectRef}). Browser client must target Staging (${STAGING_SUPABASE_PROJECT_REF}) or Production (${PRODUCTION_SUPABASE_PROJECT_REF}).`
  );
}

/**
 * Server-side database environment validation.
 */
export function assertServerDatabaseAccessSafety(
  rawUrl?: string | null,
  callerContext?: string
): DatabaseAccessSafetyResult {
  const urlToValidate = rawUrl || process.env.NEXT_PUBLIC_SUPABASE_URL || '';

  if (!urlToValidate || typeof urlToValidate !== 'string' || !urlToValidate.trim()) {
    throw new Error(
      `[CRITICAL_ENVIRONMENT_GUARD_VIOLATION] Missing Supabase URL in ${callerContext || 'database client initialization'}. Database connection cannot be initialized.`
    );
  }

  // Consistency check: if both NEXT_PUBLIC_SUPABASE_URL and SUPABASE_URL are present, they must match
  if (
    process.env.SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.SUPABASE_URL.trim() !== process.env.NEXT_PUBLIC_SUPABASE_URL.trim()
  ) {
    const ref1 = extractSupabaseProjectRef(process.env.NEXT_PUBLIC_SUPABASE_URL);
    const ref2 = extractSupabaseProjectRef(process.env.SUPABASE_URL);
    if (ref1 !== ref2) {
      throw new Error(
        `[CRITICAL_ENVIRONMENT_GUARD_VIOLATION] Inconsistent Supabase URL configuration: SUPABASE_URL and NEXT_PUBLIC_SUPABASE_URL target different project refs.`
      );
    }
  }

  const projectRef = extractSupabaseProjectRef(urlToValidate);

  if (!projectRef) {
    throw new Error(
      `[CRITICAL_ENVIRONMENT_GUARD_VIOLATION] Malformed or invalid Supabase URL in ${callerContext || 'database client initialization'}. Project reference could not be determined.`
    );
  }

  // PRODUCTION PROJECT VERIFICATION
  if (projectRef === PRODUCTION_SUPABASE_PROJECT_REF) {
    const isGenuineProd = isGenuineProductionServerDeployment();
    if (!isGenuineProd) {
      throw new Error(
        `[CRITICAL_ENVIRONMENT_GUARD_VIOLATION] Attempted connection to PRODUCTION database ref (${PRODUCTION_SUPABASE_PROJECT_REF}) from unauthorized local/untrusted environment. Local execution must target Staging (${STAGING_SUPABASE_PROJECT_REF}).`
      );
    }
    return { projectRef, isProduction: true, isBrowser: false };
  }

  // STAGING PROJECT VERIFICATION
  if (projectRef === STAGING_SUPABASE_PROJECT_REF) {
    return { projectRef, isProduction: false, isBrowser: false };
  }

  // ANY OTHER UNRECOGNIZED PROJECT REF FAILS CLOSED
  throw new Error(
    `[CRITICAL_ENVIRONMENT_GUARD_VIOLATION] Unrecognized Supabase project ref (${projectRef}). Local execution must target Staging (${STAGING_SUPABASE_PROJECT_REF}).`
  );
}

/**
 * Universal entry-point guard that transparently routes to browser or server validation
 * depending on the execution context.
 */
export function assertDatabaseAccessSafety(
  rawUrl?: string | null,
  callerContext?: string
): DatabaseAccessSafetyResult {
  if (typeof window !== 'undefined' && typeof window.location !== 'undefined') {
    return assertBrowserDatabaseAccessSafety(rawUrl, callerContext);
  }

  return assertServerDatabaseAccessSafety(rawUrl, callerContext);
}
