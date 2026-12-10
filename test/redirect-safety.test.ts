/**
 * DocuNexa — ReturnTo Redirect Safety Test Suite
 *
 * Validates CWE-601 Open Redirect protections in sanitizeReturnTo:
 *  - External URLs rejected
 *  - Protocol-relative URLs rejected
 *  - Backslashes and encoded backslashes rejected
 *  - Pseudo-protocols (javascript:, data:) rejected
 *  - Control characters and HTTP response splitting rejected
 *  - Unsafe internal destinations (auth loops, raw APIs) rejected
 *  - Valid internal tool paths, query parameters, and hashes strictly preserved
 *  - Safe fallback (/account) consistently applied
 */

import assert from 'assert';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sanitizeReturnTo, SAFE_REDIRECT_FALLBACK } from '../src/lib/security/redirect';

console.log('================================================================');
console.log('       DOCUNEXA — RETURNTRO REDIRECT SAFETY TEST SUITE          ');
console.log('================================================================\n');

interface TestResult {
  id: number;
  description: string;
  passed: boolean;
  notes: string;
}

const results: TestResult[] = [];

function record(id: number, description: string, passed: boolean, notes: string) {
  results.push({ id, description, passed, notes });
  const mark = passed ? '✓ [PASS]' : '✗ [FAIL]';
  console.log(`${mark} Test ${id}: ${description}`);
  console.log(`   Details: ${notes}\n`);
}

