import { isIP } from 'node:net';

export type IpFamily = 4 | 6;
export type IpRuleType = 'allow' | 'block';

export interface ParsedIpAddress {
  family: IpFamily;
  value: bigint;
  bits: 32 | 128;
  canonical: string;
}

export interface ParsedIpCidr extends ParsedIpAddress {
  prefixLength: number;
  networkValue: bigint;
  endValue: bigint;
  canonicalCidr: string;
}

export interface IpAccessRuleLike {
  id?: string;
  rule_type: IpRuleType;
  network_cidr: string;
  reason?: string | null;
  expires_at?: string | null;
  revoked_at?: string | null;
  prefix_length?: number;
}

export interface IpDryRunDecision {
  decision: 'allow' | 'block' | 'monitor';
  wouldBlock: boolean;
  wouldAllow: boolean;
  source: 'operator_recovery' | 'allow_rule' | 'block_rule' | 'no_match';
  matchedRule: {
    id: string | null;
    ruleType: IpRuleType | null;
    networkCidr: string | null;
    reason: string | null;
  } | null;
  enforcementEnabled: false;
}

const IPV4_PROTECTED = [
  '0.0.0.0/8',
  '10.0.0.0/8',
  '100.64.0.0/10',
  '127.0.0.0/8',
  '169.254.0.0/16',
  '172.16.0.0/12',
  '192.0.0.0/24',
  '192.0.2.0/24',
  '192.88.99.0/24',
  '192.168.0.0/16',
  '198.18.0.0/15',
  '198.51.100.0/24',
  '203.0.113.0/24',
  '224.0.0.0/4',
  '240.0.0.0/4',
] as const;

const IPV6_PROTECTED = [
  '::/128',
  '::1/128',
  '::ffff:0:0/96',
  '64:ff9b::/96',
  '100::/64',
  '2001::/23',
  '2001:db8::/32',
  'fc00::/7',
  'fe80::/10',
  'ff00::/8',
] as const;

function parseIpv4(value: string): ParsedIpAddress | null {
  const parts = value.split('.');
  if (parts.length !== 4) return null;

  let numeric = 0n;
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    numeric = (numeric << 8n) | BigInt(octet);
  }

  return {
    family: 4,
    bits: 32,
    value: numeric,
    canonical: parts.map(Number).join('.'),
  };
}

function parseIpv6(value: string): ParsedIpAddress | null {
  if (!value || value.includes('%') || value.startsWith('[') || value.endsWith(']')) {
    return null;
  }

  let normalized = value.toLowerCase();
  if (normalized.includes('.')) {
    const lastColon = normalized.lastIndexOf(':');
    if (lastColon < 0) return null;
    const ipv4 = parseIpv4(normalized.slice(lastColon + 1));
    if (!ipv4) return null;
    const high = Number((ipv4.value >> 16n) & 0xffffn).toString(16);
    const low = Number(ipv4.value & 0xffffn).toString(16);
    normalized = normalized.slice(0, lastColon + 1) + high + ':' + low;
  }

  const doubleColonParts = normalized.split('::');
  if (doubleColonParts.length > 2) return null;

  const hasCompression = doubleColonParts.length === 2;
  const left = (hasCompression ? doubleColonParts[0] : doubleColonParts[0])
    ? doubleColonParts[0].split(':')
    : [];
  const right = hasCompression && doubleColonParts[1]
    ? doubleColonParts[1].split(':')
    : [];

  const missing = 8 - left.length - right.length;
  if (hasCompression ? missing < 1 : missing !== 0) return null;

  const hextets = hasCompression
    ? [...left, ...Array(missing).fill('0'), ...right]
    : left;

  if (hextets.length !== 8 || hextets.some(part => !/^[0-9a-f]{1,4}$/.test(part))) {
    return null;
  }

  let numeric = 0n;
  for (const part of hextets) {
    numeric = (numeric << 16n) | BigInt(parseInt(part, 16));
  }

  return {
    family: 6,
    bits: 128,
    value: numeric,
    canonical: formatIpv6(numeric),
  };
}

