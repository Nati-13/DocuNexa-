import assert from 'node:assert/strict';
import {
  doesAdminIpRuleMatch,
  evaluateAdminIpRules,
  type AdminIpRule,
} from '../src/lib/security/adminIpAccess';

function rule(overrides: Partial<AdminIpRule> = {}): AdminIpRule {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    network: '192.0.2.0',
    address_family: 4,
    prefix_length: 24,
    effect: 'deny',
    reason: 'Automated security regression rule',
    notes: null,
    enabled: true,
    created_at: '2026-01-01T00:00:00.000Z',
    expires_at: null,
    ...overrides,
  };
}

assert.equal(doesAdminIpRuleMatch('192.0.2.44', rule()), true);
assert.equal(doesAdminIpRuleMatch('192.0.3.44', rule()), false);
assert.equal(doesAdminIpRuleMatch('192.0.2.44', rule({ network: '2001:db8:abcd::', address_family: 6, prefix_length: 64 })), false);

const ipv6Rule = rule({ network: '2001:db8:abcd::', address_family: 6, prefix_length: 64 });
assert.equal(doesAdminIpRuleMatch('2001:db8:abcd::9', ipv6Rule), true);
assert.equal(doesAdminIpRuleMatch('2001:db8:abce::9', ipv6Rule), false);

const now = Date.parse('2026-12-17T00:00:00.000Z');
const narrowAllow = rule({
  id: '22222222-2222-4222-8222-222222222222',
  network: '192.0.2.44',
  prefix_length: 32,
  effect: 'allow',
});
const broadDeny = rule({ network: '192.0.2.0', prefix_length: 24, effect: 'deny' });
assert.equal(evaluateAdminIpRules('192.0.2.44', [broadDeny, narrowAllow], now).allowed, true);

const exactTieDeny = rule({
  id: '33333333-3333-4333-8333-333333333333',
  network: '192.0.2.44',
  prefix_length: 32,
  effect: 'deny',
});
assert.equal(evaluateAdminIpRules('192.0.2.44', [narrowAllow, exactTieDeny], now).allowed, false);

const allowlist = rule({ network: '198.51.100.0', prefix_length: 24, effect: 'allow' });
assert.equal(evaluateAdminIpRules('192.0.2.44', [allowlist], now).allowed, false);
assert.equal(evaluateAdminIpRules('198.51.100.8', [allowlist], now).allowed, true);

const expiredDeny = rule({
  expires_at: '2026-12-16T23:59:59.000Z',
});
assert.equal(evaluateAdminIpRules('192.0.2.44', [expiredDeny], now).allowed, true);

const disabledDeny = rule({ enabled: false });
assert.equal(evaluateAdminIpRules('192.0.2.44', [disabledDeny], now).allowed, true);

console.log('PASS: admin IP rules match IPv4/IPv6 CIDRs and enforce precedence, allowlists, expiry, and disabled-rule behavior.');
