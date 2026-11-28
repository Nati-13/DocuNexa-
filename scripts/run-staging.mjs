/**
 * DocuNexa — Isolated Staging Environment Launcher
 *
 * Strictly loads ONLY .env.staging.local into a sanitized environment without falling back
 * to .env.local or .env.production via Next.js @next/env, never logs secret values,
 * rejects duplicate keys, and verifies staging credentials/identity fail-closed.
 *
 * Usage:
 *   node scripts/run-staging.mjs dev [-- ...nextArgs]
 *   node scripts/run-staging.mjs build [-- ...nextArgs]
 *   node scripts/run-staging.mjs start [-- ...nextArgs]
 *   node scripts/run-staging.mjs exec <script-or-binary> [...args]
 */

import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { pathToFileURL } from 'url';

const DEFAULT_STAGING_ENV_FILE = '.env.staging.local';

const FORBIDDEN_ENV_BASENAMES = new Set([
  '.env',
  '.env.local',
  '.env.local.backup',
  '.env.production',
  '.env.production.local',
  '.env.development',
  '.env.development.local',
]);

const OS_PASSTHROUGH_KEYS = new Set([
  'PATH',
  'PATHEXT',
  'SYSTEMROOT',
  'COMSPEC',
  'WINDIR',
  'TEMP',
  'TMP',
  'HOME',
  'USERPROFILE',
  'HOMEDRIVE',
  'HOMEPATH',
  'APPDATA',
  'LOCALAPPDATA',
  'PROGRAMDATA',
  'NODE_EXTRA_CA_CERTS',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'TZ',
  'LANG',
  'LC_ALL',
]);

/**
 * Exhaustive list of application env keys referenced in src/ and scripts/ so Next.js's
 * @next/env loadEnvConfig never backfills undefined keys from .env.local or .env.production.
 */
export const MANAGED_APP_ENV_KEYS = [
  'ADMIN_EMAIL',
  'ADMIN_PASSWORD',
  'ADMIN_SETUP_KEY',
  'ANALYTICS_SALT',
  'APTOS_INDEXER_GRAPHQL_URL',
  'APTOS_NODE_URL',
  'APTOS_USDT_ADDRESS',
  'BYBIT_API_KEY',
  'BYBIT_API_SECRET',
  'BYBIT_UID',
  'BYBIT_USDT_POLYGON_ADDRESS',
  'CRYPTO_PAYMENTS_ENABLED',
  'DOCUNEXA_TEST_ENV',
  'EMAIL_FROM',
  'FORCE_SMTP_TEST',
  'NEXT_PUBLIC_ADS_CLIENT_ID',
  'NEXT_PUBLIC_ADS_ENABLED',
  'NEXT_PUBLIC_ADS_PROVIDER',
  'NEXT_PUBLIC_APP_URL',
  'NEXT_PUBLIC_BING_SITE_VERIFICATION',
  'NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION',
  'NEXT_PUBLIC_SITE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY',
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_TELEGRAM_BOT_USERNAME',
  'NEXT_PUBLIC_VERCEL_ENV',
  'NVIDIA_API_BASE_URL',
  'NVIDIA_API_KEY',
  'NVIDIA_MODEL',
  'POLYGON_RPC_URL',
  'PORT',
  'RESEND_API_KEY',
  'SMTP_HOST',
  'SMTP_PASS',
  'SMTP_PORT',
  'SMTP_SECURE',
  'SMTP_USER',
  'SUPABASE_SECRET_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'TELEGRAM_BOT_TOKEN',
  'TELEGRAM_BOT_USERNAME',
  'TELEGRAM_OWNER_CHAT_ID',
  'TELEGRAM_WEBHOOK_SECRET',
  'TRON_API_KEY',
  'TRON_NODE_URL',
  'USDC_POLYGON_ADDRESS',
  'USDC_POLYGON_ENABLED',
  'USDT_TRC20_ADDRESS',
  'USDT_TRC20_ENABLED',
  'VERCEL_ENV',
];

