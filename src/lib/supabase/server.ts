import 'server-only';
import { createServerClient } from '@supabase/ssr';
import { createClient as createSupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import { Database, Profile } from './types';
import {
  assertDatabaseAccessSafety,
  assertServerDatabaseAccessSafety,
  assertBrowserDatabaseAccessSafety,
  extractSupabaseProjectRef,
  isGenuineProductionDeployment,
  isGenuineProductionServerDeployment,
  classifySupabaseKey,
  PRODUCTION_SUPABASE_PROJECT_REF,
  STAGING_SUPABASE_PROJECT_REF,
} from './envGuard';

export {
  assertDatabaseAccessSafety,
  assertServerDatabaseAccessSafety,
  assertBrowserDatabaseAccessSafety,
  extractSupabaseProjectRef,
  isGenuineProductionDeployment,
  isGenuineProductionServerDeployment,
  PRODUCTION_SUPABASE_PROJECT_REF,
  STAGING_SUPABASE_PROJECT_REF,
};

let mockServerClient: any = null;

/**
 * Injects a mock server Supabase client for testing environments.
 */
export function setMockServerSupabaseClient(client: any) {
  if (
    (process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production') &&
    process.env.DOCUNEXA_TEST_ENV !== 'true'
  ) {
    return;
  }
  mockServerClient = client;
}

export async function createServerSupabaseClient() {
  if (mockServerClient) {
    return mockServerClient;
  }

  let cookieStore: any = null;
  try {
    cookieStore = await cookies();
  } catch {
    // Graceful fallback when invoked outside Next.js request scope (e.g. unit tests, CLI scripts)
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    '';

  if (
    classifySupabaseKey(key) !== 'public' &&
    process.env.DOCUNEXA_TEST_ENV !== 'true'
  ) {
    throw new Error('[CRITICAL_SECURITY_BOUNDARY] Server session client requires a public publishable/anon key.');
  }

  // Environment and project ref security guard: fail closed if production is targeted locally.
  assertDatabaseAccessSafety(url, 'createServerSupabaseClient');

  return createServerClient<Database>(url, key, {
    cookies: {
      getAll() {
        return cookieStore ? cookieStore.getAll() : [];
      },
      setAll(cookiesToSet) {
        try {
          if (cookieStore) {
            cookiesToSet.forEach(({ name, value, options }) =>
              cookieStore.set(name, value, options)
            );
          }
        } catch {
          // The `setAll` method was called from a Server Component.
          // This can be ignored if you have middleware refreshing user sessions.
        }
      },
    },
  });
}

/**
 * Server-only privileged admin client for webhook fulfillment and security-critical updates.
 * NEVER expose to the browser.
 */
let mockAdminClient: any = null;

/**
 * Injects a mock admin client for testing environments. Pass null to restore default behavior.
 * Strictly blocked in production environments to prevent test bypass, unless in test environment.
 */
export function setMockAdminSupabaseClient(client: any) {
  if (
    (process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production') &&
    process.env.DOCUNEXA_TEST_ENV !== 'true'
  ) {
    return;
  }
  mockAdminClient = client;
}

/**
 * Creates a lightweight chainable mock Supabase client for unit test suites.
 */
export function createMockAdminSupabaseClient() {
  const chain: any = {
    select: () => chain,
    insert: () => Promise.resolve({ data: null, error: null }),
    update: () => chain,
    upsert: () => Promise.resolve({ data: null, error: null }),
    delete: () => chain,
    filter: () => chain,
    eq: () => chain,
    neq: () => chain,
    gt: () => chain,
    gte: () => chain,
    lt: () => chain,
    lte: () => chain,
    is: () => chain,
    in: () => chain,
    or: () => chain,
    order: () => chain,
    limit: () => chain,
    single: () => Promise.resolve({ data: null, error: null }),
    maybeSingle: () => Promise.resolve({ data: null, error: null }),
    then: (resolve: any) => Promise.resolve({ data: [], error: null }).then(resolve),
  };

  return {
    from: (_table: string) => chain,
    rpc: (_fn: string, _args?: any) => Promise.resolve({ data: null, error: null }),
    auth: {
      admin: {
        listUsers: async () => ({ data: { users: [] }, error: null }),
        getUserById: async (id: string) => ({ data: { user: { id } }, error: null }),
        updateUserById: async (id: string) => ({ data: { user: { id } }, error: null }),
        deleteUser: async () => ({ data: null, error: null }),
      },
    },
  };
}

export function createAdminSupabaseClient(): ReturnType<typeof createSupabaseClient<Database>> {
  // Privileged access is forbidden in the browser, including when a test mock is installed.
  if (typeof window !== 'undefined') {
    throw new Error('[CRITICAL_SECURITY_BOUNDARY] Privileged Supabase client cannot run in a browser.');
  }

  // Test mock injection is strictly prioritized for isolated unit test suites
  if (mockAdminClient) {
    return mockAdminClient as any;
  }

  // Safety invariant: In automated test environment, NEVER allow live Supabase connections
  if (process.env.DOCUNEXA_TEST_ENV === 'true') {
    throw new Error(
      '[CRITICAL SECURITY INVARIANT VIOLATION] Attempted to create real Supabase client during automated test execution without mock injection!'
    );
  }

  const accidentallyPublicSecret = [
    'NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY',
    'NEXT_PUBLIC_SUPABASE_SECRET_KEY',
    'NEXT_PUBLIC_SUPABASE_ADMIN_KEY',
  ].some((keyName) => Boolean(process.env[keyName]));
  if (accidentallyPublicSecret) {
    throw new Error('[CRITICAL_SECURITY_BOUNDARY] A privileged Supabase key is configured with a NEXT_PUBLIC_ prefix. Remove it from Vercel immediately.');
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const serviceKey =
    process.env.SUPABASE_SECRET_KEY ||
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    '';

  if (classifySupabaseKey(serviceKey) !== 'secret') {
    throw new Error('A valid server-only Supabase secret/service_role key is required for privileged operations.');
  }

  // Environment and project ref security guard: fail closed if production is targeted locally
  assertDatabaseAccessSafety(url, 'createAdminSupabaseClient');

  return createSupabaseClient<Database>(url, serviceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}

/**
 * Helper to fetch current authenticated user profile from Supabase.
 * Checks server auth session and returns profile data.
 */
async function trackCurrentProfileResolutionError(
  code: 'AUTH_USER_LOOKUP_FAILED' | 'AUTH_PROFILE_LOOKUP_FAILED' | 'AUTH_PROFILE_RESOLUTION_EXCEPTION',
  details: Record<string, unknown> = {},
): Promise<void> {
  try {
    // Dynamic import avoids a static module cycle: errorTracker uses this module
    // to obtain its privileged server-only Supabase client.
    const { recordSystemError } = await import('@/lib/monitoring/errorTracker');
    await recordSystemError({
      source: 'database',
      severity: 'error',
      code,
      message: code === 'AUTH_USER_LOOKUP_FAILED'
        ? 'The Supabase Auth user lookup failed while resolving the current profile.'
        : code === 'AUTH_PROFILE_LOOKUP_FAILED'
          ? 'The authenticated user profile lookup failed.'
          : 'The authenticated user profile resolver threw an exception.',
      route: '/api/auth/me',
      details,
    });
  } catch {
    console.error('[DocuNexa profile resolver] monitoring unavailable');
  }
}

export async function getCurrentProfile(): Promise<Profile | null> {
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError) {
      // A missing session is an ordinary guest state; other Auth failures are
      // service errors and must be visible in Admin monitoring, not silently
      // indistinguishable from a signed-out visitor.
      if ((userError as { name?: string }).name === 'AuthSessionMissingError' && !user) {
        return null;
      }

      await trackCurrentProfileResolutionError('AUTH_USER_LOOKUP_FAILED', {
        authCode: (userError as { code?: string }).code || 'AUTH_USER_LOOKUP_FAILED',
      });
      return null;
    }

    if (!user) return null;

    // Fail-closed protection: reject access if account has administrative failure flags in app_metadata
    // NOTE: app_metadata is strictly server-managed and cannot be altered or forged by client users
    const appMeta = user.app_metadata || {};
    if (appMeta.consent_persistence_failed === true || appMeta.registration_failed === true) {
      return null;
    }

    // Distinguish a genuinely absent profile (brief trigger/replication race) from
    // a database outage. Only the absent-row case may receive the temporary Free
    // fallback; a failed query must not silently erase the user's real entitlement.
    const { data: profile, error: profileError } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', user.id)
      .maybeSingle();

    if (profileError) {
      await trackCurrentProfileResolutionError(
        'AUTH_PROFILE_LOOKUP_FAILED',
        { databaseCode: profileError.code || 'PROFILE_LOOKUP_FAILED' },
      );
      return null;
    }

    if (!profile) {
      // Return basic user info with default free plan only when the profile row is
      // genuinely absent, not when the database failed to answer the query.
      return {
        id: user.id,
        email: user.email || '',
        plan: 'free',
        created_at: user.created_at || new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
    }

    return profile;
  } catch (error) {
    await trackCurrentProfileResolutionError(
      'AUTH_PROFILE_RESOLUTION_EXCEPTION',
      { errorType: error instanceof Error ? error.name : 'UNKNOWN' },
    );
    return null;
  }
}

/**
 * Validates and retrieves server-side authenticated JWT claims using PKCE & cryptographic verification.
 */
export async function getServerAuthClaims(): Promise<Record<string, any> | null> {
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase.auth.getClaims();
    if (error || !data || !data.claims) {
      return null;
    }
    return data.claims;
  } catch {
    return null;
  }
}

/**
 * Authoritative check whether the user has a durable legal acceptance record in public.legal_acceptances.
 * Does NOT rely on user-editable user_metadata.
 */
export async function hasUserAcceptedCurrentTerms(userId: string): Promise<boolean> {
  if (!userId) return false;
  try {
    const supabase = await createServerSupabaseClient();
    const { data, error } = await supabase
      .from('legal_acceptances')
      .select('id')
      .eq('user_id', userId)
      .limit(1)
      .maybeSingle();

    if (!error && data) {
      return true;
    }

    // Fallback verification using service_role client for robust SSR / API consistency
    const admin = createAdminSupabaseClient();
    const { data: adminData } = await admin
      .from('legal_acceptances')
      .select('id')
      .eq('user_id', userId)
      .limit(1)
      .maybeSingle();

    return !!adminData;
  } catch {
    return false;
  }
}
