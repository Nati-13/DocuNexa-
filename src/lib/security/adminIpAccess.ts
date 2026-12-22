import 'server-only';

import { headers } from 'next/headers';
import { isIP } from 'net';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { getClientIp } from '@/lib/security/rateLimit';

export type AdminIpMode = 'off' | 'enforce';
export type AdminIpEffect = 'allow' | 'deny';

export interface AdminIpRule {
  id: string;
  network: string;
  address_family: number;
  prefix_length: number;
  effect: AdminIpEffect;
  reason: string;
  notes: string | null;
  enabled: boolean;
  created_at: string;
  expires_at: string | null;
}

export interface AdminIpSnapshot {
  mode: AdminIpMode;
  currentIp: string;
  rules: AdminIpRule[];
}

function ipv4ToBigInt(ip: string): bigint | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let result = 0n;
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const value = Number(part);
    if (value > 255) return null;
    result = (result << 8n) + BigInt(value);
  }
  return result;
}

function ipv6ToBigInt(ip: string): bigint | null {
  let value = ip.toLowerCase();
  if (value.includes('%')) return null;

  if (value.includes('.')) {
    const lastColon = value.lastIndexOf(':');
    if (lastColon < 0) return null;
    const v4 = ipv4ToBigInt(value.slice(lastColon + 1));
    if (v4 === null) return null;
    const high = ((v4 >> 16n) & 0xffffn).toString(16);
    const low = (v4 & 0xffffn).toString(16);
    value = value.slice(0, lastColon + 1) + high + ':' + low;
  }

  const halves = value.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const zeros = halves.length === 2 ? 8 - left.length - right.length : 0;
  if (zeros < 0 || (halves.length === 2 && zeros < 1)) return null;
  const groups = halves.length === 2
    ? [...left, ...Array(zeros).fill('0'), ...right]
    : left;
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return null;

  return groups.reduce((result, group) => (result << 16n) + BigInt('0x' + group), 0n);
}

function ipToBigInt(ip: string, family: number): bigint | null {
  if (isIP(ip) !== family) return null;
  return family === 4 ? ipv4ToBigInt(ip) : ipv6ToBigInt(ip);
}

export function doesAdminIpRuleMatch(ip: string, rule: Pick<AdminIpRule, 'network' | 'address_family' | 'prefix_length'>): boolean {
  const family = Number(rule.address_family);
  const width = family === 4 ? 32 : family === 6 ? 128 : 0;
  const prefix = Number(rule.prefix_length);
  if (!width || !Number.isInteger(prefix) || prefix < 0 || prefix > width) return false;

  const clientValue = ipToBigInt(ip, family);
  const networkValue = ipToBigInt(rule.network, family);
  if (clientValue === null || networkValue === null) return false;

  const shift = BigInt(width - prefix);
  return (clientValue >> shift) === (networkValue >> shift);
}

/**
 * More-specific prefixes win. Equal-prefix deny rules take precedence.
 * If at least one active allow rule exists, it forms an allowlist.
 * Without allow rules, unmatched addresses are allowed and matching deny rules block.
 */
export function evaluateAdminIpRules(
  ip: string,
  rules: AdminIpRule[],
  now = Date.now(),
): { allowed: boolean; matchedRule: AdminIpRule | null; allowlistActive: boolean } {
  const active = rules.filter((rule) =>
    rule.enabled && (!rule.expires_at || new Date(rule.expires_at).getTime() > now)
  );
  const allowlistActive = active.some((rule) => rule.effect === 'allow');
  const matches = active
    .filter((rule) => doesAdminIpRuleMatch(ip, rule))
    .sort((a, b) => b.prefix_length - a.prefix_length || (a.effect === b.effect ? 0 : a.effect === 'deny' ? -1 : 1));
  const matchedRule = matches[0] || null;

  if (matchedRule) {
    return { allowed: matchedRule.effect === 'allow', matchedRule, allowlistActive };
  }
  return { allowed: !allowlistActive, matchedRule: null, allowlistActive };
}

function makeStatusError(message: string, statusCode: number): Error & { statusCode: number } {
  return Object.assign(new Error(message), { statusCode });
}

export async function getAdminIpRequestAddress(): Promise<string> {
  if (process.env.DOCUNEXA_TEST_ENV === 'true') return '127.0.0.1';
  try {
    const requestHeaders = await headers();
    const request = new Request('https://docunexa.internal/admin', {
      headers: Object.fromEntries(requestHeaders.entries()),
    });
    return getClientIp(request);
  } catch {
    return process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1';
  }
}

export async function getAdminIpSnapshot(): Promise<AdminIpSnapshot> {
  const admin = createAdminSupabaseClient() as any;
  const currentIp = await getAdminIpRequestAddress();

  const { data: setting, error: settingsError } = await admin
    .from('ip_access_settings')
    .select('mode')
    .eq('singleton', true)
    .maybeSingle();
  if (settingsError) {
    throw makeStatusError('IP access settings are temporarily unavailable.', 503);
  }

  const { data: rules, error: rulesError } = await admin
    .from('ip_access_rules')
    .select('id, network, address_family, prefix_length, effect, reason, notes, enabled, created_at, expires_at')
    .order('created_at', { ascending: false })
    .limit(200);
  if (rulesError) {
    throw makeStatusError('IP access rules are temporarily unavailable.', 503);
  }

  const mode = setting?.mode === 'enforce' ? 'enforce' : 'off';
  return { mode, currentIp, rules: (rules || []) as AdminIpRule[] };
}

export async function assertCurrentAdminIpAllowed(): Promise<void> {
  if (process.env.DOCUNEXA_TEST_ENV === 'true') return;
  const snapshot = await getAdminIpSnapshot();
  if (snapshot.mode !== 'enforce') return;

  if (isIP(snapshot.currentIp) === 0) {
    throw makeStatusError('The current client IP could not be verified. Administrator access is blocked by the active IP policy.', 403);
  }

  const decision = evaluateAdminIpRules(snapshot.currentIp, snapshot.rules);
  if (!decision.allowed) {
    throw makeStatusError('Your current IP address is not permitted by the administrator IP access policy.', 403);
  }
}
