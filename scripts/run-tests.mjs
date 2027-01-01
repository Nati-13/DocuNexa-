/**
 * DocuNexa — Dedicated Offline Test Runner
 *
 * Guarantees strict environment isolation for the entire test harness:
 * 1. Sets DOCUNEXA_TEST_ENV='true' fail-closed before any test executes.
 * 2. Sanitizes environment: removes real secrets, connection strings, and production markers.
 * 3. Prevents loading of .env.local, .env.staging.local, and .env.production.
 * 4. Injects synthetic offline test credentials only.
 * 5. Runs all unit and regression test suites sequentially and reports status.
 *
 * Usage:
 *   node scripts/run-tests.mjs [filter]
 */

import { spawnSync } from 'child_process';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

// Regression and unit test suites in the standard offline harness
export const TEST_SUITES = [
  'test/build-validation-config.test.ts',
  'test/public-beta-preview-notice.test.ts',
  'test/netlify-release-prebuild.test.ts',
  'test/public-beta-indexing.test.ts',
  'test/public-beta-deployment-context.test.ts',
  'test/payment-provider-observability.test.ts',
  'test/payment-preview-checkout-safety.test.ts',
  'test/subscription-fulfillment-persistence.test.ts',
  'test/receipt-persistence-failure.test.ts',
  'test/payment-observation-integrity.test.ts',
  'test/admin-payment-review-observability.test.ts',
  'test/payment-state-persistence.test.ts',
  'test/payment-cron-observability.test.ts',
  'test/admin-observability-failure.test.ts',
  'test/admin-support-list-integrity.test.ts',
  'test/admin-user-status-integrity.test.ts',
  'test/admin-user-data-integrity.test.ts',
  'test/admin-overview-integrity.test.ts',
  'test/admin-tool-access-settings-integrity.test.ts',
  'test/admin-directory-read-integrity.test.ts',
  'test/admin-coupon-crud-integrity.test.ts',
  'test/admin-payment-read-integrity.test.ts',
  'test/admin-ui-read-errors.test.ts',
  'test/admin-audit-and-environment-ui.test.ts',
  'test/admin-security-status-truthfulness.test.ts',
  'test/admin-ip-access-integrity.test.ts',
  'test/admin-monitoring-and-lockout-ui-integrity.test.ts',
  'test/support-ticket-owner-read-integrity.test.ts',
  'test/admin-support-reply-integrity.test.ts',
  'test/admin-access-check-integrity.test.ts',
  'test/admin-sub-admin-permissions.test.ts',
  'test/admin-membership-outage-integrity.test.ts',
  'test/admin-guard-session-integrity.test.ts',
  'test/supabase-public-private-key-boundary.test.ts',
  'test/server-only-test-loader.test.ts',
  'test/email-verification-integrity.test.ts',
  'test/signup-profile-initialization-integrity.test.ts',
  'test/admin-analytics-read-integrity.test.ts',
  'test/analytics-visitor-ip-integrity.test.ts',
  'test/analytics-country-names.test.ts',
  'test/support-ticket-list-failure.test.ts',
  'test/server-error-instrumentation.test.ts',
  'test/current-profile-auth-failure.test.ts',
  'test/brand-palette.test.ts',
  'test/brand-atmosphere.test.ts',
  'test/coming-soon-tools.test.ts',
  'test/tool-daily-usage-quota.test.ts',
  'test/tool-access-policy.test.ts',
  'test/tool-versioning.test.ts',
  'test/pdf-unit-cutter-accuracy.test.ts',
  'test/pdf-unit-cutter-scanned-ocr.test.ts',
  'test/excel-to-pdf-progress-cancel.test.ts',
  'test/rate-limit-migration-security.test.ts',
  'test/ai-request-entitlements.test.ts',
  'test/batch-pdf-processing.test.ts',
  'test/repair-pdf-verification.test.ts',
  'test/beta-tool-integrity.test.ts',
  'test/true-pdf-redaction.test.ts',
  'test/seo-inventory.test.ts',
  'test/seo-brand-discovery.test.ts',
  'test/manual-integrity.test.ts',
  'test/ai-search-crawler-policy.test.ts',
  'test/favicon-brand-identity.test.ts',
  'test/llms-full-index.test.ts',
  'test/unlock-pdf-search-accuracy.test.ts',
  'test/tool-howto-schema.test.ts',
  'test/page-canonical-coverage.test.ts',
  'test/weak-tools-remediation.test.ts',
  'test/all-34-tools-execution-access.test.ts',
  'test/admin-analytics-globe.test.ts',
  'test/download-switch-integration.test.ts',
  'test/document-processing-motion.test.ts',
  'test/environment-isolation.test.ts',
  'test/test-encrypt-decrypt.ts',
  'test/unit-detector.test.ts',
  'test/full-tool-audit.test.ts',
  'test/test-conversions.test.ts',
  'test/test-runtime-fixes.test.ts',
  'test/test-browser-handoff.test.ts',
  'test/test-download-contract.test.ts',
  'test/test-visual-workspace.test.ts',
  'test/test-unit-cutter-2.test.ts',
  'test/textbook-detection-regression.test.ts',
  'test/verify-step4-report.ts',
  'test/trust-legal-audit.test.ts',
  'test/account-monetization.test.ts',
  'test/security-layers.test.ts',
  'test/security-input-isolation.test.ts',
  'test/redirect-safety.test.ts',
  'test/house-ads.test.ts',
  'test/unit-cutter-workflow.test.ts',
  'test/aptos-payments.test.ts',
  'test/crypto-all-methods.test.ts',
  'test/crypto-four-decimal-amounts.test.ts',
  'test/auth-admin-reset.test.ts',
  'test/auth-lockout-recovery.test.ts',
  'test/login-route-security.test.ts',
  'test/ethiopic-pdf-cutter.test.ts',
  'test/pdf-unit-cutter-large.test.ts',
  'test/multilingual-pdf-cutter.test.ts',
  'test/admin-coupon-deletion.test.ts',
  'test/telegram-outbox-maintenance.test.ts',
  'test/telegram-admin-enrollment.test.ts',
  'test/post-recovery-security-hardening.test.ts',
  'test/phase1-security-foundation.test.ts',
  'test/unit-cutter-instruction-parser.test.ts',
  'test/ai-benchmark-validator.test.ts',
  'test/unit-cutter-confidence-and-hierarchy.test.ts',
  'test/unit-cutter-hardening.test.ts',
  'test/large-pdf-analysis.test.ts',
  'test/grade10-hierarchy-correction.test.ts',
  'test/grade11-reference-corpus.test.ts',
  'test/grade12-agriculture-reference-corpus.test.ts',
  'test/grade10-information-acceptance.test.ts',
  'test/ai-model-routing.test.ts',
  'test/nvidia-synthetic-evaluation.test.ts',
  'test/ai-gateway.test.ts',
  'test/website-support-chat-api.test.ts',
  'test/support-offline-guide.test.ts',
  'test/local-support-csp.test.ts',
  'test/unit-cutter-ai-pilot.test.ts',
  'test/telegram-webhook-hardening.test.ts',
  'test/tool-ai-planner.test.ts',
  'test/merge-organize-ai-planner.test.ts',
  'test/remove-rotate-ai-planner.test.ts',
  'test/page-numbers-watermark-ai-planner.test.ts',
  'test/crop-compress-ai-planner.test.ts',
  'test/jpg-pdf-converter-ai-planner.test.ts',
  'test/office-converter-ai-planner.test.ts',
  'test/powerpoint-scan-ai-planner.test.ts',
  // Phase 8 local/offline suites. The staging-database and browser-acceptance
  // scripts remain separate because they require explicit staging credentials
  // or a running browser target; they must not run inside this sanitized harness.
  'test/phase8-group1-legal-canonical-harmony.test.ts',
  'test/phase8-group2-cookie-consent.test.ts',
  'test/phase8-group3-account-deletion.test.ts',
  'test/phase8-group4-accessibility.test.ts',
  'test/phase8-group5-sdk-licensing.test.ts',
  'test/phase8-group6-atomic-recovery-and-cron.test.ts',
  'test/phase8-group6-payment-receipts.test.ts',
  'test/receipt-storage-read-error-integrity.test.ts',
  'test/integration-repairs-regression.test.ts',
  'test/owner-operations-manual.test.ts',
];

