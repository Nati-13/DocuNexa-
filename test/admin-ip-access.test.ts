import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  evaluateIpAccessDryRun,
  evaluateIpAccessEnforcement,
  getTrustedClientIp,
  getIpAccessEnforcementGate,
  ipNetworksOverlap,
  isIpAccessRecoveryPath,
  parseRecoveryAllowlist,
  ipMatchesNetwork,
  isSafeIpAccessNetwork,
  parseIpAddress,
  parseIpNetwork,
} from '../src/lib/security/ipNetwork';
import { normalizeIpAccessRules } from '../src/lib/security/ipAccessMonitor';

const v4 = parseIpAddress('192.0.2.17');
assert.equal(v4?.family, 4);
assert.equal(v4?.normalized, '192.0.2.17');
assert.equal(parseIpAddress('::ffff:192.0.2.17')?.family, 4,
  'IPv4-mapped IPv6 must normalize to IPv4 to preserve rule parity');
assert.equal(parseIpAddress('::ffff:c000:211')?.normalized, '192.0.2.17');

const compressed = parseIpAddress('2001:db8::1');
const expanded = parseIpAddress('2001:0db8:0000:0000:0000:0000:0000:0001');
assert.equal(compressed?.family, 6);
assert.equal(compressed?.value, expanded?.value, 'IPv6 compressed and expanded forms must normalize to the same address');
assert.equal(compressed?.normalized, '2001:db8::1');

assert.equal(parseIpAddress('192.0.2.999'), null);
assert.equal(parseIpAddress('2001:db8:::1'), null);
assert.equal(parseIpAddress('2001:db8::1%eth0'), null);
assert.equal(parseIpAddress('[2001:db8::1]'), null);
assert.equal(parseIpAddress('192.0.02.1'), null);

assert.equal(ipMatchesNetwork('192.0.2.17', '192.0.2.0/24'), true);
assert.equal(ipMatchesNetwork('192.0.3.17', '192.0.2.0/24'), false);
assert.equal(ipMatchesNetwork('192.0.2.17', '192.0.2.17/32'), true);
assert.equal(ipMatchesNetwork('2001:db8:abcd::5', '2001:db8::/32'), true);
assert.equal(ipMatchesNetwork('2001:db9::5', '2001:db8::/32'), false);
assert.equal(ipMatchesNetwork('192.0.2.17', '2001:db8::/32'), false);

assert.equal(parseIpNetwork('192.0.2.17/24')?.network, '192.0.2.0/24');
assert.equal(parseIpNetwork('2001:db8:0:1::1/64')?.network, '2001:db8:0:1::/64');
assert.equal(parseIpNetwork('192.0.2.0/33'), null);
assert.equal(parseIpNetwork('192.0.2.0/-1'), null);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('0.0.0.0/0')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('192.0.2.0/24')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('198.51.100.0/24')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('203.0.113.0/24')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('192.88.99.0/24')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('2001:db8::/32')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('2001:10::/28')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('64:ff9b:1::/48')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('100::/64')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('2002::/32')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('2001:db8::/24')!), false);

const productionHeaders = new Headers({
  'x-forwarded-for': '203.0.113.88',
  'cf-connecting-ip': '198.51.100.17',
});
assert.equal(
  getTrustedClientIp(productionHeaders, true, ''),
  null,
  'Production must not trust X-Forwarded-For or Cloudflare headers without an origin trust configuration',
);
productionHeaders.set('x-real-ip', '192.0.2.23');
assert.equal(
  getTrustedClientIp(productionHeaders, true, 'vercel', true),
  '192.0.2.23',
  'Vercel-supplied x-real-ip is the production source for this deployment',
);

const gate = getIpAccessEnforcementGate({
  trustedProxy: 'vercel', approved: 'true', recoveryAllowlist: '8.8.8.8,2001:4860:4860::8888/128', vercelRuntime: true,
});
assert.equal(gate.approved, true);
assert.equal(gate.recoveryNetworks.length, 2);
assert.equal(getIpAccessEnforcementGate({ trustedProxy: 'vercel', approved: 'true', recoveryAllowlist: '10.0.0.1' }).approved, false);
assert.equal(getIpAccessEnforcementGate({ trustedProxy: 'cloudflare', approved: 'true', recoveryAllowlist: '8.8.8.8', vercelRuntime: true }).approved, false);
assert.equal(getIpAccessEnforcementGate({ trustedProxy: 'vercel', approved: 'true', recoveryAllowlist: '8.8.8.8', vercelRuntime: false }).approved, false,
  'A proxy label alone must not enable trust outside a verified Vercel runtime');
