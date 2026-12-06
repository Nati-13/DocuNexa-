import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const sql = readFileSync(
  new URL('../supabase/migrations/20261206090000_harden_atomic_rate_limit_function.sql', import.meta.url),
  'utf8'
);

assert.match(sql, /create or replace function public\.check_rate_limit/i);
assert.match(sql, /security definer/i);
assert.match(sql, /set search_path\s*=\s*''/i, 'SECURITY DEFINER function must use an empty search_path.');
assert.match(sql, /insert into public\.rate_limits as rl/i);
assert.match(sql, /on conflict \(key\) do update/i, 'First-use rate limiting must use one atomic upsert.');
assert.match(sql, /return v_count <= p_max_requests/i);
assert.match(sql, /p_window_seconds > 31536000/i, 'Rate-limit windows must have a finite one-year upper bound.');
assert.match(sql, /revoke all on function public\.check_rate_limit\(text, integer, integer\) from public/i);
assert.match(sql, /revoke all on function public\.check_rate_limit\(text, integer, integer\) from anon/i);
assert.match(sql, /revoke all on function public\.check_rate_limit\(text, integer, integer\) from authenticated/i);
assert.match(sql, /grant execute on function public\.check_rate_limit\(text, integer, integer\) to service_role/i);
assert.doesNotMatch(sql, /select \* into v_record from public\.rate_limits where key = p_key for update/i,
  'The missing-key SELECT FOR UPDATE race must not be reintroduced.');

console.log('PASS: atomic rate-limit migration uses a hardened SECURITY DEFINER path, a single upsert, bounded counter updates, and service_role-only execution.');
