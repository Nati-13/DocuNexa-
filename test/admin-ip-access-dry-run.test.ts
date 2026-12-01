import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getClientIp } from '../src/lib/security/rateLimit';
import {
  IP_ACCESS_ENFORCEMENT_ENABLED,
  evaluateIpAccessDryRun,
  ipMatchesCidr,
  overlapsProtectedNetwork,
  parseIpAddress,
  parseIpCidr,
  validateIpRuleInput,
} from '../src/lib/security/ipAccessDryRun';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

assert.equal(IP_ACCESS_ENFORCEMENT_ENABLED, false, 'IP enforcement must remain disabled');
assert.deepEqual(
  { family: parseIpAddress('203.0.113.7')?.family, canonical: parseIpAddress('203.0.113.7')?.canonical },
  { family: 4, canonical: '203.0.113.7' },
);
assert.deepEqual(
  { family: parseIpAddress('2001:db8::1')?.family, canonical: parseIpAddress('2001:db8::1')?.canonical },
  { family: 6, canonical: '2001:db8::1' },
);
assert.equal(parseIpAddress('2001:::1'), null);
assert.equal(parseIpAddress('192.168.001.1'), null);
assert.equal(parseIpAddress('192.0.2.1:443'), null);
assert.equal(parseIpAddress('[2001:db8::1]'), null);
assert.equal(parseIpAddress('fe80::1%eth0'), null);

assert.equal(parseIpCidr('192.0.2.55/24')?.canonicalCidr, '192.0.2.0/24');
assert.equal(parseIpCidr('2001:db8::1234/64')?.canonicalCidr, '2001:db8::/64');
assert.equal(parseIpCidr('8.8.8.8')?.canonicalCidr, '8.8.8.8/32');
assert.equal(parseIpCidr('2001:db8::1')?.canonicalCidr, '2001:db8::1/128');
assert.equal(parseIpCidr('8.8.8.8/33'), null);
assert.equal(parseIpCidr('2001:db8::/129'), null);
assert.equal(parseIpCidr('8.8.8.0/24/5'), null);
assert.equal(ipMatchesCidr('8.8.8.8', '8.8.8.0/24'), true);
assert.equal(ipMatchesCidr('8.8.9.8', '8.8.8.0/24'), false);
assert.equal(ipMatchesCidr('2001:4860:4860::8888', '2001:4860:4860::/48'), true);
assert.equal(ipMatchesCidr('2001:4860:4861::1', '2001:4860:4860::/48'), false);

assert.equal(overlapsProtectedNetwork(parseIpCidr('10.0.0.0/8')!), true);
assert.equal(overlapsProtectedNetwork(parseIpCidr('8.8.8.0/24')!), false);
assert.equal(overlapsProtectedNetwork(parseIpCidr('2606:4700:4700::/48')!), false);

const now = Date.parse('2026-12-01T12:00:00.000Z');
const future = new Date(now + 24 * 60 * 60 * 1000).toISOString();

const validBlock = validateIpRuleInput({
  ruleType: 'block',
  cidr: '8.8.8.7/24',
  reason: 'Repeated abuse reports',
  expiresAt: future,
  operatorIp: '1.1.1.1',
  now,
});
assert.equal(validBlock.valid, true);
if (validBlock.valid) assert.equal(validBlock.cidr.canonicalCidr, '8.8.8.0/24');

