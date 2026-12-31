import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migration = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20261230174500_remove_direct_ai_usage_ledger_select_policy.sql'),
  'utf8',
);
const ledger = readFileSync(
  resolve(process.cwd(), 'src/lib/ai/usageLedger.ts'),
  'utf8',
);

assert.match(
  migration,
  /DROP POLICY IF EXISTS "Users can view own ai usage ledger"\s+ON public\.ai_usage_ledger/i,
  'The obsolete authenticated SELECT policy must be removed',
);
assert.match(
  migration,
  /REVOKE TRUNCATE ON TABLE public\.ai_usage_ledger FROM service_role/i,
  'The server-side usage ledger must not be truncatable by the service role',
);
assert.match(
  ledger,
  /createAdminSupabaseClient\(\)/,
  'The AI ledger must keep using the server-only Supabase client',
);
assert.match(
  ledger,
  /\.rpc\(functionName, args\)/,
  'Persistent AI ledger operations must continue through the controlled RPC interface',
);
assert.doesNotMatch(
  ledger,
  /\.from\(['"]ai_usage_ledger['"]\)/,
  'The application must not read or write the AI ledger directly from the table',
);

console.log('PASS: the AI usage ledger has no unused authenticated direct-read policy.');
console.log('PASS: application usage accounting continues through server-side RPC calls.');