const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const TELEGRAM_USERNAME_PATTERN = /^[a-zA-Z0-9_]{3,64}$/;
const TELEGRAM_TOKEN_PATTERN = /^\d+:[A-Za-z0-9_-]{8,}$/;
const OWNER_CHAT_ID_PATTERN = /^-?\d+$/;

function stripUnquotedInlineComment(rawVal) {
  let out = '';
  let escaped = false;
  for (let i = 0; i < rawVal.length; i++) {
    const ch = rawVal[i];
    if (!escaped && ch === '#' && (i === 0 || /\s/.test(rawVal[i - 1]))) {
      break;
    }
    escaped = !escaped && ch === '\\';
    out += ch;
  }
  return out.trim();
}

/**
 * Strictly parses an env file without logging values and fails on duplicate variable definitions.
 */
export function parseStrictEnvContent(content, sourceName = DEFAULT_STAGING_ENV_FILE) {
  const parsed = Object.create(null);
  const lines = String(content || '').replace(/\r\n?/g, '\n').split('\n');

  for (let idx = 0; idx < lines.length; idx++) {
    const lineNum = idx + 1;
    const trimmed = lines[idx].trim();
    if (!trimmed || trimmed.startsWith('#')) {
      continue;
    }

    const withoutExport = trimmed.startsWith('export ')
      ? trimmed.slice(7).trim()
      : trimmed;

    const eqIdx = withoutExport.indexOf('=');
    if (eqIdx === -1) {
      throw new Error(`Invalid syntax in ${sourceName} at line ${lineNum}: expected KEY=VALUE.`);
    }

    const key = withoutExport.slice(0, eqIdx).trim();
    if (!ENV_KEY_PATTERN.test(key)) {
      throw new Error(`Invalid environment variable name in ${sourceName} at line ${lineNum}.`);
    }

    if (Object.prototype.hasOwnProperty.call(parsed, key)) {
      throw new Error(
        `Duplicate environment variable definition "${key}" found in ${sourceName} (line ${lineNum}). Remove duplicates before running staging.`
      );
    }

    let rawVal = withoutExport.slice(eqIdx + 1).trim();
    if (rawVal.length >= 2) {
      const quote = rawVal[0];
      if ((quote === '"' || quote === "'" || quote === '`') && rawVal.endsWith(quote)) {
        rawVal = rawVal.slice(1, -1);
        if (quote === '"') {
          rawVal = rawVal.replace(/\\n/g, '\n').replace(/\\r/g, '\r');
        }
      } else {
        rawVal = stripUnquotedInlineComment(rawVal);
      }
    } else {
      rawVal = stripUnquotedInlineComment(rawVal);
    }

    parsed[key] = rawVal;
  }

  return parsed;
}

/**
 * Resolves staging env file path and blocks any attempt to point at production/default env files.
 */
export function resolveStagingEnvFilePath(cwd, requestedFile) {
  const target = requestedFile?.trim() || DEFAULT_STAGING_ENV_FILE;
  const resolved = path.isAbsolute(target) ? path.normalize(target) : path.resolve(cwd, target);
  const baseName = path.basename(resolved).toLowerCase();

  if (FORBIDDEN_ENV_BASENAMES.has(baseName)) {
    throw new Error(
      `Refusing to load non-staging environment file "${path.basename(resolved)}" for staging.`
    );
  }

  return resolved;
}