function formatIpv6(value: bigint): string {
  const hextets = Array.from({ length: 8 }, (_, index) => {
    const shift = BigInt((7 - index) * 16);
    return Number((value >> shift) & 0xffffn);
  });

  let bestStart = -1;
  let bestLength = 1;
  for (let index = 0; index < hextets.length;) {
    if (hextets[index] !== 0) {
      index += 1;
      continue;
    }

    let end = index;
    while (end < hextets.length && hextets[end] === 0) end += 1;
    if (end - index > bestLength) {
      bestStart = index;
      bestLength = end - index;
    }
    index = end;
  }

  if (bestStart < 0) return hextets.map(part => part.toString(16)).join(':');

  const left = hextets.slice(0, bestStart).map(part => part.toString(16)).join(':');
  const right = hextets.slice(bestStart + bestLength).map(part => part.toString(16)).join(':');
  if (!left && !right) return '::';
  if (!left) return '::' + right;
  if (!right) return left + '::';
  return left + '::' + right;
}

export function parseIpAddress(input: string): ParsedIpAddress | null {
  if (typeof input !== 'string') return null;
  const value = input.trim();
  if (!value || value.length > 64 || value.includes('/') || value.includes('[') || value.includes(']')) {
    return null;
  }

  const family = isIP(value);
  if (family === 4) return parseIpv4(value);
  if (family === 6) return parseIpv6(value);
  return null;
}

export function parseIpCidr(input: string): ParsedIpCidr | null {
  if (typeof input !== 'string') return null;
  const value = input.trim();
  if (!value || value.length > 80) return null;

  const pieces = value.split('/');
  if (pieces.length > 2 || !pieces[0]) return null;

  const address = parseIpAddress(pieces[0]);
  if (!address) return null;

  const prefixText = pieces.length === 2 ? pieces[1] : String(address.bits);
  if (!/^(0|[1-9]\d{0,2})$/.test(prefixText)) return null;
  const prefixLength = Number(prefixText);
  if (prefixLength < 0 || prefixLength > address.bits) return null;

  const hostBits = BigInt(address.bits - prefixLength);
  const networkValue = (address.value >> hostBits) << hostBits;
  const hostMask = hostBits === 0n ? 0n : (1n << hostBits) - 1n;
  const endValue = networkValue | hostMask;
  const canonicalAddress = address.family === 4
    ? [
        Number((networkValue >> 24n) & 255n),
        Number((networkValue >> 16n) & 255n),
        Number((networkValue >> 8n) & 255n),
        Number(networkValue & 255n),
      ].join('.')
    : formatIpv6(networkValue);

  return {
    ...address,
    value: networkValue,
    canonical: canonicalAddress,
    prefixLength,
    networkValue,
    endValue,
    canonicalCidr: canonicalAddress + '/' + prefixLength,
  };
}

export function ipMatchesCidr(ip: string, cidrInput: string): boolean {
  const address = parseIpAddress(ip);
  const network = parseIpCidr(cidrInput);
  if (!address || !network || address.family !== network.family) return false;
  const host = parseIpCidr(address.canonical + '/' + address.bits);
  return host ? overlaps(host, network) : false;
}

function overlaps(left: ParsedIpCidr, right: ParsedIpCidr): boolean {
  return left.family === right.family &&
    left.networkValue <= right.endValue &&
    right.networkValue <= left.endValue;
}

const PROTECTED_NETWORKS = [...IPV4_PROTECTED, ...IPV6_PROTECTED]
  .map(parseIpCidr)
  .filter((network): network is ParsedIpCidr => network !== null);

export function overlapsProtectedNetwork(cidr: ParsedIpCidr): boolean {
  return PROTECTED_NETWORKS.some(network => overlaps(cidr, network));
}

