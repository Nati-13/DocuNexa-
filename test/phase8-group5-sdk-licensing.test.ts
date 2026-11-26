import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildContentSecurityPolicy } from '../src/lib/security/csp';

const ROOT = path.resolve(__dirname, '..');

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(ROOT, relPath), 'utf8');
}

console.log('--- RUNNING PHASE 8 GROUP 5: THIRD-PARTY SDK, PRIVACY & ASSET LICENSING TESTS ---');

// Test 1: docs/THIRD_PARTY_NOTICES.md exists and covers all package.json dependencies + crypto assets
const notices = readRepoFile('docs/THIRD_PARTY_NOTICES.md');
const pkg = JSON.parse(readRepoFile('package.json')) as {
  dependencies: Record<string, string>;
};

for (const dep of Object.keys(pkg.dependencies)) {
  assert.ok(
    notices.includes(`\`${dep}\``),
    `THIRD_PARTY_NOTICES.md must document runtime dependency ${dep}`
  );
}

// Dual-license election for jszip must be documented
assert.ok(
  notices.includes('MIT') && notices.includes('GPL-3.0-or-later'),
  'THIRD_PARTY_NOTICES.md must document jszip dual license and MIT election'
);

// Unverified crypto brand logos & first-party assets must be marked PENDING OWNER VERIFICATION
for (const asset of ['aptos', 'bybit', 'polygon', 'tron', 'usdc', 'usdt']) {
  assert.ok(
    notices.includes(`public/images/crypto/${asset}.png`),
    `THIRD_PARTY_NOTICES.md must list crypto asset ${asset}.png`
  );
}
assert.ok(
  notices.includes('PENDING OWNER VERIFICATION'),
  'THIRD_PARTY_NOTICES.md must mark unverified brand/trademark assets as PENDING OWNER VERIFICATION'
);
assert.ok(
  notices.includes('LICENSE_FOXIT') && notices.includes('LICENSE_LIBERATION'),
  'THIRD_PARTY_NOTICES.md must document bundled standard fonts licenses'
);
console.log('✓ Test 1 Passed: THIRD_PARTY_NOTICES.md covers all dependencies, fonts, and crypto asset statuses.');

// Test 2: Subprocessors page accurately reflects active providers and fonts (no Resend, no Inter/JetBrains Mono)
const subprocessors = readRepoFile('src/app/subprocessors/page.tsx');
assert.ok(
  !subprocessors.includes('Inter / JetBrains Mono'),
  'subprocessors/page.tsx must not falsely claim Inter / JetBrains Mono'
);
assert.ok(
  subprocessors.includes('Fraunces') && subprocessors.includes('Public Sans'),
  'subprocessors/page.tsx must accurately list Fraunces and Public Sans'
);
assert.ok(
  subprocessors.includes('Nodemailer') && subprocessors.includes('Resend is not active'),
  'subprocessors/page.tsx must accurately document Gmail SMTP via Nodemailer and note Resend is not active'
);
assert.ok(
  subprocessors.includes('NVIDIA') &&
    subprocessors.includes('/api/ai/tool-planner') &&
    subprocessors.includes('/api/ai/instruction-parser') &&
    subprocessors.includes('Telegram'),
  'subprocessors/page.tsx must disclose NVIDIA support chat AND tool-planner/instruction-parser user instructions + Telegram integrations'
);
assert.ok(
  notices.includes('/api/ai/tool-planner') &&
    notices.includes('/api/ai/instruction-parser') &&
    notices.includes('commercial agreement'),
  'THIRD_PARTY_NOTICES.md must disclose tool-planner/instruction-parser user instructions and commercial agreement requirement'
);
assert.ok(
  subprocessors.includes('al5sm.com') && subprocessors.includes('quge5.com'),
  'subprocessors/page.tsx must document Monetag script domains'
);
console.log('✓ Test 2 Passed: src/app/subprocessors/page.tsx accurately reflects active subprocessors and fonts.');

// Test 3: about/page.tsx font notice matches layout.tsx
const aboutPage = readRepoFile('src/app/about/page.tsx');
assert.ok(
  !aboutPage.includes('Inter and JetBrains Mono'),
  'about/page.tsx must not falsely claim Inter and JetBrains Mono'
);
assert.ok(
  aboutPage.includes('Fraunces and Public Sans'),
  'about/page.tsx must accurately reference Fraunces and Public Sans'
);
console.log('✓ Test 3 Passed: src/app/about/page.tsx font notice matches layout.tsx.');

// Test 4: CSP configuration includes explicit third-party origins without unrestricted wildcards
const csp = buildContentSecurityPolicy('https://geohojaknkovgecxgroa.supabase.co');
assert.ok(csp.includes('https://telegram.org'), 'CSP script-src must allow https://telegram.org for /telegram-app');
assert.ok(csp.includes('https://al5sm.com'), 'CSP must allow https://al5sm.com');
assert.ok(csp.includes('https://quge5.com'), 'CSP must allow https://quge5.com');
assert.ok(csp.includes('https://cdn.jsdelivr.net'), 'CSP connect-src must allow https://cdn.jsdelivr.net for OCR');
assert.ok(csp.includes('https://geohojaknkovgecxgroa.supabase.co'), 'CSP connect-src must include validated Supabase origin');
assert.ok(!csp.includes('script-src *'), 'CSP must not use unrestricted wildcard in script-src');

const cspInvalidSupabase = buildContentSecurityPolicy('http://evil.example.com');
assert.ok(!cspInvalidSupabase.includes('evil.example.com'), 'CSP must reject insecure non-local HTTP Supabase origins');
console.log('✓ Test 4 Passed: CSP configuration allows required explicit origins without wildcards.');

console.log('--- ALL PHASE 8 GROUP 5 TESTS PASSED ---');
