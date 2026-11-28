/**
 * DocuNexa — Admin Bootstrap CLI
 *
 * Secure server-side initialization of the first DocuNexa administrator.
 *
 * Usage:
 *   ADMIN_EMAIL="admin@example.com" ADMIN_PASSWORD="your-strong-password" npx tsx scripts/bootstrap-admin.ts
 *
 * Or interactive prompt:
 *   npx tsx scripts/bootstrap-admin.ts
 *
 * Security rules:
 * - Passwords are NEVER printed or logged.
 * - Cannot bootstrap if an admin already exists (unless --force is passed).
 * - Authenticates directly via Supabase Service Role client.
 */

import readline from 'readline';
import fs from 'fs';
import path from 'path';
import { assertDatabaseAccessSafety } from '../src/lib/supabase/envGuard';

// Helper to load active env file cleanly (defaults strictly to staging; never loads production by default)
function loadEnvForMode() {
  const isStaging = process.env.DOCUNEXA_ACTIVE_ENV === 'staging';
  if (isStaging && process.env.NEXT_PUBLIC_SUPABASE_URL) {
    assertDatabaseAccessSafety(process.env.NEXT_PUBLIC_SUPABASE_URL, 'bootstrap-admin');
    return;
  }

  // Safety rule: Admin bootstrap CLI defaults to staging (.env.staging.local) to prevent
  // accidental initialization against production from local development environments.
  const targetFile = process.env.DOCUNEXA_ENV_FILE || '.env.staging.local';
  const envPath = path.resolve(process.cwd(), targetFile);
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eqIdx = trimmed.indexOf('=');
      if (eqIdx !== -1) {
        const key = trimmed.slice(0, eqIdx).trim();
        const val = trimmed.slice(eqIdx + 1).trim().replace(/^["']|["']$/g, '');
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  }

  // Authoritative guard verification: Fail closed immediately if pointing to an unauthorized ref
  assertDatabaseAccessSafety(process.env.NEXT_PUBLIC_SUPABASE_URL, 'bootstrap-admin');
}

loadEnvForMode();

async function prompt(question: string): Promise<string> {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    rl.question(question, (ans) => {
      rl.close();
      resolve(ans.trim());
    });
  });
}

async function main() {
  console.log('\n======================================================');
  console.log('       DOCUNEXA — SECURE FIRST-ADMIN BOOTSTRAP        ');
  console.log('======================================================\n');

  const { bootstrapFirstAdmin, isBootstrapAvailable } = await import('../src/lib/admin/bootstrap');

  const isForce = process.argv.includes('--force');
  const available = await isBootstrapAvailable();

  if (!available && !isForce) {
    console.error('❌ Bootstrap Locked: An administrator account already exists in public.admin_users.');
    console.error('If you need to reconfigure the administrator, pass --force intentionally.');
    process.exit(1);
  }

  let email = process.env.ADMIN_EMAIL;
  let password = process.env.ADMIN_PASSWORD;

  if (!email) {
    email = await prompt('Enter Admin Email Address: ');
  }

  if (!password) {
    password = await prompt('Enter Admin Password (min 8 characters): ');
  }

  if (!email || !password) {
    console.error('❌ Error: Both ADMIN_EMAIL and ADMIN_PASSWORD are required.');
    process.exit(1);
  }

  console.log(`\n⏳ Bootstrapping administrator for: ${email}...`);

  const result = await bootstrapFirstAdmin({
    email,
    password,
    force: isForce,
  });

  if (!result.success) {
    console.error(`❌ Bootstrap Failed: ${result.error}`);
    process.exit(1);
  }

  const siteBase = (process.env.NEXT_PUBLIC_SITE_URL || 'https://docunexa.pro.et').replace(/\/+$/, '');
  console.log(`\n✅ ${result.message}`);
  console.log(`Sign in at: ${siteBase}/login?redirect=/admin\n`);
}

main().catch((err) => {
  console.error('❌ Fatal bootstrap error:', err.message || err);
  process.exit(1);
});
