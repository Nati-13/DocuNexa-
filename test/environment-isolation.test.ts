/**
 * DocuNexa — Environment Isolation & Production Defense Test Suite (Revision 2.6.17)
 *
 * Strictly offline unit tests verifying fail-closed environment isolation,
 * browser vs. server validation separation, and rejection of unauthorized production access.
 *
 * ZERO network connections. ZERO live database queries. Mock/synthetic data only.
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import {
  assertDatabaseAccessSafety,
  assertBrowserDatabaseAccessSafety,
  assertServerDatabaseAccessSafety,
  extractSupabaseProjectRef,
  isGenuineProductionServerDeployment,
  isGenuineProductionDeployment,
  isLocalBrowserHostname,
  isApprovedProductionBrowserHostname,
  isApprovedPreviewOrStagingBrowserHostname,
  PRODUCTION_SUPABASE_PROJECT_REF,
  STAGING_SUPABASE_PROJECT_REF,
} from '../src/lib/supabase/envGuard';
import {
  createAdminSupabaseClient,
  createServerSupabaseClient,
  setMockAdminSupabaseClient,
  setMockServerSupabaseClient,
} from '../src/lib/supabase/server';
import { createClient } from '../src/lib/supabase/client';

const STAGING_URL = `https://${STAGING_SUPABASE_PROJECT_REF}.supabase.co`;
const PROD_URL = `https://${PRODUCTION_SUPABASE_PROJECT_REF}.supabase.co`;
const UNKNOWN_URL = 'https://unknownref998877.supabase.co';

const SAVED_ENV = { ...process.env };

function restoreEnv() {
  process.env = { ...SAVED_ENV };
  setMockAdminSupabaseClient(null);
  setMockServerSupabaseClient(null);
  delete (global as any).window;
}

async function runTests() {
  console.log('--- RUNNING REVISION 2.6.17 ENVIRONMENT ISOLATION & DEFENSE TESTS ---\n');
  let passed = 0;
  let total = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      restoreEnv();
      await fn();
      console.log(`✓ [PASS] Test ${total}: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`❌ [FAIL] Test ${total}: ${name}`);
      console.error(`   Error: ${err.message || err}`);
      throw err;
    } finally {
      restoreEnv();
    }
  }

  // 1. Local process sets all three Vercel flags and still CANNOT authorize production access
  await test('Local process setting VERCEL=1, NODE_ENV=production, VERCEL_ENV=production alone is REJECTED', () => {
    process.env.VERCEL = '1';
    (process.env as any).NODE_ENV = 'production';
    process.env.VERCEL_ENV = 'production';
    delete process.env.DOCUNEXA_TEST_ENV;
    delete process.env.VERCEL_DEPLOYMENT_ID;
    delete process.env.VERCEL_REGION;
    delete process.env.VERCEL_URL;
    process.env.NEXT_PUBLIC_SUPABASE_URL = PROD_URL;

    // Must evaluate isGenuineProductionServerDeployment as FALSE
    assert.strictEqual(
      isGenuineProductionServerDeployment(),
      false,
      'Setting VERCEL=1 alone must NOT grant production server deployment status'
    );

    // assertServerDatabaseAccessSafety must fail closed
    assert.throws(
      () => {
        assertServerDatabaseAccessSafety(PROD_URL);
      },
      (err: any) => {
        return (
          err.message.includes('[CRITICAL_ENVIRONMENT_GUARD_VIOLATION]') &&
          err.message.includes(PRODUCTION_SUPABASE_PROJECT_REF)
        );
      }
    );
  });

  // 2. Production browser client initializes successfully without access to server-only environment variables
  await test('Production browser client initializes on docunexa.pro.et without server-only env vars', () => {
    // Simulate browser runtime on production domain
    (global as any).window = {
      location: { hostname: 'docunexa.pro.et' },
    };
    // Ensure server-only variables are stripped (as Next.js does in client bundles)
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL_DEPLOYMENT_ID;
    delete process.env.VERCEL_REGION;
    (process.env as any).NODE_ENV = 'production';
    process.env.NEXT_PUBLIC_VERCEL_ENV = 'production';
    process.env.NEXT_PUBLIC_SUPABASE_URL = PROD_URL;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'synthetic_browser_anon_key_prod';

    const client = createClient();
    assert.ok(client, 'Browser client must initialize cleanly in production without error');
  });

  // 3. Local browser client rejects an accidentally configured production Supabase endpoint
  await test('Local browser client (localhost / 127.0.0.1) rejects production Supabase ref', () => {
    (global as any).window = {
      location: { hostname: 'localhost' },
    };
    process.env.NEXT_PUBLIC_SUPABASE_URL = PROD_URL;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'synthetic_browser_anon_key_local';

    assert.throws(
      () => {
        createClient();
      },
      (err: any) => {
        return (
          err.message.includes('[CRITICAL_ENVIRONMENT_GUARD_VIOLATION]') &&
          err.message.includes(PRODUCTION_SUPABASE_PROJECT_REF) &&
          err.message.includes('Local browser development')
        );
      }
    );
  });

  // 4. Approved production website origin works with expected production configuration
  await test('Approved production origins (docunexa.pro.et, www.docunexa.pro.et) validate correctly', () => {
    for (const host of ['docunexa.pro.et', 'www.docunexa.pro.et']) {
      (global as any).window = { location: { hostname: host } };
      const res = assertBrowserDatabaseAccessSafety(PROD_URL, 'test-prod-origin');
      assert.strictEqual(res.projectRef, PRODUCTION_SUPABASE_PROJECT_REF);
      assert.strictEqual(res.isProduction, true);
      assert.strictEqual(res.isBrowser, true);
    }
  });

  // 5. Preview and staging origins follow explicit environment rules
  await test('Preview and staging browser origins reject production ref and accept staging ref', () => {
    const previewHosts = ['staging.docunexa.pro.et', 'docunexa-git-feature.vercel.app', 'preview-branch.vercel.app'];

    for (const host of previewHosts) {
      (global as any).window = { location: { hostname: host } };

      // Must reject production ref
      assert.throws(
        () => {
          assertBrowserDatabaseAccessSafety(PROD_URL, 'test-preview');
        },
        (err: any) => {
          return (
            err.message.includes('[CRITICAL_ENVIRONMENT_GUARD_VIOLATION]') &&
            err.message.includes('Preview/staging browser environment')
          );
        }
      );

      // Must accept staging ref
      const stagingRes = assertBrowserDatabaseAccessSafety(STAGING_URL, 'test-preview');
      assert.strictEqual(stagingRes.projectRef, STAGING_SUPABASE_PROJECT_REF);
      assert.strictEqual(stagingRes.isProduction, false);
    }

    // Production domain must reject staging ref (misconfiguration safeguard)
    (global as any).window = { location: { hostname: 'docunexa.pro.et' } };
    assert.throws(
      () => {
        assertBrowserDatabaseAccessSafety(STAGING_URL, 'test-misconfig');
      },
      (err: any) => {
        return (
          err.message.includes('[CRITICAL_ENVIRONMENT_GUARD_VIOLATION]') &&
          err.message.includes('misconfigured with STAGING Supabase ref')
        );
      }
    );
  });

  // 6. Test runner cannot read real local environment secrets
  await test('Test runner buildSanitizedTestEnv isolates environment from live secrets', async () => {
    const { buildSanitizedTestEnv } = await import('../scripts/run-tests.mjs');
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'REAL_SERVICE_KEY_DO_NOT_EXPOSE';
    process.env.BYBIT_API_KEY = 'REAL_BYBIT_KEY_DO_NOT_EXPOSE';
    process.env.VERCEL = '1';

    const sanitized = buildSanitizedTestEnv();
    assert.strictEqual(sanitized.DOCUNEXA_TEST_ENV, 'true');
    assert.strictEqual(sanitized.VERCEL, undefined, 'VERCEL flag must be purged from test env');
    assert.strictEqual(sanitized.SUPABASE_SERVICE_ROLE_KEY, 'synthetic-offline-test-service-key');
    assert.strictEqual(sanitized.BYBIT_API_KEY, 'synthetic-offline-bybit-key');
  });

  // 7. Staging project accepted in authorized local staging mode
  await test('Staging project accepted in local development mode', () => {
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    delete process.env.NEXT_PUBLIC_VERCEL_ENV;
    (process.env as any).NODE_ENV = 'development';
    process.env.NEXT_PUBLIC_SUPABASE_URL = STAGING_URL;

    const result = assertDatabaseAccessSafety(STAGING_URL);
    assert.strictEqual(result.projectRef, STAGING_SUPABASE_PROJECT_REF);
    assert.strictEqual(result.isProduction, false);
  });

  // 8. Unknown project reference rejected fail-closed
  await test('Unknown project reference rejected fail-closed', () => {
    assert.throws(
      () => {
        assertDatabaseAccessSafety(UNKNOWN_URL);
      },
      (err: any) => {
        return (
          err.message.includes('[CRITICAL_ENVIRONMENT_GUARD_VIOLATION]') &&
          err.message.includes('Unrecognized Supabase project ref (unknownref998877)')
        );
      }
    );
  });

  // 9. Missing or empty Supabase URL rejected fail-closed
  await test('Missing or empty Supabase URL rejected fail-closed', () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;

    assert.throws(
      () => {
        assertDatabaseAccessSafety('');
      },
      (err: any) => {
        return (
          err.message.includes('[CRITICAL_ENVIRONMENT_GUARD_VIOLATION]') &&
          err.message.includes('Missing Supabase URL')
        );
      }
    );

    assert.throws(
      () => {
        assertDatabaseAccessSafety(undefined);
      },
      (err: any) => {
        return (
          err.message.includes('[CRITICAL_ENVIRONMENT_GUARD_VIOLATION]') &&
          err.message.includes('Missing Supabase URL')
        );
      }
    );
  });

  // 10. Inconsistent Supabase URL values rejected fail-closed
  await test('Inconsistent Supabase URL values rejected fail-closed', () => {
    process.env.NEXT_PUBLIC_SUPABASE_URL = STAGING_URL;
    process.env.SUPABASE_URL = 'https://otherproject123.supabase.co';

    assert.throws(
      () => {
        assertDatabaseAccessSafety();
      },
      (err: any) => {
        return (
          err.message.includes('[CRITICAL_ENVIRONMENT_GUARD_VIOLATION]') &&
          err.message.includes('Inconsistent Supabase URL configuration')
        );
      }
    );
  });

  // 11. Direct server client construction rejects production URL in local environment
  await test('Direct createAdminSupabaseClient() rejects production URL in local environment', () => {
    delete process.env.VERCEL;
    delete process.env.DOCUNEXA_TEST_ENV;
    (process.env as any).NODE_ENV = 'development';
    process.env.NEXT_PUBLIC_SUPABASE_URL = PROD_URL;
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'header.' + Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url') + '.signature;

    assert.throws(
      () => {
        createAdminSupabaseClient();
      },
      (err: any) => {
        return (
          err.message.includes('[CRITICAL_ENVIRONMENT_GUARD_VIOLATION]') &&
          err.message.includes(PRODUCTION_SUPABASE_PROJECT_REF)
        );
      }
    );
  });

  // 12. Test execution enforces mock invariant when DOCUNEXA_TEST_ENV=true
  await test('createAdminSupabaseClient() enforces test mock invariant when DOCUNEXA_TEST_ENV=true', () => {
    process.env.DOCUNEXA_TEST_ENV = 'true';
    process.env.NEXT_PUBLIC_SUPABASE_URL = STAGING_URL;
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'header.' + Buffer.from(JSON.stringify({ role: 'service_role' })).toString('base64url') + '.signature;

    assert.throws(
      () => {
        createAdminSupabaseClient();
      },
      (err: any) => {
        return err.message.includes('[CRITICAL SECURITY INVARIANT VIOLATION]');
      }
    );
  });

  // 13. Secret values never appear in error messages or logs
  await test('Secret values never appear in error messages or logs', () => {
    const SECRET_TOKEN = 'SUPER_SECRET_TOKEN_DO_NOT_LEAK_999999';
    process.env.NEXT_PUBLIC_SUPABASE_URL = `https://unauthorized_user:${SECRET_TOKEN}@${PROD_URL.replace('https://', '')}`;
    process.env.SUPABASE_SERVICE_ROLE_KEY = SECRET_TOKEN;

    let caughtMessage = '';
    try {
      assertDatabaseAccessSafety(process.env.NEXT_PUBLIC_SUPABASE_URL);
    } catch (err: any) {
      caughtMessage = err.message;
    }

    assert.ok(caughtMessage.length > 0, 'Must have thrown an error');
    assert.strictEqual(
      caughtMessage.includes(SECRET_TOKEN),
      false,
      'Error message must NOT contain the secret token'
    );
    assert.strictEqual(
      caughtMessage.includes('unauthorized_user'),
      false,
      'Error message must NOT contain userinfo'
    );
  });

  // 14. Genuine deployed Vercel production allowed ONLY when platform infrastructure markers match
  await test('Genuine deployed Vercel production allowed when deployment ID and region match', () => {
    delete process.env.DOCUNEXA_TEST_ENV;
    delete process.env.USERPROFILE;
    delete process.env.WINDIR;
    delete process.env.LOCALAPPDATA;
    delete process.env.APPDATA;

    process.env.VERCEL = '1';
    (process.env as any).NODE_ENV = 'production';
    process.env.VERCEL_ENV = 'production';
    process.env.VERCEL_DEPLOYMENT_ID = 'dpl_7kX9aBcDeFgHiJkLmNoPqRsTuVwX';
    process.env.VERCEL_REGION = 'iad1';
    process.env.NEXT_PUBLIC_SUPABASE_URL = PROD_URL;

    assert.strictEqual(isGenuineProductionServerDeployment(), true);

    const result = assertServerDatabaseAccessSafety(PROD_URL);
    assert.strictEqual(result.projectRef, PRODUCTION_SUPABASE_PROJECT_REF);
    assert.strictEqual(result.isProduction, true);
    assert.strictEqual(result.isBrowser, false);
  });

  // 15. Admin bootstrap CLI defaults to staging and rejects production locally
  await test('Admin bootstrap CLI rejects production URL and defaults to staging', () => {
    assert.throws(
      () => {
        assertServerDatabaseAccessSafety(PROD_URL, 'bootstrap-admin');
      },
      (err: any) => {
        return err.message.includes('[CRITICAL_ENVIRONMENT_GUARD_VIOLATION]');
      }
    );

    const bootstrapScriptPath = path.resolve(process.cwd(), 'scripts', 'bootstrap-admin.ts');
    const content = fs.readFileSync(bootstrapScriptPath, 'utf8');
    assert.ok(content.includes("'.env.staging.local'"), 'Must default to .env.staging.local');
    assert.strictEqual(content.includes("'.env.local'"), false, 'Must not reference .env.local');
  });

  console.log(`\n========================================`);
  console.log(`ALL ${passed}/${total} ENVIRONMENT ISOLATION TESTS PASSED!`);
  console.log(`========================================\n`);
}

runTests().catch((err) => {
  console.error('Fatal error during test run:', err);
  process.exit(1);
});
