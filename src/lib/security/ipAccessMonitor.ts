import { NextResponse } from 'next/server';
import {
  evaluateIpAccessDryRun, getIpAccessEnforcementGate, getTrustedClientIp,
  isIpAccessRecoveryPath, type IpAccessRuleForEvaluation,
} from '@/lib/security/ipNetwork';

interface MonitorConfig {
  mode: 'off' | 'dry_run' | 'enforce';
  rules: IpAccessRuleForEvaluation[];
  supabaseUrl: string;
  serviceRoleKey: string;
}
let cachedConfig: (MonitorConfig & { expiresAt: number }) | null = null;
const CONFIG_CACHE_MS = 5_000;
function isAdminArea(path: string): boolean {
  return path === '/admin' || path.startsWith('/admin/') || path === '/api/admin' || path.startsWith('/api/admin/');
}
function platformBaseUrl(): string | null {
  const value = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return value ? value.replace(/\/+$/, '') : null;
}
export function normalizeIpAccessRules(rows: unknown): IpAccessRuleForEvaluation[] {
  if (!Array.isArray(rows)) return [];
  return rows.flatMap((candidate: unknown) => {
    if (!candidate || typeof candidate !== 'object') return [];
    const row = candidate as Record<string, unknown>;
    if (typeof row.id !== 'string' || typeof row.network !== 'string' ||
      (row.effect !== 'allow' && row.effect !== 'deny') || typeof row.enabled !== 'boolean' ||
      (row.expires_at !== null && typeof row.expires_at !== 'string')) return [];
    return [{ id: row.id, network: row.network, effect: row.effect, enabled: row.enabled, expiresAt: row.expires_at }];
  });
}
async function fetchMonitorConfig(): Promise<MonitorConfig | null> {
  const supabaseUrl = platformBaseUrl();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return null;
  const headers = { apikey: serviceRoleKey, Authorization: 'Bearer ' + serviceRoleKey, Accept: 'application/json' };
  const settingsResponse = await fetch(
    supabaseUrl + '/rest/v1/ip_access_settings?select=mode&singleton=eq.true&limit=1',
    { method: 'GET', headers, cache: 'no-store' },
  );
  if (!settingsResponse.ok) return null;
  const settings = await settingsResponse.json();
  const rawMode = Array.isArray(settings) ? settings[0]?.mode : null;
  const mode: MonitorConfig['mode'] = rawMode === 'dry_run' || rawMode === 'enforce' ? rawMode : 'off';
  if (mode === 'off') return { mode: 'off', rules: [], supabaseUrl, serviceRoleKey };
  const rulesResponse = await fetch(
    supabaseUrl + '/rest/v1/ip_access_rules?select=id,network,effect,enabled,expires_at&enabled=eq.true&limit=500',
    { method: 'GET', headers, cache: 'no-store' },
  );
  if (!rulesResponse.ok) return null;
  return { mode, rules: normalizeIpAccessRules(await rulesResponse.json()), supabaseUrl, serviceRoleKey };
}
async function getMonitorConfig(): Promise<MonitorConfig | null> {
  const now = Date.now();
  if (cachedConfig && cachedConfig.expiresAt > now) return cachedConfig;
  try {
    const config = await fetchMonitorConfig();
    if (!config) { cachedConfig = null; return null; }
    cachedConfig = { ...config, expiresAt: now + CONFIG_CACHE_MS };
    return config;
  } catch { cachedConfig = null; return null; }
}
async function createClientHash(ip: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const signature = await crypto.subtle.sign('HMAC', key, encoder.encode('docunexa:ip-access-observation:' + ip));
  return Array.from(new Uint8Array(signature)).map((byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 32);
}
export async function monitorIpAccessDryRun(request: Request): Promise<void> {
  const url = new URL(request.url);
  if (isAdminArea(url.pathname) || isIpAccessRecoveryPath(url.pathname)) return;
  const config = await getMonitorConfig();
  if (!config || config.mode !== 'dry_run' || config.rules.length === 0) return;
  const production = process.env.NODE_ENV === 'production' && process.env.DOCUNEXA_TEST_ENV !== 'true';
  const ip = getTrustedClientIp(request.headers, production, process.env.DOCUNEXA_TRUSTED_PROXY || '');
  if (!ip) return;
  const gate = getIpAccessEnforcementGate();
  const decision = evaluateIpAccessDryRun(ip, config.rules, url.pathname, Date.now(), gate.recoveryNetworks);
  if (decision.status !== 'would_block' || !decision.ruleId) return;
  try {
    const hash = await createClientHash(ip, config.serviceRoleKey);
    await fetch(config.supabaseUrl + '/rest/v1/rpc/record_ip_access_observation', {
      method: 'POST',
      headers: { apikey: config.serviceRoleKey, Authorization: 'Bearer ' + config.serviceRoleKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_rule_id: decision.ruleId, p_client_ip_hash: hash,
        p_surface: url.pathname.startsWith('/api/') ? 'public_api' : 'public_page',
      }),
      cache: 'no-store',
    });
  } catch { /* Best-effort telemetry never affects request availability. */ }
}
/** Runs before authentication/render/API work; unavailable state fails closed after approval. */
export async function enforceIpAccess(request: Request): Promise<NextResponse | null> {
  const pathname = new URL(request.url).pathname;
  if (isIpAccessRecoveryPath(pathname)) return null;
  const gate = getIpAccessEnforcementGate();
  if (!gate.approved) return null;
  const config = await getMonitorConfig();
  if (!config) return NextResponse.json(
    { error: 'IP access control is temporarily unavailable. Please try again shortly.' },
    { status: 503, headers: { 'Cache-Control': 'private, no-store', 'Retry-After': '5' } },
  );
  if (config.mode !== 'enforce') return null;
  const production = process.env.NODE_ENV === 'production' && process.env.DOCUNEXA_TEST_ENV !== 'true';
  const ip = getTrustedClientIp(request.headers, production, process.env.DOCUNEXA_TRUSTED_PROXY || '');
  if (!ip) return NextResponse.json(
    { error: 'IP access control could not verify the request source. Please try again shortly.' },
    { status: 503, headers: { 'Cache-Control': 'private, no-store', 'Retry-After': '5' } },
  );
  const decision = evaluateIpAccessDryRun(ip, config.rules, pathname, Date.now(), gate.recoveryNetworks);
  if (decision.status === 'would_block') return NextResponse.json(
    { error: 'Access from this network is restricted.' },
    { status: 403, headers: { 'Cache-Control': 'private, no-store' } },
  );
  if (decision.status === 'unknown_client') return NextResponse.json(
    { error: 'IP access control could not verify the request source. Please try again shortly.' },
    { status: 503, headers: { 'Cache-Control': 'private, no-store', 'Retry-After': '5' } },
  );
  return null;
}