// OS passthrough variables needed for Node.js and tsx to run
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

export function buildSanitizedTestEnv() {
  const sanitized = Object.create(null);

  // Preserve OS essential runtime variables
  for (const key of Object.keys(process.env)) {
    if (OS_PASSTHROUGH_KEYS.has(key)) {
      sanitized[key] = process.env[key];
    }
  }

  // Strictly enforce offline test flags
  sanitized.NODE_ENV = 'test';
  sanitized.DOCUNEXA_TEST_ENV = 'true';

  // Synthetic dummy credentials only (never real secrets)
  sanitized.NEXT_PUBLIC_SUPABASE_URL = 'https://geohojaknkovgecxgroa.supabase.co';
  sanitized.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'synthetic-offline-test-anon-key';
  sanitized.SUPABASE_SERVICE_ROLE_KEY = 'synthetic-offline-test-service-key';
  sanitized.BYBIT_API_KEY = 'synthetic-offline-bybit-key';
  sanitized.BYBIT_API_SECRET = 'synthetic-offline-bybit-secret';
  sanitized.TELEGRAM_BOT_TOKEN = '123456789:synthetic-offline-telegram-token';
  sanitized.TELEGRAM_BOT_USERNAME = 'DocuNexa_Staging_Support_bot';
  sanitized.APTOS_NODE_URL = 'http://127.0.0.1:8080/mock-aptos';
  sanitized.TRON_NODE_URL = 'http://127.0.0.1:8080/mock-tron';

  return sanitized;
}

