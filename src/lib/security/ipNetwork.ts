export type IpFamily = 4 | 6;

export interface ParsedIpAddress {
  family: IpFamily;
  bits: 32 | 128;
  value: bigint;
  normalized: string;
}

export interface ParsedIpNetwork {
  family: IpFamily;
  bits: 32 | 128;
  prefixLength: number;
  value: bigint;
  network: string;
}

export type IpAccessEffect = 'deny' | 'allow';

export interface IpAccessRuleForEvaluation {
  id: string;
  network: string;
  effect: IpAccessEffect;
  enabled: boolean;
  expiresAt?: string | null;
}

export interface IpAccessDryRunDecision {
  status: 'exempt' | 'unknown_client' | 'no_match' | 'allowlisted' | 'would_block';
  ruleId?: string;
  network?: string;
  reason: string;
}

function parseIpv4(input: string): ParsedIpAddress | null {
  const parts = input.split('.');
  if (parts.length !== 4) return null;

  let value = 0n;
  const normalized: string[] = [];
  for (const part of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) return null;
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet > 255) return null;
    value = (value << 8n) | BigInt(octet);
    normalized.push(String(octet));
  }

  return {
    family: 4,
    bits: 32,
    value,
    normalized: normalized.join('.'),
  };
}

function parseIpv6Value(input: string): bigint | null {
  let address = input.toLowerCase();

  if (!address || address.includes('%') || address.includes('[') || address.includes(']')) {
    return null;
  }

  // Expand an IPv4 tail such as ::ffff:192.0.2.1 into two hexadecimal groups.
  if (address.includes('.')) {
    const lastColon = address.lastIndexOf(':');
    if (lastColon < 0) return null;
    const ipv4 = parseIpv4(address.slice(lastColon + 1));
    if (!ipv4) return null;
    const high = Number((ipv4.value >> 16n) & 0xffffn).toString(16);
    const low = Number(ipv4.value & 0xffffn).toString(16);
    address = address.slice(0, lastColon + 1) + high + ':' + low;
  }

  const doubleColonIndex = address.indexOf('::');
  if (doubleColonIndex !== -1 && address.indexOf('::', doubleColonIndex + 2) !== -1) {
    return null;
  }

  let groups: string[];
  if (doubleColonIndex === -1) {
    groups = address.split(':');
    if (groups.length !== 8) return null;
  } else {
    const leftText = address.slice(0, doubleColonIndex);
    const rightText = address.slice(doubleColonIndex + 2);
    const left = leftText ? leftText.split(':') : [];
    const right = rightText ? rightText.split(':') : [];
    const zeroGroups = 8 - left.length - right.length;
    if (zeroGroups < 1) return null;
    groups = [...left, ...Array.from({ length: zeroGroups }, () => '0'), ...right];
  }

  if (groups.length !== 8) return null;
  let value = 0n;
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) return null;
    value = (value << 16n) | BigInt(parseInt(group, 16));
  }
  return value;
}

function formatIpv6(value: bigint): string {
  const groups = Array.from({ length: 8 }, (_, index) =>
    Number((value >> BigInt((7 - index) * 16)) & 0xffffn),
  );

  let bestStart = -1;
  let bestLength = 1;
  for (let index = 0; index < groups.length;) {
    if (groups[index] !== 0) {
      index += 1;
      continue;
    }
    let end = index;
    while (end < groups.length && groups[end] === 0) end += 1;
    const length = end - index;
    if (length > bestLength) {
      bestStart = index;
      bestLength = length;
    }
    index = end;
  }

  const hex = groups.map((group) => group.toString(16));
  if (bestStart === -1) return hex.join(':');

  const left = hex.slice(0, bestStart).join(':');
  const right = hex.slice(bestStart + bestLength).join(':');
  return left + '::' + right;
}

export function parseIpAddress(input: string | null | undefined): ParsedIpAddress | null {
  if (typeof input !== 'string') return null;
  const value = input.trim();
  if (!value || value.length > 45 || value !== input.trim()) return null;

  const ipv4 = parseIpv4(value);
  if (ipv4) return ipv4;

  const ipv6Value = parseIpv6Value(value);
  if (ipv6Value === null) return null;

  return {
    family: 6,
    bits: 128,
    value: ipv6Value,
    normalized: formatIpv6(ipv6Value),
  };
}

