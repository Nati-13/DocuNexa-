import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const migrationPath = 'supabase/migrations/20261230132743_reconcile_payment_receipt_table_privileges.sql';
const migration = readFileSync(resolve(process.cwd(), migrationPath), 'utf8');
const listRoute = readFileSync(
  resolve(process.cwd(), 'src/app/api/account/receipts/route.ts'),
  'utf8',
);
const downloadRoute = readFileSync(
  resolve(process.cwd(), 'src/app/api/account/receipts/[receiptId]/download/route.ts'),
  'utf8',
);

assert.match(
  migration,
  /REVOKE ALL PRIVILEGES ON TABLE public\.payment_receipts\s+FROM PUBLIC, anon, authenticated/i,
  'PUBLIC, anon and authenticated must not retain direct write/truncate privileges',
);
assert.match(
  migration,
  /GRANT SELECT ON TABLE public\.payment_receipts TO authenticated/i,
  'Authenticated customers retain the SELECT capability gated by the owner-only RLS policy',
);
assert.match(
  readFileSync(
    resolve(process.cwd(), 'supabase/migrations/20261230190000_deny_service_role_receipt_truncate.sql'),
    'utf8',
  ),
  /REVOKE TRUNCATE ON TABLE public\.payment_receipts FROM service_role/i,
  'The backend service role must not be able to truncate the payment receipt ledger',
);
assert.doesNotMatch(
  migration,
  /GRANT\s+(?:INSERT|UPDATE|DELETE|TRUNCATE)\b/i,
  'The migration must not grant client-side mutation privileges',
);
const truncateGuard = readFileSync(
  resolve(process.cwd(), 'supabase/migrations/20261231180000_prevent_payment_receipts_truncate.sql'),
  'utf8',
);
assert.match(
  truncateGuard,
  /REVOKE TRUNCATE ON TABLE public\\.payment_receipts[\\s\\S]*?FROM PUBLIC, anon, authenticated, service_role/i,
  'No application role should retain direct TRUNCATE privileges on the receipt ledger',
);
assert.match(
  truncateGuard,
  /SET search_path = pg_catalog/i,
  'The TRUNCATE trigger function must use a fixed system-only search_path',
);
assert.match(
  truncateGuard,
  /ERRCODE = '42501'/i,
  'The trigger must reject TRUNCATE using an insufficient-privilege error',
);
assert.match(
  truncateGuard,
  /CREATE TRIGGER trg_payment_receipts_block_truncate\\s+BEFORE TRUNCATE ON public\\.payment_receipts[\\s\\S]*?EXECUTE FUNCTION public\\.prevent_payment_receipts_truncate\\(\\);/i,
  'The receipt ledger must have an enabled BEFORE TRUNCATE guard',
);
assert.match(
  truncateGuard,
  /REVOKE ALL ON FUNCTION public\\.prevent_payment_receipts_truncate\\(\\)[\\s\\S]*?FROM PUBLIC, anon, authenticated/i,
  'The trigger function must not be directly callable by untrusted client roles',
);
assert.match(
  listRoute,
  /createAdminSupabaseClient\(\)[\s\S]*?\.from\('payment_receipts'\)[\s\S]*?\.eq\('user_id',\s*user\.id\)/,
  'Receipt listing remains server-side and scoped to the verified user ID',
);
assert.match(
  downloadRoute,
  /createAdminSupabaseClient\(\)[\s\S]*?\.from\('payment_receipts'\)[\s\S]*?\.eq\('user_id',\s*user\.id\)/,
  'Receipt download lookup remains server-side and scoped to the verified user ID',
);

console.log('PASS: payment_receipts grants authenticated customers SELECT only.');
console.log('PASS: all application writes and download lookups remain server-side service_role operations.');
