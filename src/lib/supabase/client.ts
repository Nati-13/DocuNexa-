import { createBrowserClient } from '@supabase/ssr';
import { Database } from './types';
import { assertBrowserDatabaseAccessSafety, classifySupabaseKey } from './envGuard';

export function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    '';

  // Browser clients may only use a Supabase publishable key or legacy anon JWT.
  // A service_role JWT or sb_secret_* key is rejected before client initialization.
  if (process.env.DOCUNEXA_TEST_ENV !== 'true' && classifySupabaseKey(key) !== 'public') {
    throw new Error('[CRITICAL_SECURITY_BOUNDARY] Browser Supabase client requires a public publishable/anon key.');
  }

  // Client-side browser configuration guard: fail closed if production is targeted locally or on preview.
  assertBrowserDatabaseAccessSafety(url, 'createClient');

  return createBrowserClient<Database>(url, key);
}