assert.equal(validateIpRuleInput({
  ruleType: 'block',
  cidr: '8.8.8.0/24',
  reason: 'Repeated abuse reports',
  expiresAt: null,
  operatorIp: '1.1.1.1',
  now,
}).valid, false, 'Block rules must be temporary');
assert.equal(validateIpRuleInput({
  ruleType: 'block',
  cidr: '8.8.0.0/16',
  reason: 'Repeated abuse reports',
  expiresAt: future,
  operatorIp: '1.1.1.1',
  now,
}).valid, false, 'IPv4 block ranges broader than /24 are rejected');
assert.equal(validateIpRuleInput({
  ruleType: 'block',
  cidr: '10.20.30.0/24',
  reason: 'Repeated abuse reports',
  expiresAt: future,
  operatorIp: '1.1.1.1',
  now,
}).valid, false, 'Private/protected networks cannot be blocked');
assert.equal(validateIpRuleInput({
  ruleType: 'block',
  cidr: '8.8.8.0/24',
  reason: 'Repeated abuse reports',
  expiresAt: future,
  operatorIp: '8.8.8.25',
  now,
}).valid, false, 'A block cannot cover the current administrator connection');
assert.equal(validateIpRuleInput({
  ruleType: 'block',
  cidr: '8.8.8.0/24',
  reason: 'No',
  expiresAt: future,
  operatorIp: '1.1.1.1',
  now,
}).valid, false, 'Reason must have meaningful detail');
assert.equal(validateIpRuleInput({
  ruleType: 'block',
  cidr: '8.8.8.0/24',
  reason: 'Repeated abuse reports',
  expiresAt: future,
  operatorIp: null,
  now,
}).valid, false, 'Unknown operator address pauses block creation');
assert.equal(validateIpRuleInput({
  ruleType: 'allow',
  cidr: '2001:4860:4860::/48',
  reason: 'Verified operator recovery range',
  expiresAt: null,
  operatorIp: null,
  now,
}).valid, true, 'Allow rules can define an explicit recovery range');

const rules = [
  {
    id: 'block-1',
    rule_type: 'block' as const,
    network_cidr: '8.8.8.0/24',
    reason: 'Repeated abuse reports',
    expires_at: future,
  },
  {
    id: 'allow-1',
    rule_type: 'allow' as const,
    network_cidr: '8.8.8.0/25',
    reason: 'Approved operator network',
    expires_at: future,
  },
  {
    id: 'expired-1',
    rule_type: 'block' as const,
    network_cidr: '9.9.9.0/24',
    reason: 'Expired temporary rule',
    expires_at: new Date(now - 1000).toISOString(),
  },
  {
    id: 'revoked-1',
    rule_type: 'block' as const,
    network_cidr: '7.7.7.0/24',
    reason: 'Revoked temporary rule',
    expires_at: future,
    revoked_at: new Date(now - 1000).toISOString(),
  },
];

const allowedByAllowRule = evaluateIpAccessDryRun('8.8.8.9', rules, '1.1.1.1', now);
assert.equal('error' in allowedByAllowRule, false);
if (!('error' in allowedByAllowRule)) {
  assert.equal(allowedByAllowRule.decision, 'allow', 'Allowlist takes precedence over overlapping block rules');
  assert.equal(allowedByAllowRule.source, 'allow_rule');
  assert.equal(allowedByAllowRule.enforcementEnabled, false);
}

const blockedInSimulation = evaluateIpAccessDryRun('8.8.8.200', rules, '1.1.1.1', now);
assert.equal('error' in blockedInSimulation, false);
if (!('error' in blockedInSimulation)) {
  assert.equal(blockedInSimulation.decision, 'block');
  assert.equal(blockedInSimulation.wouldBlock, true);
  assert.equal(blockedInSimulation.enforcementEnabled, false);
}

const expiredRule = evaluateIpAccessDryRun('9.9.9.9', rules, '1.1.1.1', now);
assert.equal('error' in expiredRule, false);
if (!('error' in expiredRule)) assert.equal(expiredRule.decision, 'monitor');

const revokedRule = evaluateIpAccessDryRun('7.7.7.7', rules, '1.1.1.1', now);
assert.equal('error' in revokedRule, false);
if (!('error' in revokedRule)) assert.equal(revokedRule.decision, 'monitor');

const recovery = evaluateIpAccessDryRun('8.8.8.25', rules, '8.8.8.25', now);
assert.equal('error' in recovery, false);
if (!('error' in recovery)) {
  assert.equal(recovery.decision, 'allow');
  assert.equal(recovery.source, 'operator_recovery');
}

