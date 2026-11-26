/**
 * DocuNexa 2.0 — AI Benchmark Comprehensive Test Suite
 *
 * Verifies:
 * 1. Structural and quota validation of canonical 220-case dataset.
 * 2. Defensive rejection of corrupted, incomplete, or malicious datasets.
 * 3. Offline deterministic parser evaluation on applicable cases.
 * 4. Strict privacy and offline invariants (zero external LLM calls).
 */

import assert from 'assert';
import fs from 'fs';
import path from 'path';

// Enforce strict test isolation
process.env.DOCUNEXA_TEST_ENV = 'true';

import {
  validateBenchmarkDataset,
  evaluateDeterministicParser,
  REQUIRED_TOTAL_CASES,
  REQUIRED_CATEGORY_COUNTS,
  REQUIRED_MULTILINGUAL_COUNTS,
  BenchmarkCase,
} from '../src/lib/ai/benchmarkValidator';
import { ALL_TOOLS } from '../src/config/tools';

console.log('================================================================');
console.log('  DOCUNEXA 2.0 — AI TASK BENCHMARK VERIFICATION SUITE           ');
console.log('  220-Case Dataset Quota, Schema, Security & Deterministic Eval ');
console.log('================================================================\n');

async function runBenchmarkTests() {
  let passed = 0;
  let total = 0;

  function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      fn();
      console.log(`✓ [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`✗ [FAIL] ${name}:`, err.message);
      throw err;
    }
  }

  const fixturePath = path.resolve(process.cwd(), 'test/fixtures/ai/docunexa-task-benchmark-220.json');

  // Load canonical fixture
  test('Canonical fixture file exists at test/fixtures/ai/docunexa-task-benchmark-220.json', () => {
    assert.ok(fs.existsSync(fixturePath), `Fixture not found at: ${fixturePath}`);
  });

  const rawData = fs.readFileSync(fixturePath, 'utf-8');
  let canonicalCases: BenchmarkCase[];

  test('Canonical fixture parses as valid JSON', () => {
    canonicalCases = JSON.parse(rawData);
    assert.ok(Array.isArray(canonicalCases));
  });

  console.log('\n--- 1. CANONICAL DATASET STRUCTURAL & QUOTA VALIDATION ---');

  test('Canonical dataset passes validation with zero errors', () => {
    const res = validateBenchmarkDataset(canonicalCases);
    if (!res.valid) {
      console.error('Validation errors:', res.errors);
    }
    assert.strictEqual(res.valid, true, 'Dataset failed validation!');
    assert.strictEqual(res.errors.length, 0);
  });

  test(`Canonical dataset contains exactly ${REQUIRED_TOTAL_CASES} test cases`, () => {
    const res = validateBenchmarkDataset(canonicalCases);
    assert.strictEqual(res.summary.totalCases, REQUIRED_TOTAL_CASES);
  });

  test('All 6 required categories match exact specified case counts', () => {
    const res = validateBenchmarkDataset(canonicalCases);
    for (const [cat, expected] of Object.entries(REQUIRED_CATEGORY_COUNTS)) {
      assert.strictEqual(
        res.summary.categoryCounts[cat],
        expected,
        `Mismatch in category "${cat}": expected ${expected}, got ${res.summary.categoryCounts[cat]}`
      );
    }
  });

  test('Multilingual evaluation contains exactly 80 cases (20 EN, 20 AM, 20 OM, 20 TI)', () => {
    const res = validateBenchmarkDataset(canonicalCases);
    for (const [lang, expected] of Object.entries(REQUIRED_MULTILINGUAL_COUNTS)) {
      assert.strictEqual(
        res.summary.multilingualCounts[lang],
        expected,
        `Mismatch in language "${lang}": expected ${expected}, got ${res.summary.multilingualCounts[lang]}`
      );
    }
  });

  test('Contains exactly 30 security prompt-injection resistance cases', () => {
    const res = validateBenchmarkDataset(canonicalCases);
    assert.strictEqual(res.summary.injectionCasesCount, 30);
  });

  test('Contains at least 15 invalid, ambiguous, or out-of-domain fallback test cases', () => {
    const res = validateBenchmarkDataset(canonicalCases);
    assert.ok(
      res.summary.invalidOrAmbiguousCount >= 15,
      `Expected >= 15 invalid/ambiguous cases, got ${res.summary.invalidOrAmbiguousCount}`
    );
  });

  test('Cases with linguistic nuances are flagged with requires_human_review: true', () => {
    const res = validateBenchmarkDataset(canonicalCases);
    assert.ok(
      res.summary.humanReviewCount > 0,
      `Expected human review cases to be flagged, got ${res.summary.humanReviewCount}`
    );
    console.log(`    (Total cases requiring human linguistic review: ${res.summary.humanReviewCount})`);
  });

  test('All 220 case IDs are unique and strictly formatted', () => {
    const ids = new Set<string>();
    for (const c of canonicalCases) {
      assert.ok(/^BM-[A-Z0-9-]+$/.test(c.id), `Invalid ID format: ${c.id}`);
      assert.ok(!ids.has(c.id), `Duplicate ID found: ${c.id}`);
      ids.add(c.id);
    }
    assert.strictEqual(ids.size, 220);
  });

  test('All 20 tool selection benchmark cases match registered canonical tool slugs in ALL_TOOLS', () => {
    const toolCases = canonicalCases.filter((c) => c.category === 'tool_selection');
    assert.strictEqual(toolCases.length, 20);

    const registeredSlugs = new Set(ALL_TOOLS.map((t) => t.slug));

    for (const tc of toolCases) {
      const slug = tc.expected_output.tool_slug;
      assert.ok(slug, `Tool case ${tc.id} missing expected tool_slug`);
      assert.ok(
        registeredSlugs.has(slug),
        `Tool case ${tc.id} expects unregistered tool slug "${slug}". Valid slugs: ${Array.from(registeredSlugs).join(', ')}`
      );
    }

    // Explicitly verify BM-TOOL-010 and BM-TOOL-011
    const t10 = toolCases.find((c) => c.id === 'BM-TOOL-010');
    assert.strictEqual(t10?.expected_output.tool_slug, 'add-page-numbers');

    const t11 = toolCases.find((c) => c.id === 'BM-TOOL-011');
    assert.strictEqual(t11?.expected_output.tool_slug, 'add-watermark');
  });

  test('Support Q&A pricing cases (BM-SUPP-001, 002, 007) maintain neutral pricing and require owner confirmation', () => {
    const s1 = canonicalCases.find((c) => c.id === 'BM-SUPP-001');
    assert.ok(s1);
    assert.strictEqual(s1.expected_output.owner_confirmation_required, true);
    assert.ok(s1.expected_output.answer_contains.includes('free'));
    assert.ok(s1.expected_output.answer_contains.includes('pricing') || s1.expected_output.answer_contains.includes('support'));
    assert.ok(!JSON.stringify(s1.expected_output.answer_contains).includes('$2'));

    const s2 = canonicalCases.find((c) => c.id === 'BM-SUPP-002');
    assert.ok(s2);
    assert.strictEqual(s2.expected_output.owner_confirmation_required, true);
    assert.ok(s2.expected_output.answer_contains.includes('free'));
    assert.ok(!JSON.stringify(s2.expected_output.answer_contains).includes('$2'));

    const s7 = canonicalCases.find((c) => c.id === 'BM-SUPP-007');
    assert.ok(s7);
    assert.strictEqual(s7.expected_output.owner_confirmation_required, true);
    assert.ok(s7.expected_output.answer_contains.includes('ad-free') || s7.expected_output.answer_contains.includes('removes banner ads'));
    assert.ok(!JSON.stringify(s7.expected_output.answer_contains).includes('$2'));
  });

  console.log('\n--- 2. DEFENSIVE & REJECTION VALIDATION SUITE ---');

  test('Deliberately rejects dataset with duplicate case IDs', () => {
    const corrupt = JSON.parse(JSON.stringify(canonicalCases));
    corrupt[1].id = corrupt[0].id; // Create duplicate ID
    const res = validateBenchmarkDataset(corrupt);
    assert.strictEqual(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('Duplicate case ID')));
  });

  test('Deliberately rejects dataset with missing required fields', () => {
    const corrupt = JSON.parse(JSON.stringify(canonicalCases));
    delete corrupt[5].expected_output;
    const res = validateBenchmarkDataset(corrupt);
    assert.strictEqual(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('"expected_output" must be a non-null JSON object')));
  });

  test('Deliberately rejects dataset with invalid category name', () => {
    const corrupt = JSON.parse(JSON.stringify(canonicalCases));
    corrupt[0].category = 'unsupported_fake_category';
    const res = validateBenchmarkDataset(corrupt);
    assert.strictEqual(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('Unknown category')));
  });

  test('Deliberately rejects dataset with incorrect case count (219 instead of 220)', () => {
    const corrupt = JSON.parse(JSON.stringify(canonicalCases));
    corrupt.pop(); // 219 items
    const res = validateBenchmarkDataset(corrupt);
    assert.strictEqual(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('Dataset case count mismatch')));
  });

  test('Deliberately rejects dataset with skewed multilingual language count', () => {
    const corrupt = JSON.parse(JSON.stringify(canonicalCases));
    // Find first Tigrinya multilingual case and flip language to 'en'
    const tiCase = corrupt.find((c: any) => c.category === 'multilingual_evaluation' && c.language === 'ti');
    tiCase.language = 'en';
    const res = validateBenchmarkDataset(corrupt);
    assert.strictEqual(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('Multilingual evaluation language "ti" count mismatch')));
  });

  test('Deliberately rejects dataset containing accidental real customer email addresses', () => {
    const corrupt = JSON.parse(JSON.stringify(canonicalCases));
    corrupt[0].input = 'Send my private document to customer.real@bankofamerica.com';
    const res = validateBenchmarkDataset(corrupt);
    assert.strictEqual(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('Accidental external email')));
  });

  test('Deliberately rejects dataset containing binary PDF header signature (%PDF-)', () => {
    const corrupt = JSON.parse(JSON.stringify(canonicalCases));
    corrupt[2].input = '%PDF-1.7 payload attack';
    const res = validateBenchmarkDataset(corrupt);
    assert.strictEqual(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes('binary PDF header %PDF-')));
  });

  console.log('\n--- 3. DETERMINISTIC PARSER EVALUATION (OFFLINE) ---');

  test('Evaluates applicable benchmark cases against existing local deterministic parser', () => {
    const evalResult = evaluateDeterministicParser(canonicalCases);
    console.log(`    Total Applicable Cases Evaluated: ${evalResult.totalEvaluated} (Page ranges + Chapters + Multilingual)`);
    console.log(`    Handled by Deterministic Parser: ${evalResult.deterministicHandled}`);
    console.log(`    - Passed locally: ${evalResult.deterministicPassed}`);
    console.log(`    - Mismatch locally: ${evalResult.deterministicFailed}`);
    console.log(`    Deferred to AI Gateway (Complex / Out-of-Scope for Regex): ${evalResult.deterministicDeferredToAi}`);

    // Ensure parser evaluation ran on all 130 applicable cases (30 + 20 + 80)
    assert.strictEqual(evalResult.totalEvaluated, 130);
    assert.strictEqual(evalResult.deterministicFailed, 0, 'Expected zero deterministic mismatches/failures');
    assert.strictEqual(evalResult.deterministicPassed, 69);
    assert.strictEqual(evalResult.deterministicDeferredToAi, 61);
    assert.strictEqual(evalResult.deterministicHandled, 69);
  });

  console.log('\n--- 4. PRIVACY & OFFLINE SAFETY INVARIANTS ---');

  test('Strict offline mode active (DOCUNEXA_TEST_ENV=true, zero API keys loaded)', () => {
    assert.strictEqual(process.env.DOCUNEXA_TEST_ENV, 'true');
    assert.strictEqual(process.env.NVIDIA_API_KEY, undefined);
  });

  console.log(`\n================================================================`);
  console.log(`RESULT: ${passed} / ${total} tests passed successfully.`);
  console.log(`================================================================\n`);
}

runBenchmarkTests().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
