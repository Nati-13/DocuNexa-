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
  if (!value || value.length > 45 || value !== input) return null;

  const ipv4 = parseIpv4(value);
  if (ipv4) return ipv4;

  const ipv6Value = parseIpv6Value(value);
  if (ipv6Value === null) return null;

  // Normalize IPv4-mapped IPv6 addresses to IPv4 so deny/allow rules cannot be bypassed
  // by a runtime that formats the same remote peer as ::ffff:a.b.c.d.
  if ((ipv6Value >> 32n) === 0xffffn) {
    const ipv4Value = ipv6Value & 0xffffffffn;
    const normalized = [
      Number((ipv4Value >> 24n) & 0xffn),
      Number((ipv4Value >> 16n) & 0xffn),
      Number((ipv4Value >> 8n) & 0xffn),
      Number(ipv4Value & 0xffn),
    ].join('.');
    return { family: 4, bits: 32, value: ipv4Value, normalized };
  }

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
  if (!value || value.length > 64 || value !== input) return null;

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


export function ipNetworksOverlap(first: ParsedIpNetwork, second: ParsedIpNetwork): boolean {
  if (first.family !== second.family) return false;
  const prefix = Math.min(first.prefixLength, second.prefixLength);
  const mask = prefix === 0 ? 0n : ((1n << BigInt(prefix)) - 1n) << BigInt(first.bits - prefix);
  return (first.value & mask) === (second.value & mask);
}
const PROTECTED_NETWORKS = [
  // Non-global IPv4, shared address space, loopback, link-local and private networks.
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8',
  '169.254.0.0/16', '172.16.0.0/12', '192.0.0.0/24', '192.0.2.0/24',
  '192.88.99.0/24', '192.168.0.0/16', '198.18.0.0/15',
  '198.51.100.0/24', '203.0.113.0/24', '224.0.0.0/4', '240.0.0.0/4',
  // Non-global IPv6, transition/translation, documentation and special-use ranges.
  '::/128', '::1/128', '::ffff:0:0/96', '64:ff9b:1::/48', '100::/64',
  '2001::/23', '2001:10::/28', '2001:20::/28', '2001:db8::/32',
  '2002::/16', 'fc00::/7', 'fe80::/10', 'ff00::/8',
].map((cidr) => parseIpNetwork(cidr)).filter((value): value is ParsedIpNetwork => value !== null);

const NON_PUBLIC_RECOVERY_NETWORKS = [
  '192.0.0.0/24','192.0.2.0/24','192.88.99.0/24',
  '198.18.0.0/15','198.51.100.0/24','203.0.113.0/24',
  '2001::/23','2001:10::/28','2001:20::/28','2001:db8::/32',
].map((cidr) => parseIpNetwork(cidr)).filter((value): value is ParsedIpNetwork => value !== null);
export function isSafeIpAccessNetwork(network: ParsedIpNetwork): boolean {
  const scoped = network.family === 4 ? network.prefixLength >= 16 : network.prefixLength >= 32;
  return scoped && !PROTECTED_NETWORKS.some((item) => ipNetworksOverlap(network, item));
}
export interface RecoveryAllowlistParse { valid: boolean; networks: string[]; }
export function parseRecoveryAllowlist(value: string | null | undefined): RecoveryAllowlistParse {
  if (typeof value !== 'string' || !value.trim()) return { valid: false, networks: [] };
  const entries = value.split(',').map((entry) => entry.trim());
  if (entries.length > 25 || entries.some((entry) => !entry)) return { valid: false, networks: [] };
  const networks: string[] = [];
  for (const entry of entries) {
    const parts = entry.split('/');
    if (parts.length > 2) return { valid: false, networks: [] };
    const address = parseIpAddress(parts[0]);
    if (!address || (parts.length === 2 && Number(parts[1]) !== address.bits)) return { valid: false, networks: [] };
    const parsed = parseIpNetwork(address.normalized + '/' + address.bits);
    if (!parsed || !isSafeIpAccessNetwork(parsed)) return { valid: false, networks: [] };
    const isGlobalUnicast = parsed.family === 4
      ? !NON_PUBLIC_RECOVERY_NETWORKS.some((reserved) => ipNetworksOverlap(parsed, reserved))
      : ipMatchesNetwork(address.normalized, '2000::/3') &&
        !NON_PUBLIC_RECOVERY_NETWORKS.some((reserved) => ipNetworksOverlap(parsed, reserved));
    if (!isGlobalUnicast) return { valid: false, networks: [] };
    networks.push(parsed.network);
  }
  return { valid: true, networks: Array.from(new Set(networks)) };
}
function isVerifiedVercelRuntime(): boolean {
  const hasDeploymentId = typeof process.env.VERCEL_DEPLOYMENT_ID === 'string' &&
    process.env.VERCEL_DEPLOYMENT_ID.startsWith('dpl_');
  const hasRegion = typeof process.env.VERCEL_REGION === 'string' &&
    process.env.VERCEL_REGION.trim().length > 0;
  const hasUrl = typeof process.env.VERCEL_URL === 'string' &&
    process.env.VERCEL_URL.trim().length > 0;
  return process.env.VERCEL === '1' && (hasDeploymentId || hasRegion || hasUrl);
}