export function parseIpNetwork(input: string | null | undefined): ParsedIpNetwork | null {
  if (typeof input !== 'string') return null;
  const value = input.trim();
  if (!value || value.length > 64) return null;

  const parts = value.split('/');
  if (parts.length > 2 || !parts[0]) return null;
  const address = parseIpAddress(parts[0]);
  if (!address) return null;

  const prefixText = parts.length === 2 ? parts[1] : String(address.bits);
  if (!/^(0|[1-9][0-9]{0,2})$/.test(prefixText)) return null;
  const prefixLength = Number(prefixText);
  if (!Number.isInteger(prefixLength) || prefixLength < 0 || prefixLength > address.bits) {
    return null;
  }

  const mask =
    prefixLength === 0
      ? 0n
      : ((1n << BigInt(prefixLength)) - 1n) << BigInt(address.bits - prefixLength);
  const networkValue = address.value & mask;
  const canonicalAddress =
    address.family === 4
      ? [
          Number((networkValue >> 24n) & 255n),
          Number((networkValue >> 16n) & 255n),
          Number((networkValue >> 8n) & 255n),
          Number(networkValue & 255n),
        ].join('.')
      : formatIpv6(networkValue);

  return {
    family: address.family,
    bits: address.bits,
    prefixLength,
    value: networkValue,
    network: canonicalAddress + '/' + prefixLength,
  };
}

export function isSafeIpAccessNetwork(network: ParsedIpNetwork): boolean {
  // Require scoped networks; a single admin mistake must never create a default-route ban.
  return network.family === 4
    ? network.prefixLength >= 16
    : network.prefixLength >= 32;
}

export function ipMatchesNetwork(
  ip: string | null | undefined,
  networkInput: string | null | undefined,
): boolean {
  const address = parseIpAddress(ip);
  const network = parseIpNetwork(networkInput);
  if (!address || !network || address.family !== network.family) return false;

  const mask =
    network.prefixLength === 0
      ? 0n
      : ((1n << BigInt(network.prefixLength)) - 1n) << BigInt(network.bits - network.prefixLength);
  return (address.value & mask) === network.value;
}

/**
 * Trust the platform-sanitized x-real-ip header in Vercel production.
 * Never parse the left-most X-Forwarded-For value in production: clients can
 * supply it, and a proxy can change the address Vercel observes.
 * The Cloudflare header is intentionally not accepted in this first release.
 */
export function getTrustedClientIp(headers: Headers, isProduction: boolean): string | null {
  if (isProduction) {
    // Vercel rewrites this header at its edge; do not use caller-provided XFF/CF headers.
    return parseIpAddress(headers.get('x-real-ip'))?.normalized ?? null;
  }

  // Development is not an enforcement environment; prefer the conventional local proxy chain.
  const forwardedFor = headers.get('x-forwarded-for');
  const firstForwarded = forwardedFor?.split(',')[0]?.trim();
  return (
    parseIpAddress(firstForwarded)?.normalized ??
    parseIpAddress(headers.get('x-real-ip'))?.normalized ??
    null
  );
}

export function evaluateIpAccessDryRun(
  clientIp: string | null | undefined,
  rules: IpAccessRuleForEvaluation[],
  requestPath: string,
  now = Date.now(),
): IpAccessDryRunDecision {
  if (
    requestPath === '/admin' ||
    requestPath.startsWith('/admin/') ||
    requestPath === '/api/admin' ||
    requestPath.startsWith('/api/admin/')
  ) {
    return { status: 'exempt', reason: 'Admin routes remain available for authenticated recovery.' };
  }

  const address = parseIpAddress(clientIp);
  if (!address) {
    return { status: 'unknown_client', reason: 'No trusted client IP was available; no rule was evaluated.' };
  }

  const activeMatches = rules.flatMap((rule) => {
    if (!rule.enabled) return [];
    if (rule.expiresAt) {
      const expiry = Date.parse(rule.expiresAt);
      if (!Number.isFinite(expiry) || expiry <= now) return [];
    }
    const network = parseIpNetwork(rule.network);
    if (!network || network.family !== address.family) return [];
    return ipMatchesNetwork(address.normalized, rule.network) ? [{ rule, network }] : [];
  });

  // A matching allowlist always wins, including when several deny rules overlap.
  const allowMatch = activeMatches
    .filter(({ rule }) => rule.effect === 'allow')
    .sort((a, b) => b.network.prefixLength - a.network.prefixLength)[0];
  if (allowMatch) {
    return {
      status: 'allowlisted',
      ruleId: allowMatch.rule.id,
      network: allowMatch.network.network,
      reason: 'A matching allowlist rule takes precedence over deny rules.',
    };
  }

  const denyMatch = activeMatches
    .filter(({ rule }) => rule.effect === 'deny')
    .sort((a, b) => b.network.prefixLength - a.network.prefixLength)[0];
  if (!denyMatch) {
    return { status: 'no_match', reason: 'No active deny rule matched.' };
  }

  return {
    status: 'would_block',
    ruleId: denyMatch.rule.id,
    network: denyMatch.network.network,
    reason: 'A deny rule matched. This is a dry-run observation; the request is not blocked.',
  };
}