function validateUrlOrigin(rawUrl, varName, options = { allowLoopbackHttp: true, forbidProdHost: false }) {
  const val = (rawUrl || '').trim();
  if (!val || /[\s*;,'"<>\\`]/.test(val)) {
    throw new Error(`Staging configuration invalid: ${varName} is missing or contains invalid characters.`);
  }

  let parsed;
  try {
    parsed = new URL(val);
  } catch {
    throw new Error(`Staging configuration invalid: ${varName} must be a valid URL.`);
  }

  if (parsed.username || parsed.password || parsed.hostname.includes('*')) {
    throw new Error(`Staging configuration invalid: ${varName} must not contain credentials or wildcards.`);
  }

  const hostLower = parsed.hostname.toLowerCase();
  const isLoopback = hostLower === 'localhost' || hostLower === '127.0.0.1';
  if (parsed.protocol !== 'https:' && !(options.allowLoopbackHttp && parsed.protocol === 'http:' && isLoopback)) {
    throw new Error(`Staging configuration invalid: ${varName} must use HTTPS (or loopback HTTP locally).`);
  }

  if (options.forbidProdHost && (hostLower === 'docunexa.pro.et' || hostLower === 'www.docunexa.pro.et')) {
    throw new Error(
      `Staging isolation blocked: ${varName} must not point to the production host (docunexa.pro.et).`
    );
  }

  return parsed;
}

/**
 * Validates staging-only configuration fail-closed and produces an isolated env object
 * with explicit empty guards blocking @next/env fallback to .env.local or .env.production.
 */
export function buildIsolatedStagingEnv(parsedEnv, options = {}) {
  const mode = options.mode || 'dev';
  const baseOsEnv = options.baseOsEnv || process.env;

  const supabaseParsed = validateUrlOrigin(
    parsedEnv.NEXT_PUBLIC_SUPABASE_URL,
    'NEXT_PUBLIC_SUPABASE_URL',
    { allowLoopbackHttp: true, forbidProdHost: true }
  );
  if (
    parsedEnv.PRODUCTION_SUPABASE_HOST &&
    supabaseParsed.hostname.toLowerCase() === parsedEnv.PRODUCTION_SUPABASE_HOST.toLowerCase()
  ) {
    throw new Error('Staging isolation blocked: NEXT_PUBLIC_SUPABASE_URL matches production host.');
  }

  const pubKey = (
    parsedEnv.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    parsedEnv.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim();
  if (!pubKey) {
    throw new Error(
      'Staging configuration incomplete: define NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY or NEXT_PUBLIC_SUPABASE_ANON_KEY in .env.staging.local.'
    );
  }

  const serviceKey = (
    parsedEnv.SUPABASE_SERVICE_ROLE_KEY ||
    parsedEnv.SUPABASE_SECRET_KEY ||
    ''
  ).trim();
  if (!serviceKey) {
    throw new Error(
      'Staging configuration incomplete: define SUPABASE_SERVICE_ROLE_KEY (or SUPABASE_SECRET_KEY) in .env.staging.local.'
    );
  }

  const botToken = (parsedEnv.TELEGRAM_BOT_TOKEN || '').trim();
  if (!TELEGRAM_TOKEN_PATTERN.test(botToken)) {
    throw new Error(
      'Staging configuration incomplete: TELEGRAM_BOT_TOKEN must be set to the staging Telegram bot token.'
    );
  }

  const rawBotUser = (parsedEnv.TELEGRAM_BOT_USERNAME || '').trim().replace(/^@+/, '');
  if (!TELEGRAM_USERNAME_PATTERN.test(rawBotUser)) {
    throw new Error(
      'Staging configuration incomplete: TELEGRAM_BOT_USERNAME must be configured (e.g. DocuNexa_Staging_Support_bot).'
    );
  }
  if (rawBotUser.toLowerCase() === 'docunexa_bot') {
    throw new Error(
      'Staging isolation blocked: TELEGRAM_BOT_USERNAME cannot use production bot @docunexa_bot.'
    );
  }

  const rawPublicBotUser = (parsedEnv.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME || '')
    .trim()
    .replace(/^@+/, '');
  if (rawPublicBotUser && rawPublicBotUser.toLowerCase() !== rawBotUser.toLowerCase()) {
    throw new Error(
      'Staging configuration mismatch: NEXT_PUBLIC_TELEGRAM_BOT_USERNAME differs from TELEGRAM_BOT_USERNAME.'
    );
  }

  const webhookSecret = (parsedEnv.TELEGRAM_WEBHOOK_SECRET || '').trim();
  if (webhookSecret.length < 8) {
    throw new Error(
      'Staging configuration incomplete: TELEGRAM_WEBHOOK_SECRET must be set (>= 8 characters).'
    );
  }

  const ownerChatId = (parsedEnv.TELEGRAM_OWNER_CHAT_ID || '').trim();
  if (!OWNER_CHAT_ID_PATTERN.test(ownerChatId)) {
    throw new Error(
      'Staging configuration incomplete: TELEGRAM_OWNER_CHAT_ID must be set to a valid Telegram chat ID.'
    );
  }

  const nvidiaKey = (parsedEnv.NVIDIA_API_KEY || '').trim();
  if (nvidiaKey.length < 8) {
    throw new Error(
      'Staging configuration incomplete: NVIDIA_API_KEY must be configured in .env.staging.local.'
    );
  }

  const siteUrlParsed = validateUrlOrigin(
    parsedEnv.NEXT_PUBLIC_SITE_URL,
    'NEXT_PUBLIC_SITE_URL',
    { allowLoopbackHttp: true, forbidProdHost: true }
  );

  if (parsedEnv.NEXT_PUBLIC_APP_URL) {
    const appUrlParsed = validateUrlOrigin(
      parsedEnv.NEXT_PUBLIC_APP_URL,
      'NEXT_PUBLIC_APP_URL',
      { allowLoopbackHttp: true, forbidProdHost: true }
    );
    if (appUrlParsed.origin !== siteUrlParsed.origin) {
      throw new Error(
        'Staging configuration mismatch: NEXT_PUBLIC_APP_URL origin must match NEXT_PUBLIC_SITE_URL.'
      );
    }
  }

  // Construct clean isolated environment with OS-only passthrough
  const isolatedEnv = {};
  for (const [k, v] of Object.entries(baseOsEnv)) {
    if (OS_PASSTHROUGH_KEYS.has(k.toUpperCase()) && v !== undefined) {
      isolatedEnv[k] = v;
    }
  }

  // Block Next.js @next/env fallback for every app-known variable not defined in staging
  for (const key of MANAGED_APP_ENV_KEYS) {
    isolatedEnv[key] = '';
  }

  // Apply parsed staging variables cleanly
  for (const [k, v] of Object.entries(parsedEnv)) {
    isolatedEnv[k] = v;
  }

  // Normalize runtime metadata and mirrors
  isolatedEnv.NODE_ENV =
    mode === 'dev' ? 'development' : mode === 'build' || mode === 'start' ? 'production' : (parsedEnv.NODE_ENV || 'development');
  isolatedEnv.DOCUNEXA_ACTIVE_ENV = 'staging';
  isolatedEnv.NEXT_PUBLIC_SITE_URL = siteUrlParsed.origin;
  isolatedEnv.NEXT_PUBLIC_APP_URL = siteUrlParsed.origin;
  isolatedEnv.NEXT_PUBLIC_SUPABASE_URL = supabaseParsed.origin;
  isolatedEnv.TELEGRAM_BOT_USERNAME = rawBotUser;
  isolatedEnv.NEXT_PUBLIC_TELEGRAM_BOT_USERNAME = rawBotUser;
  isolatedEnv.PORT = (parsedEnv.PORT || '3001').trim() || '3001';

  return isolatedEnv;
}

function parseCliArgs(argv) {
  const args = argv.slice(2);
  let envFile = null;
  const remaining = [];

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--env-file' && i + 1 < args.length) {
      envFile = args[++i];
    } else if (arg.startsWith('--env-file=')) {
      envFile = arg.slice('--env-file='.length);
    } else {
      remaining.push(arg);
    }
  }

  const command = remaining[0] || '';
  const extraArgs = remaining.slice(1);
  return { command, extraArgs, envFile };
}