assert.equal(getIpAccessEnforcementGate({ trustedProxy: 'vercel', approved: 'false', recoveryAllowlist: '8.8.8.8', vercelRuntime: true }).approved, false);
assert.deepEqual(parseRecoveryAllowlist('8.8.8.8,2001:4860:4860::8888/128').networks, ['8.8.8.8/32','2001:4860:4860::8888/128']);
assert.equal(parseRecoveryAllowlist('8.8.8.8/24').valid, false);
assert.equal(parseRecoveryAllowlist('8.8.8.8,invalid').valid, false);
assert.equal(parseRecoveryAllowlist('203.0.113.9').valid, false,
  'Documentation-only addresses must not be accepted as administrator recovery IPs');
assert.equal(isIpAccessRecoveryPath('/admin/security'), true);
assert.equal(isIpAccessRecoveryPath('/api/admin/security/ip-access'), true);
assert.equal(isIpAccessRecoveryPath('/admin/users'), false);
assert.equal(isIpAccessRecoveryPath('/api/admin/users'), false);
assert.equal(isIpAccessRecoveryPath('/api/cron/receipts'), true);
assert.equal(ipNetworksOverlap(parseIpNetwork('192.0.2.0/24')!,parseIpNetwork('192.0.2.17/32')!), true);
assert.equal(ipNetworksOverlap(parseIpNetwork('192.0.2.0/24')!,parseIpNetwork('192.0.3.0/24')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('10.0.0.0/16')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('127.0.0.1/32')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('192.0.2.0/24')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('198.51.100.0/24')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('203.0.113.0/24')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('192.88.99.0/24')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('2001:db8::/32')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('2001:10::/28')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('64:ff9b:1::/48')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('100::/64')!), false);
assert.equal(isSafeIpAccessNetwork(parseIpNetwork('2002::/32')!), false);

const localHeaders = new Headers({ 'x-forwarded-for': '127.0.0.1, 203.0.113.4' });
assert.equal(getTrustedClientIp(localHeaders, false), '127.0.0.1');

const rules = [
  { id: 'deny-wide', network: '192.0.2.0/24', effect: 'deny' as const, enabled: true },
  { id: 'allow-host', network: '192.0.2.17/32', effect: 'allow' as const, enabled: true },
  { id: 'expired-deny', network: '2001:db8::/32', effect: 'deny' as const, enabled: true, expiresAt: '2020-01-01T00:00:00.000Z' },
  { id: 'disabled-deny', network: '203.0.113.5/32', effect: 'deny' as const, enabled: false },
];

assert.equal(
  evaluateIpAccessDryRun('192.0.2.17', rules, '/tools/split-pdf').status,
  'allowlisted',
  'An allowlist exception must take precedence over a broader deny rule',
);
const denyDecision = evaluateIpAccessDryRun('192.0.2.18', rules, '/api/tools/split-pdf');
assert.equal(denyDecision.status, 'would_block');
assert.equal(denyDecision.ruleId, 'deny-wide');
assert.match(denyDecision.reason, /deny rule matched/i);
assert.equal(evaluateIpAccessDryRun('2001:db8::1', rules, '/').status, 'no_match');
assert.equal(evaluateIpAccessDryRun('203.0.113.5', rules, '/').status, 'no_match');
assert.equal(evaluateIpAccessDryRun(null, rules, '/').status, 'unknown_client');
assert.equal(evaluateIpAccessEnforcement('192.0.2.18', rules, '/tools/split-pdf', gate, 'enforce').action, 'deny');
const deniedApiDecision = evaluateIpAccessEnforcement('192.0.2.18', rules, '/api/tools/split-pdf', gate, 'enforce');
assert.equal(deniedApiDecision.action, 'deny');
assert.equal(deniedApiDecision.action === 'deny' ? deniedApiDecision.statusCode : null, 403,
  'The same deny rule must reject both public page and API requests');
assert.equal(evaluateIpAccessEnforcement('8.8.8.8', rules, '/tools/split-pdf', gate, 'enforce').action, 'pass',
  'A server-configured recovery address must bypass a deny rule');
assert.equal(evaluateIpAccessEnforcement('192.0.2.18', rules, '/tools/split-pdf', gate, 'dry_run').action, 'pass',
  'Dry-run must never deny a request');