async function runTests() {
  // ---------------------------------------------------------------------------
  // Test 1: Fallback on missing or invalid types
  // ---------------------------------------------------------------------------
  try {
    assert.strictEqual(sanitizeReturnTo(null), '/account');
    assert.strictEqual(sanitizeReturnTo(undefined), '/account');
    assert.strictEqual(sanitizeReturnTo(''), '/account');
    assert.strictEqual(sanitizeReturnTo('   '), '/account');
    assert.strictEqual(sanitizeReturnTo(null, '/choose-plan'), '/choose-plan');
    record(1, 'Fallback on empty, null, or whitespace inputs', true,
      'Returns safe fallback /account for all empty/null inputs');
  } catch (err: any) {
    record(1, 'Fallback on empty, null, or whitespace inputs', false, err.message);
  }

  // ---------------------------------------------------------------------------
  // Test 2: Absolute external URLs rejected
  // ---------------------------------------------------------------------------
  try {
    const malicious = [
      'https://malicious-phishing.com',
      'http://attacker.com/steal-creds',
      'https://attacker.com/login?returnTo=/account',
      'ftp://fileserver.attacker.com',
      'HTTP://EVIL.COM',
    ];
    for (const url of malicious) {
      const sanitized = sanitizeReturnTo(url);
      assert.strictEqual(sanitized, '/account', `Failed to reject: ${url}`);
    }
    record(2, 'Absolute external URLs strictly rejected', true,
      'Replaced all absolute external URLs with /account');
  } catch (err: any) {
    record(2, 'Absolute external URLs strictly rejected', false, err.message);
  }

  // ---------------------------------------------------------------------------
  // Test 3: Protocol-relative URLs rejected
  // ---------------------------------------------------------------------------
  try {
    const protoRelative = [
      '//attacker.com',
      '//attacker.com/tools/pdf-unit-cutter',
      '///attacker.com',
      '//127.0.0.1',
      '//localhost',
    ];
    for (const url of protoRelative) {
      const sanitized = sanitizeReturnTo(url);
      assert.strictEqual(sanitized, '/account', `Failed to reject: ${url}`);
    }
    record(3, 'Protocol-relative URLs strictly rejected', true,
      'Replaced all // leading protocol-relative URLs with /account');
  } catch (err: any) {
    record(3, 'Protocol-relative URLs strictly rejected', false, err.message);
  }

  // ---------------------------------------------------------------------------
  // Test 4: Backslash and encoded backslash normalization attacks rejected
  // ---------------------------------------------------------------------------
  try {
    const backslashAttacks = [
      '/\\attacker.com',
      '\\attacker.com',
      '\\\\attacker.com',
      '/tools\\evil',
      '/tools/%5cevil',
      '/%5c%5cattacker.com',
      '/%5c/attacker.com',
      '/account\\#billing',
    ];
    for (const url of backslashAttacks) {
      const sanitized = sanitizeReturnTo(url);
      assert.strictEqual(sanitized, '/account', `Failed to reject backslash attack: ${url}`);
    }
    record(4, 'Backslash and %5c evasion attacks strictly rejected', true,
      'Replaced all backslash variants with /account');
  } catch (err: any) {
    record(4, 'Backslash and %5c evasion attacks strictly rejected', false, err.message);
  }

  // ---------------------------------------------------------------------------
  // Test 5: Pseudo-protocols and XSS vectors rejected
  // ---------------------------------------------------------------------------
  try {
    const pseudoProtocols = [
      'javascript:alert(document.cookie)',
      'javascript:/*--></title></style>alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox(1)',
      '/javascript:alert(1)',
    ];
    for (const url of pseudoProtocols) {
      const sanitized = sanitizeReturnTo(url);
      assert.strictEqual(sanitized, '/account', `Failed to reject pseudo-protocol: ${url}`);
    }
    record(5, 'Pseudo-protocols (javascript:, data:) strictly rejected', true,
      'Replaced all script/data URI schemes with /account');
  } catch (err: any) {
    record(5, 'Pseudo-protocols (javascript:, data:) strictly rejected', false, err.message);
  }

  // ---------------------------------------------------------------------------
  // Test 6: Control characters and CRLF injection rejected
  // ---------------------------------------------------------------------------
  try {
    const crlfAttacks = [
      '/account\r\nSet-Cookie: sessionId=malicious',
      '/tools/pdf-unit-cutter\nLocation: https://evil.com',
      '/tools\x00/hidden',
      '/account\x1f/test',
    ];
    for (const url of crlfAttacks) {
      const sanitized = sanitizeReturnTo(url);
      assert.strictEqual(sanitized, '/account', `Failed to reject CRLF attack: ${JSON.stringify(url)}`);
    }
    record(6, 'Control characters and CRLF header injection rejected', true,
      'Replaced all paths with CRLF / control bytes with /account');
  } catch (err: any) {
    record(6, 'Control characters and CRLF header injection rejected', false, err.message);
  }

  // ---------------------------------------------------------------------------
  // Test 7: Unsafe internal destinations (auth loops & raw APIs) rejected
  // ---------------------------------------------------------------------------
  try {
    const unsafeInternal = [
      '/login',
      '/login?returnTo=/account',
      '/signup',
      '/signup?ref=promo',
      '/logout',
      '/api/admin/users',
      '/api/tools/merge-pdf/access',
      '/api/auth/me',
      '/api',
    ];
    for (const url of unsafeInternal) {
      const sanitized = sanitizeReturnTo(url);
      assert.strictEqual(sanitized, '/account', `Failed to redirect unsafe internal route: ${url}`);
    }
    record(7, 'Unsafe internal destinations (auth loops and raw APIs) safely guarded', true,
      'Redirected auth loops (/login, /signup, /logout) and raw API routes to safe fallback /account');
  } catch (err: any) {
    record(7, 'Unsafe internal destinations (auth loops and raw APIs) safely guarded', false, err.message);
  }

  // ---------------------------------------------------------------------------
  // Test 8: Legitimate internal tool paths strictly preserved
  // ---------------------------------------------------------------------------
  try {
    const validPaths = [
      '/tools/pdf-unit-cutter',
      '/tools/merge-pdf',
      '/tools/split-pdf',
      '/tools/compress-pdf',
      '/tools/protect-pdf',
      '/tools/ocr-pdf',
      '/tools/sign-pdf',
      '/choose-plan',
      '/account',
      '/about',
      '/contact',
    ];
    for (const url of validPaths) {
      const sanitized = sanitizeReturnTo(url);
      assert.strictEqual(sanitized, url, `Expected unchanged: ${url}`);
    }
    record(8, 'Legitimate internal tool and navigation paths strictly preserved', true,
      'All 11 valid internal routes returned exact matching paths');
  } catch (err: any) {
    record(8, 'Legitimate internal tool and navigation paths strictly preserved', false, err.message);
  }

  // ---------------------------------------------------------------------------
  // Test 9: Query parameters and fragments preserved
  // ---------------------------------------------------------------------------
  try {
    const pathsWithParams = [
      {
        input: '/tools/pdf-unit-cutter?range=1-5&mode=split',
        expected: '/tools/pdf-unit-cutter?range=1-5&mode=split',
      },
      {
        input: '/choose-plan?checkout=yearly_pro&coupon=DISCOUNT50',
        expected: '/choose-plan?checkout=yearly_pro&coupon=DISCOUNT50',
      },
      {
        input: '/account#subscription',
        expected: '/account#subscription',
      },
      {
        input: '/tools/merge-pdf?sortBy=name&order=asc#file-list',
        expected: '/tools/merge-pdf?sortBy=name&order=asc#file-list',
      },
    ];
    for (const item of pathsWithParams) {
      const sanitized = sanitizeReturnTo(item.input);
      assert.strictEqual(sanitized, item.expected, `Mismatch on params: ${item.input}`);
    }
    record(9, 'Query parameters, filters, and URL fragments preserved', true,
      'Successfully preserved checkout plans, coupons, tool settings, and URL hashes');
  } catch (err: any) {
    record(9, 'Query parameters, filters, and URL fragments preserved', false, err.message);
  }

  // ---------------------------------------------------------------------------
  // Test 10: Authentication callback must sanitize untrusted return targets
  // ---------------------------------------------------------------------------
  try {
    const callbackSource = readFileSync(
      resolve(process.cwd(), 'src/app/auth/callback/route.ts'),
      'utf8',
    );

    assert.strictEqual(sanitizeReturnTo('@attacker.example', '/choose-plan'), '/choose-plan');
    assert.match(callbackSource, /sanitizeReturnTo\(searchParams\.get\('next'\), '\/choose-plan'\)/);
    assert.match(callbackSource, /NextResponse\.redirect\(new URL\(next, origin\)\)/);
    assert.doesNotMatch(callbackSource, /NextResponse\.redirect\(\x60\$\{origin\}\$\{next\}\x60\)/);

    record(
      10,
      'Authentication callback rejects untrusted return targets',
      true,
      'Callback uses the shared redirect sanitizer and resolves only a sanitized internal URL',
    );
  } catch (err: any) {
    record(10, 'Authentication callback rejects untrusted return targets', false, err.message);
  }

  // ---------------------------------------------------------------------------
  // Test 11: Updated-terms redirects are sanitized at every boundary
  // ---------------------------------------------------------------------------
  try {
    const acceptTermsPage = readFileSync(
      resolve(process.cwd(), 'src/app/accept-terms/page.tsx'),
      'utf8',
    );
    const acceptTermsForm = readFileSync(
      resolve(process.cwd(), 'src/app/accept-terms/AcceptTermsForm.tsx'),
      'utf8',
    );
    const acceptTermsApi = readFileSync(
      resolve(process.cwd(), 'src/app/api/auth/accept-terms/route.ts'),
      'utf8',
    );

    assert.match(acceptTermsPage, /sanitizeReturnTo\(redirectUrl, '\/account'\)/);
    assert.match(acceptTermsForm, /sanitizeReturnTo\(searchParams\.get\('redirect'\), '\/account'\)/);
    assert.match(acceptTermsApi, /sanitizeReturnTo\(/);
    assert.doesNotMatch(acceptTermsApi, /body\.redirect\.startsWith\('\/'\)/);

    record(
      11,
      'Updated-terms redirects are sanitized at each layer',
      true,
      'Server page, client form, and API all use the shared safe internal redirect sanitizer',
    );
  } catch (err: any) {
    record(11, 'Updated-terms redirects are sanitized at each layer', false, err.message);
  }

  console.log('----------------------------------------------------------------');
  console.log(`REDIRECT SAFETY TEST RESULTS: ${results.filter((r) => r.passed).length} / ${results.length} PASSED`);
  console.log('----------------------------------------------------------------\n');

  if (results.some((r) => !r.passed)) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});

