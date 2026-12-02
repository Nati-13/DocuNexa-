import {
  evaluateIpAccessDryRun,
  getTrustedClientIp,
  type IpAccessRuleForEvaluation,
} from '@/lib/security/ipNetwork';

interface MonitorConfig {
  mode: 'off' | 'dry_run';
  rules: IpAccessRuleForEvaluation[];
  supabaseUrl: string;
  serviceRoleKey: string;
}

let cachedConfig: (MonitorConfig & { expiresAt: number }) | null = null;
const CONFIG_CACHE_MS = 15_000;

function adminRecoveryPath(pathname: string): boolean {
  return pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname === '/api/admin' ||
    pathname.startsWith('/api/admin/');
}

function platformBaseUrl(): string | null {
  const value = process.env.NEXT_PUBLIC_SUPABASE_URL;
  if (!value) return null;
  return value.replace(/\/+$/, '');
}

/**
 * Convert PostgREST's snake_case row shape to the camelCase evaluator model.
 * Invalid rows are ignored rather than being treated as permanent rules.
 */
export function normalizeIpAccessRules(rows: unknown): IpAccessRuleForEvaluation[] {
  if (!Array.isArray(rows)) return [];

  return rows.flatMap((candidate: unknown) => {
    if (!candidate || typeof candidate !== 'object') return [];
    const row = candidate as Record<string, unknown>;

    if (
      typeof row.id !== 'string' ||
      typeof row.network !== 'string' ||
      (row.effect !== 'allow' && row.effect !== 'deny') ||
      typeof row.enabled !== 'boolean' ||
      (row.expires_at !== null && typeof row.expires_at !== 'string')
    ) {
      return [];
    }

    return [{
      id: row.id,
      network: row.network,
      effect: row.effect,
      enabled: row.enabled,
      expiresAt: row.expires_at,
    }];
  });
}

async function fetchMonitorConfig(): Promise<MonitorConfig | null> {
  const supabaseUrl = platformBaseUrl();
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !serviceRoleKey) return null;

  const headers = {
    apikey: serviceRoleKey,
    Authorization: 'Bearer ' + serviceRoleKey,
    Accept: 'application/json',
  };

  const settingsResponse = await fetch(
    supabaseUrl + '/rest/v1/ip_access_settings?select=mode&singleton=eq.true&limit=1',
    { method: 'GET', headers, cache: 'no-store' },
  );
  if (!settingsResponse.ok) return null;

  const settings = await settingsResponse.json();
  const mode = Array.isArray(settings) && settings[0]?.mode === 'dry_run'
    ? 'dry_run'
    : 'off';

  if (mode !== 'dry_run') {
    return { mode: 'off', rules: [], supabaseUrl, serviceRoleKey };
  }

  const rulesResponse = await fetch(
    supabaseUrl + '/rest/v1/ip_access_rules?select=id,network,effect,enabled,expires_at&enabled=eq.true&limit=500',
    { method: 'GET', headers, cache: 'no-store' },
  );
  if (!rulesResponse.ok) return null;

  const rules = await rulesResponse.json();
  return {
    mode,
    rules: normalizeIpAccessRules(rules),
    supabaseUrl,
    serviceRoleKey,
  };
}

async function getMonitorConfig(): Promise<MonitorConfig | null> {
  const now = Date.now();
  if (cachedConfig && cachedConfig.expiresAt > now) {
    return cachedConfig;
  }

  try {
    const config = await fetchMonitorConfig();
    if (!config) {
      cachedConfig = null;
      return null;
    }

    cachedConfig = { ...config, expiresAt: now + CONFIG_CACHE_MS };
    return config;
  } catch {
    cachedConfig = null;
    return null;
  }
}

async function createClientHash(ip: string, secret: string): Promise<string> {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    encoder.encode('docunexa:ip-access-observation:' + ip),
  );
  return Array.from(new Uint8Array(signature))
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
    .slice(0, 32);
}

/**
 * Evaluates public requests against active IP rules in dry-run mode.
 * This function only records a hashed observation; it never changes a response,
 * rejects a request, or blocks an authenticated admin recovery route.
 */
export async function monitorIpAccessDryRun(request: Request): Promise<void> {
  const requestUrl = new URL(request.url);
  if (adminRecoveryPath(requestUrl.pathname)) return;

  const config = await getMonitorConfig();
  if (!config || config.mode !== 'dry_run' || config.rules.length === 0) return;

  const isProduction =
    process.env.NODE_ENV === 'production' &&
    process.env.DOCUNEXA_TEST_ENV !== 'true';
  const clientIp = getTrustedClientIp(request.headers, isProduction);
  if (!clientIp) return;

  const decision = evaluateIpAccessDryRun(
    clientIp,
    config.rules,
    requestUrl.pathname,
  );
  if (decision.status !== 'would_block' || !decision.ruleId) return;

  try {
    const clientIpHash = await createClientHash(clientIp, config.serviceRoleKey);
    const surface = requestUrl.pathname.startsWith('/api/')
      ? 'public_api'
      : 'public_page';

    await fetch(
      config.supabaseUrl + '/rest/v1/rpc/record_ip_access_observation',
      {
        method: 'POST',
        headers: {
          apikey: config.serviceRoleKey,
          Authorization: 'Bearer ' + config.serviceRoleKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          p_rule_id: decision.ruleId,
          p_client_ip_hash: clientIpHash,
          p_surface: surface,
        }),
        cache: 'no-store',
      },
    );
  } catch {
    // Dry-run telemetry is best-effort and must never affect request availability.
  }
}
