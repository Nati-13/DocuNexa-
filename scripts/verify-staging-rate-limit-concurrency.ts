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
 * 3. Generates a cryptographically unique ephemeral test key.
 * 4. Automatically deletes its own test key from the database after verification.
 * 5. Opt-in: excluded from default offline regression test runner (run-tests.mjs).
 *
 * Exact Staging-Only Command:
 *   npx tsx scripts/verify-staging-rate-limit-concurrency.ts
 *   or:
 *   node scripts/run-staging.mjs exec tsx scripts/verify-staging-rate-limit-concurrency.ts
 */

import fs from 'fs';
import path from 'path';
import { createClient } from '@supabase/supabase-js';

const STAGING_PROJECT_REF = 'geohojaknkovgecxgroa';
const PRODUCTION_PROJECT_REF = 'sztdcptdaxsqbazfbvhh';

function loadStagingCredentials() {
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

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !key) {
    console.error('ERROR: Missing staging credentials (NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY).');
    console.error('Provide them via shell environment or .env.staging.local.');
    process.exit(1);
  }

  // Strict production prohibition check
  if (url.includes(PRODUCTION_PROJECT_REF)) {
    console.error(`FATAL: Attempted to run staging concurrency verification against PRODUCTION (${PRODUCTION_PROJECT_REF})!`);
    console.error('This test is strictly prohibited on production. Aborting immediately.');
    process.exit(1);
  }

  // Must match approved staging project
  if (!url.includes(STAGING_PROJECT_REF)) {
    console.error(`FATAL: Target database URL does not match approved staging project (${STAGING_PROJECT_REF}). URL: ${url}`);
    process.exit(1);
  }

  return { url, key };
}

async function runStagingConcurrencyVerification() {
  console.log('================================================================');
  console.log('  DOCUNEXA 2.0 — STAGING ATOMIC CONCURRENCY VERIFICATION         ');
  console.log('================================================================');

  const { url, key } = loadStagingCredentials();
  console.log(`Target Staging Project: ${STAGING_PROJECT_REF}`);

  const supabase = createClient(url, key, {
    auth: { persistSession: false },
  });

  // Generate an ephemeral unique test key
  const uniqueId = `${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  const testKey = `staging_concurrency_test_${uniqueId}`;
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

runStagingConcurrencyVerification().catch((err) => {
  console.error('\n❌ STAGING CONCURRENCY VERIFICATION FAILED:', err.message);
  process.exit(1);
});
