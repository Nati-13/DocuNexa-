/**
 * Content Security Policy helpers for DocuNexa.
 * Builds connect-src dynamically from the explicitly configured NEXT_PUBLIC_SUPABASE_URL origin
 * without hardcoding production project hostnames or allowing wildcards.
 */

export interface SupabaseCspOriginResolution {
  valid: boolean;
  origin: string | null;
  connectOrigins: string[];
  reason?: string;
}

const VALID_HOSTNAME_PATTERN = /^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$/i;

/**
 * Validates NEXT_PUBLIC_SUPABASE_URL and returns its exact HTTPS + WSS (or loopback HTTP + WS) origins.
 * Rejects wildcards, multi-host strings, CSP directive separators, userinfo, and arbitrary schemes.
 */
export function resolveSupabaseConnectOrigins(
  rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
): SupabaseCspOriginResolution {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { valid: false, origin: null, connectOrigins: [], reason: 'Missing Supabase URL.' };
  }

  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return { valid: false, origin: null, connectOrigins: [], reason: 'Empty Supabase URL.' };
  }

  if (/[\s*;,'"<>\\`]/.test(trimmed)) {
    return {
      valid: false,
      origin: null,
      connectOrigins: [],
      reason: 'Supabase URL contains prohibited whitespace, wildcard, or delimiter characters.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, origin: null, connectOrigins: [], reason: 'Malformed Supabase URL.' };
  }

  if (parsed.username || parsed.password) {
    return {
      valid: false,
      origin: null,
      connectOrigins: [],
      reason: 'Supabase URL must not contain embedded credentials.',
    };
  }

  const hostname = parsed.hostname;
  if (!hostname || hostname.includes('*') || !VALID_HOSTNAME_PATTERN.test(hostname)) {
    return {
      valid: false,
      origin: null,
      connectOrigins: [],
      reason: 'Invalid or wildcard Supabase hostname.',
    };
  }

  if (parsed.protocol === 'https:') {
    const httpsOrigin = `https://${parsed.host}`;
    const wssOrigin = `wss://${parsed.host}`;
    return {
      valid: true,
      origin: httpsOrigin,
      connectOrigins: [httpsOrigin, wssOrigin],
    };
  }

  if (parsed.protocol === 'http:' && (hostname === 'localhost' || hostname === '127.0.0.1')) {
    const httpOrigin = `http://${parsed.host}`;
    const wsOrigin = `ws://${parsed.host}`;
    return {
      valid: true,
      origin: httpOrigin,
      connectOrigins: [httpOrigin, wsOrigin],
    };
  }

  return {
    valid: false,
    origin: null,
    connectOrigins: [],
    reason: 'Supabase URL must use HTTPS (or loopback HTTP for local development).',
  };
}

/**
 * Builds the application Content-Security-Policy header string, preserving existing directives
 * while allowing only the validated active Supabase HTTPS + WSS origins in connect-src.
 */
export function buildContentSecurityPolicy(
  rawSupabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL,
  enableBrowserLocalAI =
    process.env.NEXT_PUBLIC_DOCUNEXA_LOCAL_SUPPORT_AI_ENABLED === 'true'
): string {
  const { connectOrigins } = resolveSupabaseConnectOrigins(rawSupabaseUrl);

  const connectSrcParts = [
    "'self'",
    ...connectOrigins,
    'https://quge5.com',
    'https://*.quge5.com',
    'https://al5sm.com',
    'https://*.al5sm.com',
    'https://cdn.jsdelivr.net',
  ];

  // WebLLM downloads its model weights from Hugging Face and the compiled
  // WebGPU model library from raw.githubusercontent.com. Add these exact
  // download hosts only for the Preview build with local support enabled.
  if (enableBrowserLocalAI) {
    connectSrcParts.push(
      'https://huggingface.co',
      'https://cas-server.xethub.hf.co',
      'https://cas-server.xethub-eu.hf.co',
      'https://transfer.xethub.hf.co',
      'https://transfer.xethub-eu.hf.co',
      'https://us.aws.cdn.hf.co',
      'https://us.gcp.cdn.hf.co',
      'https://cdn-lfs-us-1.hf.co',
      'https://cdn-lfs-eu-1.hf.co',
      'https://raw.githubusercontent.com'
    );
  }

  const scriptSrcParts = [
    "'self'",
    "'unsafe-eval'",
    "'unsafe-inline'",
    ...(enableBrowserLocalAI ? ["'wasm-unsafe-eval'"] : []),
    'https://quge5.com',
    'https://*.quge5.com',
    'https://al5sm.com',
    'https://*.al5sm.com',
    'https://telegram.org',
  ];

  return [
    "default-src 'self'",
    \`script-src \${scriptSrcParts.join(' ')}\`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' data: blob: https:",
    \`connect-src \${connectSrcParts.join(' ')}\`,
    "worker-src 'self' blob:",
    "frame-ancestors 'none'",
  ].join('; ');
}