const invalidSimulation = evaluateIpAccessDryRun('not-an-ip', rules);
assert.equal('error' in invalidSimulation, true);

// Exercise the existing proxy trust contract: production must not accept
// client-supplied forwarding headers unless a trusted Cloudflare proxy is
// explicitly configured. Never change the production resolver in this feature.
const originalNodeEnv = process.env.NODE_ENV;
const originalTestEnv = process.env.DOCUNEXA_TEST_ENV;
const originalCloudflareMode = process.env.DOCUNEXA_TRUSTED_PROXY;
const originalCloudflareLegacy = process.env.DOCUNEXA_TRUST_CLOUDFLARE_PROXY;

try {
  process.env.NODE_ENV = 'production';
  delete process.env.DOCUNEXA_TEST_ENV;
  delete process.env.DOCUNEXA_TRUSTED_PROXY;
  delete process.env.DOCUNEXA_TRUST_CLOUDFLARE_PROXY;

  assert.equal(
    getClientIp(new Request('https://docunexa.test/api', {
      headers: { 'x-forwarded-for': '8.8.8.8' },
    })),
    '0.0.0.0',
    'Production must ignore spoofed X-Forwarded-For',
  );

  assert.equal(
    getClientIp(new Request('https://docunexa.test/api', {
      headers: { 'x-vercel-ip': '8.8.8.8' },
    })),
    '0.0.0.0',
    'Production must ignore untrusted x-vercel-ip',
  );

  assert.equal(
    getClientIp(new Request('https://docunexa.test/api', {
      headers: { 'cf-connecting-ip': '8.8.8.8' },
    })),
    '0.0.0.0',
    'Cloudflare header must be ignored until explicitly trusted',
  );

  process.env.DOCUNEXA_TRUSTED_PROXY = 'cloudflare';
  assert.equal(
    getClientIp(new Request('https://docunexa.test/api', {
      headers: { 'cf-connecting-ip': '8.8.8.8' },
    })),
    '8.8.8.8',
    'Cloudflare header is accepted only in explicit trusted-proxy mode',
  );

  assert.equal(
    getClientIp(new Request('https://docunexa.test/api', {
      headers: { 'x-real-ip': '1.1.1.1', 'x-forwarded-for': '8.8.8.8' },
    })),
    '1.1.1.1',
    'Documented platform x-real-ip stays the primary client address',
  );
} finally {
  if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = originalNodeEnv;

  if (originalTestEnv === undefined) delete process.env.DOCUNEXA_TEST_ENV;
  else process.env.DOCUNEXA_TEST_ENV = originalTestEnv;

  if (originalCloudflareMode === undefined) delete process.env.DOCUNEXA_TRUSTED_PROXY;
  else process.env.DOCUNEXA_TRUSTED_PROXY = originalCloudflareMode;

  if (originalCloudflareLegacy === undefined) delete process.env.DOCUNEXA_TRUST_CLOUDFLARE_PROXY;
  else process.env.DOCUNEXA_TRUST_CLOUDFLARE_PROXY = originalCloudflareLegacy;
}

const migration = read('../supabase/migrations/20261201000000_admin_ip_access_dry_run.sql');
const api = read('../src/app/api/admin/security/ip-access/route.ts');
assert.match(migration, /admin_ip_access_events_no_update/);
assert.match(migration, /before update or delete/);
assert.match(migration, /to service_role/);
assert.doesNotMatch(migration, /request_ip|source_ip|visitor_ip/i);
assert.match(api, /await requireAdmin\(\)/);
assert.match(api, /guardApiRequest/);
assert.match(api, /IP_ACCESS_ENFORCEMENT_ENABLED/);
assert.match(api, /admin_ip_access_create_rule/);
assert.match(api, /admin_ip_access_revoke_rule/);
assert.doesNotMatch(api, /middleware|enforceIpBlock|denyRequest/);

console.log('PASS: IPv4/IPv6 CIDR validation, expiry, allow precedence, recovery protection and trusted-proxy safeguards stay in dry-run mode.');
