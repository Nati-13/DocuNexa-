/**
 * DocuNexa 2.0 — Staging Persistent Rate-Limit Concurrency Verification
 *
 * Opt-in integration script to verify atomic concurrency on the real Supabase staging database.
 * Tests that 20 simultaneous first-use requests on an unseen key correctly allow exactly 5
 * and reject 15 with zero counter-reset races.
 *
 * Safety & Privacy Invariants:
 * 1. Strictly prohibited from running against production (sztdcptdaxsqbazfbvhh).
 * 2. Uses environment-provided staging credentials only; never contains or logs secrets.
 * 3. Enforces strict URL parsing: requires HTTPS and exact hostname geohojaknkovgecxgroa.supabase.co.
 * 4. Rejects custom ports, embedded credentials, query strings, and URL fragments.
 * 5. Never prints credentials or raw URLs containing credentials in error messages.
 * 6. Generates a cryptographically unique ephemeral test key using crypto.randomUUID().
 * 7. Automatically deletes only its own test key from the database after verification.
 * 8. Opt-in: excluded from default offline regression test runner (run-tests.mjs).
 *
 * Exact Staging-Only Command:
 *   npx tsx scripts/verify-staging-rate-limit-concurrency.ts
 *   or:
 *   node scripts/run-staging.mjs exec tsx scripts/verify-staging-rate-limit-concurrency.ts
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { createClient } from '@supabase/supabase-js';

export const STAGING_HOSTNAME = 'geohojaknkovgecxgroa.supabase.co';
export const PRODUCTION_PROJECT_REF = 'sztdcptdaxsqbazfbvhh';

export interface UrlValidationResult {
  valid: boolean;
  error?: string;
  url?: URL;
}

/**
 * Validates that the provided Supabase URL strictly targets the approved staging database.
 * Rejects non-HTTPS protocols, production hosts, lookalikes, ports, credentials, query strings, and fragments.
 * Never includes credentials or URLs containing credentials in error messages.
 */
export function validateStagingSupabaseUrl(rawUrl: string | null | undefined): UrlValidationResult {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.trim().length === 0) {
    return { valid: false, error: 'Database URL is missing or empty.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { valid: false, error: 'Database URL format is invalid.' };
  }

  // 1. Reject embedded credentials (username / password)
  if (parsed.username !== '' || parsed.password !== '') {
    return {
      valid: false,
      error: 'Embedded credentials (username/password) are strictly forbidden in database URL.',
    };
  }

  // 2. Protocol must strictly be HTTPS
  if (parsed.protocol !== 'https:') {
    return {
      valid: false,
      error: `Protocol must strictly be HTTPS, got '${parsed.protocol}'.`,
    };
  }

  const hostname = parsed.hostname.toLowerCase();

  // 3. Reject production database references
  if (hostname.includes(PRODUCTION_PROJECT_REF) || hostname === `${PRODUCTION_PROJECT_REF}.supabase.co`) {
    return {
      valid: false,
      error: `FATAL: Target URL points to PRODUCTION database (${PRODUCTION_PROJECT_REF})! Strictly prohibited.`,
    };
  }

  // 4. Exact hostname match: must be exactly geohojaknkovgecxgroa.supabase.co
  if (hostname !== STAGING_HOSTNAME) {
    return {
      valid: false,
      error: `Hostname must be exactly '${STAGING_HOSTNAME}', got '${hostname}'.`,
    };
  }

  // 5. Reject non-standard ports (HTTPS standard port 443 parses as '' in WHATWG URL)
  if (parsed.port !== '') {
    return {
      valid: false,
      error: `Unexpected port '${parsed.port}' in database URL. Custom ports are not allowed.`,
    };
  }

  // 6. Reject query strings
  if (parsed.search !== '') {
    return {
      valid: false,
      error: 'Query strings are strictly forbidden in database URL.',
    };
  }

  // 7. Reject fragments
  if (parsed.hash !== '') {
    return {
      valid: false,
      error: 'URL fragments are strictly forbidden in database URL.',
    };
  }

  // 8. Reject unexpected non-root paths (Supabase API root is / or empty)
  if (parsed.pathname !== '/' && parsed.pathname !== '') {
    return {
      valid: false,
      error: `Unexpected pathname '${parsed.pathname}' in database URL. Expected root path only.`,
    };
  }

  return { valid: true, url: parsed };
}