const missingSourceDecision = evaluateIpAccessEnforcement(null, rules, '/tools/split-pdf', gate, 'enforce');
assert.equal(missingSourceDecision.action, 'unavailable');
assert.equal(missingSourceDecision.action === 'unavailable' ? missingSourceDecision.statusCode : null, 503,
  'A missing trusted source must fail closed after approval');
const unavailableStoreDecision = evaluateIpAccessEnforcement('192.0.2.18', rules, '/tools/split-pdf', gate, 'unavailable');
assert.equal(unavailableStoreDecision.action, 'unavailable');
assert.equal(unavailableStoreDecision.action === 'unavailable' ? unavailableStoreDecision.statusCode : null, 503,
  'An unavailable rule store must fail closed after approval');
assert.equal(evaluateIpAccessEnforcement(null, rules, '/admin/security', gate, 'unavailable').action, 'pass',
  'The authenticated security recovery route must remain reachable during storage outage');
assert.equal(evaluateIpAccessEnforcement('192.0.2.18', rules, '/tools/split-pdf', getIpAccessEnforcementGate(), 'enforce').action, 'pass',
  'Without explicit operator approval enforcement must remain disabled');
assert.equal(evaluateIpAccessDryRun('192.0.2.18', rules, '/api/admin/security/ip-access').status, 'exempt');
assert.equal(evaluateIpAccessDryRun('192.0.2.18', rules, '/admin/security').status, 'exempt');
assert.equal(evaluateIpAccessDryRun('192.0.2.18', rules, '/admin/users').status, 'would_block',
  'Non-recovery admin routes must be covered by the server enforcement boundary');
assert.equal(evaluateIpAccessDryRun('8.8.8.8', rules, '/', Date.now(), gate.recoveryNetworks).status, 'allowlisted',
  'The static server recovery allowlist must override deny rules');

// Supabase PostgREST returns snake_case; map expires_at before dry-run evaluation.
// The expired /32 would otherwise win over the still-active /24 and suppress its observation.
const postgrestRules = normalizeIpAccessRules([
  {
    id: 'expired-host',
    network: '192.0.2.17/32',
    effect: 'deny',
    enabled: true,
    expires_at: '2020-01-01T00:00:00.000Z',
  },
  {
    id: 'active-range',
    network: '192.0.2.0/24',
    effect: 'deny',
    enabled: true,
    expires_at: null,
  },
  {
    id: 'malformed-row',
    network: '192.0.2.0/24',
    effect: 'deny',
    enabled: true,
  },
]);
assert.equal(postgrestRules.length, 2, 'Malformed database rows must be ignored');
assert.equal(postgrestRules[0].expiresAt, '2020-01-01T00:00:00.000Z');
assert.equal(postgrestRules[1].expiresAt, null);
const expiryDecision = evaluateIpAccessDryRun(
  '192.0.2.17',
  postgrestRules,
  '/',
  Date.parse('2021-01-01T00:00:00.000Z'),
);
assert.equal(expiryDecision.status, 'would_block');
assert.equal(expiryDecision.ruleId, 'active-range', 'Expired specific rules must not shadow active broader rules');

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const migration = read('../supabase/migrations/20261204073756_add_ip_access_monitoring.sql');
const monitor = read('../src/lib/security/ipAccessMonitor.ts');
const middleware = read('../src/middleware.ts');
const adminApi = read('../src/app/api/admin/security/ip-access/route.ts');
const retention = read('../src/app/api/cron/ip-access-retention/route.ts');
const vercel = JSON.parse(read('../vercel.json')) as { crons: Array<{ path: string; schedule: string }> };
const securityPage = read('../src/app/admin/security/page.tsx');
const adminLayout = read('../src/app/admin/layout.tsx');
const glassCss = read('../src/app/globals.css');
const adminUsers = read('../src/app/admin/users/page.tsx');
const adminCoupons = read('../src/app/admin/coupons/page.tsx');
const adminTools = read('../src/app/admin/tools/page.tsx');

assert.match(migration, /client_ip_hash text not null/);
assert.doesNotMatch(migration, /(?:^|\s)(?:client_ip|raw_ip|ip_address)\s+(?:inet|text)/i,
  'The observation table must not persist raw client IP values');