function runMain() {
  const cwd = process.cwd();
  const { command, extraArgs, envFile } = parseCliArgs(process.argv);

  if (!['dev', 'build', 'start', 'exec'].includes(command)) {
    console.error('Usage: node scripts/run-staging.mjs <dev|build|start|exec> [--env-file=<path>] [args...]');
    process.exit(1);
  }

  const resolvedEnvPath = resolveStagingEnvFilePath(cwd, envFile);
  if (!fs.existsSync(resolvedEnvPath)) {
    console.error(
      `[staging] Missing staging environment file: ${path.basename(resolvedEnvPath)}. Refusing to fall back to .env.local.`
    );
    process.exit(1);
  }

  const rawContent = fs.readFileSync(resolvedEnvPath, 'utf8');
  const parsed = parseStrictEnvContent(rawContent, path.basename(resolvedEnvPath));
  const stagingEnv = buildIsolatedStagingEnv(parsed, { mode: command });

  console.log(
    `[staging] Loaded isolated staging environment from ${path.basename(resolvedEnvPath)} (bot=@${stagingEnv.TELEGRAM_BOT_USERNAME}, site=${stagingEnv.NEXT_PUBLIC_SITE_URL}, distDir=.next-staging).`
  );

  let spawnArgs;
  if (command === 'exec') {
    if (extraArgs.length === 0) {
      console.error('[staging] Missing target script/command for exec.');
      process.exit(1);
    }
    const [target, ...rest] = extraArgs;
    if (target === 'tsx') {
      const tsxCli = path.join(cwd, 'node_modules', 'tsx', 'dist', 'cli.mjs');
      spawnArgs = [tsxCli, ...rest];
    } else if (
      target === 'node' ||
      path.resolve(target).toLowerCase() === path.resolve(process.execPath).toLowerCase()
    ) {
      spawnArgs = [...rest];
    } else {
      spawnArgs = [target, ...rest];
    }
  } else {
    const nextBin = path.join(cwd, 'node_modules', 'next', 'dist', 'bin', 'next');
    const hasExplicitPort = extraArgs.some((a) => a === '-p' || a === '--port' || a.startsWith('--port='));
    const portArgs = (command === 'dev' || command === 'start') && !hasExplicitPort
      ? ['-p', stagingEnv.PORT]
      : [];
    spawnArgs = [nextBin, command, ...portArgs, ...extraArgs];
  }

  // Preserve tracked TypeScript/Next config files against Next.js distDir mutations
  const trackedFileBackups = [];
  if (command === 'dev' || command === 'build') {
    for (const relFile of ['tsconfig.json', 'next-env.d.ts']) {
      const fullPath = path.join(cwd, relFile);
      if (fs.existsSync(fullPath)) {
        trackedFileBackups.push({
          fullPath,
          rawBytes: fs.readFileSync(fullPath),
        });
      }
    }
  }

  const restoreTrackedFiles = () => {
    for (const entry of trackedFileBackups) {
      try {
        const current = fs.existsSync(entry.fullPath) ? fs.readFileSync(entry.fullPath) : null;
        if (!current || !current.equals(entry.rawBytes)) {
          fs.writeFileSync(entry.fullPath, entry.rawBytes);
        }
      } catch {
        // Best-effort restore on exit
      }
    }
  };

  const child = spawn(process.execPath, spawnArgs, {
    cwd,
    env: stagingEnv,
    stdio: 'inherit',
  });

  const forwardSignal = (sig) => {
    try {
      child.kill(sig);
    } catch {}
    restoreTrackedFiles();
  };
  process.on('SIGINT', () => forwardSignal('SIGINT'));
  process.on('SIGTERM', () => forwardSignal('SIGTERM'));

  child.on('exit', (code, signal) => {
    restoreTrackedFiles();
    if (signal) {
      process.kill(process.pid, signal);
      return;
    }
    process.exit(code ?? 1);
  });
}

const isEntrypoint =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  process.argv[1] &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isEntrypoint) {
  try {
    runMain();
  } catch (err) {
    console.error('[staging] Fatal configuration error:', err instanceof Error ? err.message : String(err));
    process.exit(1);
  }
}