export function loadStagingCredentials() {
  // If not already provided by shell environment, attempt to load .env.staging.local
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
    const stagingEnvPath = path.resolve(process.cwd(), '.env.staging.local');
    if (fs.existsSync(stagingEnvPath)) {
      const content = fs.readFileSync(stagingEnvPath, 'utf8');
      for (const line of content.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx > 0) {
          const key = trimmed.slice(0, eqIdx).trim();
          const val = trimmed.slice(eqIdx + 1).trim();
          if (!process.env[key]) {
            process.env[key] = val;
          }
        }
      }
    }
  }

  const rawUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!rawUrl || !key) {
    console.error('ERROR: Missing staging credentials (NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY).');
    console.error('Provide them via shell environment or .env.staging.local.');
    process.exit(1);
  }

  const validation = validateStagingSupabaseUrl(rawUrl);
  if (!validation.valid || !validation.url) {
    console.error(`FATAL: Supabase URL validation failed: ${validation.error}`);
    process.exit(1);
  }

  return { url: validation.url.origin, key };
}

export async function runStagingConcurrencyVerification() {
  console.log('================================================================');
  console.log('  DOCUNEXA 2.0 — STAGING ATOMIC CONCURRENCY VERIFICATION         ');
  console.log('================================================================');

  const { url, key } = loadStagingCredentials();
  console.log(`Target Staging Host: ${STAGING_HOSTNAME}`);

  const supabase = createClient(url, key, {
    auth: { persistSession: false },
  });

  // Generate an ephemeral unique test key using crypto.randomUUID()
  const testKey = `staging_concurrency_test_${crypto.randomUUID()}`;
  const maxRequests = 5;
  const windowSeconds = 60;
  const totalRequests = 20;

  console.log(`Test Key: ${testKey}`);
  console.log(`Configuration: maxRequests=${maxRequests}, windowSeconds=${windowSeconds}, totalConcurrentRequests=${totalRequests}`);

  let allowedCount = 0;
  let blockedCount = 0;
  let errorCount = 0;
  const errorMessages: string[] = [];

  try {
    console.log(`Launching ${totalRequests} simultaneous requests via Promise.all against real check_rate_limit RPC...`);
    const promises = Array.from({ length: totalRequests }, (_, index) =>
      supabase.rpc('check_rate_limit', {
        p_key: testKey,
        p_max_requests: maxRequests,
        p_window_seconds: windowSeconds,
      })
    );

    const responses = await Promise.all(promises);

    for (let i = 0; i < responses.length; i++) {
      const { data, error } = responses[i];
      if (error) {
        errorCount++;
        errorMessages.push(`Request #${i + 1} error: ${error.message}`);
      } else if (data === true) {
        allowedCount++;
      } else if (data === false) {
        blockedCount++;
      }
    }

    console.log('\n--- CONCURRENCY RESULTS ---');
    console.log(`Allowed (true):   ${allowedCount} / ${totalRequests} (Expected: ${maxRequests})`);
    console.log(`Blocked (false):  ${blockedCount} / ${totalRequests} (Expected: ${totalRequests - maxRequests})`);
    console.log(`Errors:           ${errorCount} (Expected: 0)`);

    if (errorMessages.length > 0) {
      console.error('\nEncountered RPC errors:', errorMessages);
    }

    // Verify invariants: exactly maxRequests allowed, remainder blocked, zero errors
    if (allowedCount !== maxRequests) {
      throw new Error(`CONCURRENCY RACE DETECTED: expected exactly ${maxRequests} allowed, but got ${allowedCount}!`);
    }
    if (blockedCount !== totalRequests - maxRequests) {
      throw new Error(`RATE LIMIT FAILURE: expected exactly ${totalRequests - maxRequests} blocked, but got ${blockedCount}!`);
    }
    if (errorCount !== 0) {
      throw new Error(`RPC EXECUTION FAILED: ${errorCount} requests failed with errors.`);
    }

    console.log('\n✅ ATOMIC CONCURRENCY VERIFIED: Race condition completely eliminated on staging PostgreSQL.');
  } finally {
    // Clean up only our own test key
    console.log(`\nCleaning up ephemeral test key from rate_limits table...`);
    const { error: deleteError } = await supabase
      .from('rate_limits')
      .delete()
      .eq('key', testKey);

    if (deleteError) {
      console.warn(`⚠️ Warning: Failed to delete test key ${testKey}: ${deleteError.message}`);
    } else {
      console.log(`Cleaned up test key ${testKey} successfully.`);
    }
  }

  console.log('================================================================\n');
}

// Auto-run if executed directly as entrypoint
const isMain =
  Boolean(process.argv[1]) &&
  process.argv[1].replace(/\\/g, '/').endsWith('verify-staging-rate-limit-concurrency.ts');

if (isMain) {
  runStagingConcurrencyVerification().catch((err) => {
    console.error('\n❌ STAGING CONCURRENCY VERIFICATION FAILED:', err.message);
    process.exit(1);
  });
}