assert.match(migration, /enable row level security/);
assert.match(migration, /to service_role/);
assert.match(migration, /'off', 'dry_run', 'enforce'/);
assert.match(migration, /mode text not null default 'off'/, 'Monitoring must start off until an admin explicitly enables dry-run');
assert.match(migration, /p_client_ip_hash text/);
assert.ok(migration.includes("and effect = 'deny'") && migration.includes("and (expires_at is null or expires_at > timezone"), 'Only active, unexpired deny rules may record observations');
assert.match(monitor, /p_client_ip_hash: hash/);
assert.doesNotMatch(monitor, /p_client_hash:/, 'RPC payload must match the SQL function parameter');
assert.match(monitor, /crypto\.subtle\.importKey[\s\S]*?HMAC[\s\S]*?SHA-256/);
assert.doesNotMatch(monitor, /cf-connecting-ip|x-forwarded-for/i,
  'The monitor must not infer a client IP from untrusted proxy headers');
assert.match(monitor, /decision\.status !== 'would_block'/);
assert.match(monitor, /DOCUNEXA_TEST_ENV === 'true'\) return/);
assert.match(middleware, /return response/);
assert.match(middleware, /enforceIpAccess/);
assert.ok(middleware.includes('event.waitUntil'), 'Middleware schedules telemetry without blocking the response');
assert.match(adminApi, /await requireAdmin\(\)/);
assert.match(adminApi, /mode !== 'off' && mode !== 'dry_run' && mode !== 'enforce'/);
assert.match(adminApi, /IP_ACCESS_ENFORCEMENT_LOCKED/);
assert.match(adminApi, /getIpAccessEnforcementGate/);
assert.match(adminApi, /ipNetworksOverlap/);
assert.match(adminApi, /canEnforce: getIpAccessEnforcementGate/);
assert.match(retention, /30 \* 24 \* 60 \* 60 \* 1000/);
assert.match(retention, /90 \* 24 \* 60 \* 60 \* 1000/);
assert.equal(vercel.crons.find((cron) => cron.path === '/api/cron/ip-access-retention')?.schedule, '0 4 * * *');
assert.match(retention, /count: 'exact'/);
assert.match(retention, /observationsCount/);
assert.match(securityPage, /<IpAccessConsole \/>/);
assert.match(read('../src/components/admin/IpAccessConsole.tsx'), /Client IP source/);
assert.match(read('../src/components/admin/IpAccessConsole.tsx'), /another CDN or reverse proxy/);
assert.match(read('../src/components/admin/IpAccessConsole.tsx'), /required for deny rules/i);
assert.match(adminLayout, /admin-glass-surface/);
assert.match(adminUsers, /role="dialog" aria-modal="true" aria-labelledby="admin-user-dossier-title"/);
assert.match(adminUsers, /admin-glass-surface relative w-full max-w-2xl/);
assert.match(adminCoupons, /role="dialog" aria-modal="true" aria-labelledby="admin-coupon-create-title"/);
assert.match(adminCoupons, /role="dialog" aria-modal="true" aria-labelledby="admin-coupon-edit-title"/);
assert.ok((adminTools.match(/admin-glass-surface/g) || []).length >= 3, 'Admin tool summary cards share the glass surface token');
assert.match(glassCss, /@supports \(\(backdrop-filter:/);
assert.match(glassCss, /prefers-reduced-transparency:\s*reduce/);
assert.match(glassCss, /--admin-glass-blur/);
assert.match(glassCss, /admin-glass-nav-link/);
assert.match(glassCss, /focus-visible/);
assert.match(monitor, /evaluateIpAccessEnforcement/);
assert.match(monitor, /decision\.statusCode/);
assert.match(monitor, /gate\.approved/);
assert.match(monitor, /action === 'deny'/);
assert.match(monitor, /action === 'unavailable'/);
assert.match(migration, /idx_ip_access_rules_active_network_effect/);
assert.match(migration, /ip_access_rules_deny_requires_expiry/);
assert.match(migration, /ip_access_rules_expiry_max_366_days/);
assert.match(migration, /trg_ip_access_audit_append_only/);
assert.match(migration, /IP access audit entries are append-only/);
assert.match(migration, /revoke all on table public.ip_access_rules, public.ip_access_match_observations, public.ip_access_settings/);
assert.match(adminApi, /body\.effect === 'deny' && expiresAt === null/);
assert.match(adminApi, /insertError\.code === '23505'/);


console.log('PASS: dual-stack CIDR parsing, proxy trust, protected ranges, recovery allowlists, allow precedence, expiry, gated middleware enforcement and reduced-transparency glass.');