export interface IpAccessEnforcementGate {
  approved: boolean; trustedProxyConfigured: boolean; recoveryAllowlistConfigured: boolean; recoveryNetworks: string[];
}
export function getIpAccessEnforcementGate(config?: {
  trustedProxy?: string; approved?: string; recoveryAllowlist?: string; vercelRuntime?: boolean;
}): IpAccessEnforcementGate {
  const trustedProxy = config?.trustedProxy ?? process.env.DOCUNEXA_TRUSTED_PROXY ?? '';
  const approved = config?.approved ?? process.env.DOCUNEXA_IP_ACCESS_ENFORCEMENT_APPROVED ?? '';
  const recovery = parseRecoveryAllowlist(config?.recoveryAllowlist ?? process.env.DOCUNEXA_ADMIN_IP_RECOVERY_ALLOWLIST ?? '');
  const vercelRuntime = config?.vercelRuntime ?? isVerifiedVercelRuntime();
  const trustedProxyConfigured = trustedProxy === 'vercel' && vercelRuntime;
  const recoveryAllowlistConfigured = recovery.valid && recovery.networks.length > 0;
  return {
    approved: approved === 'true' && trustedProxyConfigured && recoveryAllowlistConfigured,
    trustedProxyConfigured, recoveryAllowlistConfigured, recoveryNetworks: recovery.networks,
  };
}
export function isIpAccessRecoveryPath(pathname: string): boolean {
  const path = pathname.replace(/\/+$/, '') || '/';
  return path === '/login' || path === '/logout' || path === '/auth/callback' ||
    path === '/api/auth/login' || path === '/api/auth/logout' ||
    path.startsWith('/api/auth/reset-password') || path.startsWith('/reset-password') ||
    path === '/admin/security' || path.startsWith('/admin/security/') ||
    path === '/api/admin/security/ip-access' || path.startsWith('/api/admin/security/ip-access/') ||
    path === '/api/health' || path === '/healthz' || path.startsWith('/api/cron/');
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

export function getTrustedClientIp(
  headers: Headers,
  isProduction: boolean,
  trustedProxy = process.env.DOCUNEXA_TRUSTED_PROXY || '',
  vercelRuntime = isVerifiedVercelRuntime(),
): string | null {
  if (isProduction) {
    if (trustedProxy !== 'vercel' || !vercelRuntime) return null;
    return parseIpAddress(headers.get('x-real-ip'))?.normalized ?? null;
  }
  const forwarded = headers.get('x-forwarded-for')?.split(',')[0]?.trim();
  return parseIpAddress(forwarded)?.normalized ?? parseIpAddress(headers.get('x-real-ip'))?.normalized ?? null;
}


export function evaluateIpAccessDryRun(
  clientIp: string | null | undefined,
  rules: IpAccessRuleForEvaluation[],
  requestPath: string,
  now = Date.now(),
  recoveryNetworks: string[] = [],
): IpAccessDryRunDecision {
  if (isIpAccessRecoveryPath(requestPath)) {
    return { status: 'exempt', reason: 'A narrowly scoped login, health or administrator recovery route is exempt.' };
  }
  const address = parseIpAddress(clientIp);
  if (!address) return { status: 'unknown_client', reason: 'No trusted client IP was available; no rule was evaluated.' };
  const recoveryMatch = recoveryNetworks.find((network) => ipMatchesNetwork(address.normalized, network));
  if (recoveryMatch) return { status: 'allowlisted', network: recoveryMatch, reason: 'A server-configured recovery IP is permanently allowlisted.' };
  const matches = rules.flatMap((rule) => {
    if (!rule.enabled) return [];
    if (rule.expiresAt) {
      const expiry = Date.parse(rule.expiresAt);
      if (!Number.isFinite(expiry) || expiry <= now) return [];
    }
    const network = parseIpNetwork(rule.network);
    if (!network || network.family !== address.family) return [];
    return ipMatchesNetwork(address.normalized, rule.network) ? [{ rule, network }] : [];
  });
  const allow = matches.filter((entry) => entry.rule.effect === 'allow')
    .sort((a,b) => b.network.prefixLength - a.network.prefixLength)[0];
  if (allow) return {
    status: 'allowlisted', ruleId: allow.rule.id, network: allow.network.network,
    reason: 'A matching administrator allowlist rule takes precedence over deny rules.',
  };
  const deny = matches.filter((entry) => entry.rule.effect === 'deny')
    .sort((a,b) => b.network.prefixLength - a.network.prefixLength)[0];
  if (!deny) return { status: 'no_match', reason: 'No active deny rule matched.' };
  return { status: 'would_block', ruleId: deny.rule.id, network: deny.network.network, reason: 'An active deny rule matched this client address.' };
}


export type IpAccessEnforcementOutcome =
  | { action: 'pass'; reason: string }
  | { action: 'deny'; statusCode: 403; reason: string }
  | { action: 'unavailable'; statusCode: 503; reason: string };

/** Pure enforcement decision shared by middleware and offline security tests. */
export function evaluateIpAccessEnforcement(
  clientIp: string | null | undefined,
  rules: IpAccessRuleForEvaluation[],
  requestPath: string,
  gate: IpAccessEnforcementGate,
  mode: 'off' | 'dry_run' | 'enforce' | 'unavailable',
  now = Date.now(),
): IpAccessEnforcementOutcome {
  if (!gate.approved) return { action: 'pass', reason: 'Enforcement has not been operator-approved.' };
  if (isIpAccessRecoveryPath(requestPath)) {
    return { action: 'pass', reason: 'The request is on a protected recovery route.' };
  }
  if (mode === 'unavailable') {
    return { action: 'unavailable', statusCode: 503, reason: 'The IP access rule store is unavailable.' };
  }
  if (mode !== 'enforce') return { action: 'pass', reason: 'The rule store is in off or dry-run mode.' };
  if (!parseIpAddress(clientIp)) {
    return { action: 'unavailable', statusCode: 503, reason: 'A trusted client IP could not be verified.' };
  }

  const result = evaluateIpAccessDryRun(clientIp, rules, requestPath, now, gate.recoveryNetworks);
  if (result.status === 'would_block') {
    return { action: 'deny', statusCode: 403, reason: 'An active deny rule matched this client.' };
  }
  if (result.status === 'unknown_client') {
    return { action: 'unavailable', statusCode: 503, reason: 'A trusted client IP could not be verified.' };
  }
  return { action: 'pass', reason: result.reason };
}