function runTests() {
  const filter = process.argv[2]?.trim().toLowerCase();
  const suitesToRun = filter
    ? TEST_SUITES.filter((s) => s.toLowerCase().includes(filter))
    : TEST_SUITES;

  if (suitesToRun.length === 0) {
    console.error(`No test suite matched filter: "${filter}"`);
    process.exitCode = 1;
    return;
  }

  console.log('======================================================');
  console.log('   DOCUNEXA 2.0 — DEDICATED OFFLINE TEST HARNESS     ');
  console.log('   Strict Isolation: DOCUNEXA_TEST_ENV=true          ');
  console.log('   Zero Real DB/API Calls. Synthetic Credentials.    ');
  console.log('======================================================\n');

  const testEnv = buildSanitizedTestEnv();
  // Use cwd-relative module specifiers. Absolute Windows drive paths passed
  // to Node's --import are parsed as URL schemes (for example, `c:`).
  const testOnlyLoader = './scripts/register-test-server-only-loader.mjs';
  const tsxRegister = 'tsx';

  let passedCount = 0;
  let failedCount = 0;
  const failedSuites = [];

  for (let i = 0; i < suitesToRun.length; i++) {
    const suite = suitesToRun[i];
    const suiteName = path.basename(suite);
    const progress = `[${i + 1}/${suitesToRun.length}]`;

    process.stdout.write(`⏳ ${progress} Running ${suiteName}... `);

    const result = spawnSync(process.execPath, [
      '--import',
      tsxRegister,
      '--require',
      './scripts/server-only-empty-loader.cjs',
      '--import',
      testOnlyLoader,
      suite,
    ], {
      cwd: projectRoot,
      env: testEnv,
      stdio: 'pipe',
      encoding: 'utf8',
    });

    if (result.status === 0) {
      process.stdout.write('✅ PASS\n');
      passedCount++;
    } else {
      process.stdout.write('❌ FAIL\n');
      failedCount++;
      failedSuites.push({
        suite,
        stdout: result.stdout,
        stderr: result.stderr,
        exitCode: result.status,
        signal: result.signal,
        spawnError: result.error?.message || null,
      });
    }
  }

  console.log('\n======================================================');
  console.log(`TEST SUMMARY: ${passedCount} PASSED, ${failedCount} FAILED (${suitesToRun.length} Total)`);
  console.log('======================================================\n');

  if (failedCount > 0) {
    const failureReport = failedSuites.map((fail) => {
      const combined = [fail.stdout, fail.stderr].filter(Boolean).join('\n').trim();
      const lines = combined.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      const stackFrames = lines.filter((line) => /^at\s/.test(line)).slice(0, 4);
      const errorLines = lines.filter((line) =>
        line.includes('✗ [FAIL]') ||
        /AssertionError|Error:|TypeError:|ReferenceError:|actual:|expected:|operator:/i.test(line)
      ).slice(0, 12);
      return {
        suite: fail.suite,
        exitCode: fail.exitCode,
        signal: fail.signal,
        spawnError: fail.spawnError,
        traceLines: [...stackFrames, ...errorLines, ...lines.slice(-24)].slice(0, 32),
      };
    });

    console.error('FAILED_TEST_SUMMARY ' + passedCount + '/' + suitesToRun.length + ' passed; ' + failedCount + ' failed');
    for (const failure of failureReport) {
      console.error('FAILED_TEST_SUITE ' + failure.suite + ' exit=' + failure.exitCode + ' signal=' + (failure.signal || 'none') + ' spawn=' + (failure.spawnError || 'none'));
      for (const line of failure.traceLines) {
        console.error('FAILED_TEST_TRACE ' + failure.suite + ' :: ' + line.slice(0, 1500));
      }
    }
    process.exitCode = 1;
    return;
  } else {
    console.log('🎉 ALL TEST SUITES PASSED STRICTLY OFFLINE WITH ZERO ERRORS!\n');
    process.exitCode = 0;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  runTests();
}