export function validateIpRuleInput(input: {
  ruleType: string;
  cidr: string;
  reason: string;
  expiresAt: string | null;
  operatorIp: string | null;
  now?: number;
}): { valid: true; cidr: ParsedIpCidr; reason: string; expiresAt: string | null } |
  { valid: false; error: string } {
  const ruleType = input.ruleType;
  if (ruleType !== 'allow' && ruleType !== 'block') {
    return { valid: false, error: 'Select an allow or block rule.' };
  }

  const cidr = parseIpCidr(input.cidr);
  if (!cidr) return { valid: false, error: 'Enter a valid IPv4/IPv6 address or CIDR range.' };

  const reason = typeof input.reason === 'string' ? input.reason.trim() : '';
  if (reason.length < 5 || reason.length > 240) {
    return { valid: false, error: 'Reason must contain 5 to 240 characters.' };
  }

  const now = input.now ?? Date.now();
  let expiresAt: string | null = null;
  if (input.expiresAt) {
    const expiresTime = Date.parse(input.expiresAt);
    if (!Number.isFinite(expiresTime) || expiresTime <= now) {
      return { valid: false, error: 'Expiry must be a valid future date and time.' };
    }
    if (expiresTime > now + 90 * 24 * 60 * 60 * 1000) {
      return { valid: false, error: 'Dry-run rules may not expire more than 90 days from now.' };
    }
    expiresAt = new Date(expiresTime).toISOString();
  }

  if (ruleType === 'block') {
    if (!expiresAt) return { valid: false, error: 'Block rules must have an expiry; permanent bans are disabled.' };
    const minimumPrefix = cidr.family === 4 ? 24 : 64;
    if (cidr.prefixLength < minimumPrefix) {
      return {
        valid: false,
        error: cidr.family === 4
          ? 'Block ranges must be /24 or narrower.'
          : 'IPv6 block ranges must be /64 or narrower.',
      };
    }
    if (overlapsProtectedNetwork(cidr)) {
      return { valid: false, error: 'This range overlaps protected or special-purpose network space.' };
    }
    const operator = input.operatorIp ? parseIpAddress(input.operatorIp) : null;
    if (!operator || operator.value === 0n) {
      return { valid: false, error: 'Trusted operator IP is unavailable; block rule creation is paused for recovery safety.' };
    }
    const operatorCidr = parseIpCidr(operator.canonical + '/' + operator.bits);
    if (operatorCidr && overlaps(cidr, operatorCidr)) {
      return { valid: false, error: 'This block would include the current administrator connection.' };
    }
  }

  return { valid: true, cidr, reason, expiresAt };
}

function ruleIsActive(rule: IpAccessRuleLike, now: number): boolean {
  if (rule.revoked_at) return false;
  if (!rule.expires_at) return true;
  const expiry = Date.parse(rule.expires_at);
  return Number.isFinite(expiry) && expiry > now;
}

export function evaluateIpAccessDryRun(
  input: string,
  rules: IpAccessRuleLike[],
  operatorIp?: string | null,
  now = Date.now(),
): IpDryRunDecision | { error: string } {
  const address = parseIpAddress(input);
  if (!address) return { error: 'Enter a valid IPv4 or IPv6 address to simulate.' };

  const operator = operatorIp ? parseIpAddress(operatorIp) : null;
  if (operator && operator.value === address.value && operator.family === address.family) {
    return {
      decision: 'allow',
      wouldBlock: false,
      wouldAllow: true,
      source: 'operator_recovery',
      matchedRule: null,
      enforcementEnabled: false,
    };
  }

  const active = rules
    .filter(rule => ruleIsActive(rule, now))
    .flatMap(rule => {
      const network = parseIpCidr(rule.network_cidr);
      if (!network || network.family !== address.family) return [];
      const addressCidr = parseIpCidr(address.canonical + '/' + address.bits);
      if (!addressCidr || !overlaps(network, addressCidr)) return [];
      return [{ rule, network }];
    });

  const selectedAllow = active
    .filter(match => match.rule.rule_type === 'allow')
    .sort((a, b) => b.network.prefixLength - a.network.prefixLength)[0];

  const selectedBlock = active
    .filter(match => match.rule.rule_type === 'block')
    .sort((a, b) => b.network.prefixLength - a.network.prefixLength)[0];

  const selected = selectedAllow || selectedBlock;
  if (!selected) {
    return {
      decision: 'monitor',
      wouldBlock: false,
      wouldAllow: false,
      source: 'no_match',
      matchedRule: null,
      enforcementEnabled: false,
    };
  }

  const allowed = selected.rule.rule_type === 'allow';
  return {
    decision: allowed ? 'allow' : 'block',
    wouldBlock: !allowed,
    wouldAllow: allowed,
    source: allowed ? 'allow_rule' : 'block_rule',
    matchedRule: {
      id: selected.rule.id || null,
      ruleType: selected.rule.rule_type,
      networkCidr: selected.network.canonicalCidr,
      reason: selected.rule.reason || null,
    },
    enforcementEnabled: false,
  };
}

export const IP_ACCESS_ENFORCEMENT_ENABLED = false as const;
