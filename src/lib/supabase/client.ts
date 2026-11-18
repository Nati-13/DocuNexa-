import { createBrowserClient } from '@supabase/ssr';
import { Database } from './types';
import { assertBrowserDatabaseAccessSafety } from './envGuard';

export function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    '';

  // Client-side browser configuration guard: fail closed if production is targeted locally or on preview
  assertBrowserDatabaseAccessSafety(url, 'createClient');

  return createBrowserClient<Database>(url, key);
}
