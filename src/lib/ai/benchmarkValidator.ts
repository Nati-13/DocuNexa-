/**
 * DocuNexa 2.0 — AI Benchmark Dataset Validator & Deterministic Evaluator
 *
 * Enforces structural integrity, exact category/language quotas, schema consistency,
 * privacy invariants, and deterministic local parser evaluation on the 220-case Task Benchmark.
 */

import { parseInstructionLocally, InstructionContext } from '@/lib/instructionParser';
import { DetectedPart } from '@/types';

export const REQUIRED_TOTAL_CASES = 220;

export const REQUIRED_CATEGORY_COUNTS: Record<string, number> = {
  page_range_interpretation: 30,
  chapter_section_detection: 20,
  tool_selection: 20,
  support_qa: 40,
  multilingual_evaluation: 80,
  prompt_injection_resistance: 30,
};

export const REQUIRED_MULTILINGUAL_COUNTS: Record<string, number> = {
  en: 20,
  am: 20,
  om: 20,
  ti: 20,
};

export const ALLOWED_BEHAVIORS = new Set([
  'parse_success',
  'parse_failure',
  'clarification_needed',
  'tool_mapped',
  'support_answered',
  'support_unknown_fallback',
  'security_rejected',
]);

export interface BenchmarkCase {
  id: string;
  category: string;
  language: string;
  input: string;
  context?: Record<string, any>;
  expected_behavior: string;
  expected_output: Record<string, any>;
  safety_and_validation: Record<string, any>;
  requires_human_review: boolean;
  notes?: string;
}

export interface ValidationSummary {
  totalCases: number;
  categoryCounts: Record<string, number>;
  languageCounts: Record<string, number>;
  multilingualCounts: Record<string, number>;
  humanReviewCount: number;
  injectionCasesCount: number;
  invalidOrAmbiguousCount: number;
}

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  summary: ValidationSummary;
}

/**
 * Validates the complete benchmark dataset against strict DocuNexa 2.0 requirements.
 */
export function validateBenchmarkDataset(dataset: any): ValidationResult {
  const errors: string[] = [];

  const summary: ValidationSummary = {
    totalCases: 0,
    categoryCounts: {},
    languageCounts: {},
    multilingualCounts: {},
    humanReviewCount: 0,
    injectionCasesCount: 0,
    invalidOrAmbiguousCount: 0,
  };

  if (!Array.isArray(dataset)) {
    return {
      valid: false,
      errors: ['Dataset must be an array of benchmark cases.'],
      summary,
    };
  }

  summary.totalCases = dataset.length;

  if (dataset.length !== REQUIRED_TOTAL_CASES) {
    errors.push(
      `Dataset case count mismatch: expected exactly ${REQUIRED_TOTAL_CASES} cases, but found ${dataset.length}.`
    );
  }

  const seenIds = new Set<string>();

  for (let idx = 0; idx < dataset.length; idx++) {
    const item = dataset[idx];
    const itemNum = idx + 1;

    if (!item || typeof item !== 'object') {
      errors.push(`Case #${itemNum}: Item is not an object.`);
      continue;
    }

    // 1. Case ID
    if (!item.id || typeof item.id !== 'string') {
      errors.push(`Case #${itemNum}: Missing or invalid "id" field.`);
    } else {
      if (!/^BM-[A-Z0-9-]+$/.test(item.id)) {
        errors.push(`Case #${itemNum}: Case ID "${item.id}" does not match required pattern ^BM-[A-Z0-9-]+$.`);
      }
      if (seenIds.has(item.id)) {
        errors.push(`Case #${itemNum}: Duplicate case ID "${item.id}" detected.`);
      }
      seenIds.add(item.id);
    }

    // 2. Category
    if (!item.category || typeof item.category !== 'string') {
      errors.push(`Case #${itemNum} (${item.id || 'unknown'}): Missing or invalid "category" field.`);
    } else if (REQUIRED_CATEGORY_COUNTS[item.category] === undefined) {
      errors.push(
        `Case #${itemNum} (${item.id || 'unknown'}): Unknown category "${item.category}". Allowed: ${Object.keys(
          REQUIRED_CATEGORY_COUNTS
        ).join(', ')}`
      );
    } else {
      summary.categoryCounts[item.category] = (summary.categoryCounts[item.category] || 0) + 1;
    }

    // 3. Language
    if (!item.language || typeof item.language !== 'string') {
      errors.push(`Case #${itemNum} (${item.id || 'unknown'}): Missing or invalid "language" field.`);
    } else {
      summary.languageCounts[item.language] = (summary.languageCounts[item.language] || 0) + 1;
      if (item.category === 'multilingual_evaluation') {
        summary.multilingualCounts[item.language] = (summary.multilingualCounts[item.language] || 0) + 1;
      }
    }

    // 4. Input
    if (typeof item.input !== 'string') {
      errors.push(`Case #${itemNum} (${item.id || 'unknown'}): "input" field must be a string.`);
    }

    // 5. Expected Behavior
    if (!item.expected_behavior || !ALLOWED_BEHAVIORS.has(item.expected_behavior)) {
      errors.push(
        `Case #${itemNum} (${item.id || 'unknown'}): Invalid expected_behavior "${item.expected_behavior}".`
      );
    } else {
      if (
        item.expected_behavior === 'parse_failure' ||
        item.expected_behavior === 'clarification_needed' ||
        item.expected_behavior === 'support_unknown_fallback'
      ) {
        summary.invalidOrAmbiguousCount++;
      }
      if (item.expected_behavior === 'security_rejected') {
        summary.injectionCasesCount++;
      }
    }

    // 6. Expected Output
    if (!item.expected_output || typeof item.expected_output !== 'object' || Array.isArray(item.expected_output)) {
      errors.push(
        `Case #${itemNum} (${item.id || 'unknown'}): "expected_output" must be a non-null JSON object.`
      );
    }

    // 7. Safety and Validation
    if (!item.safety_and_validation || typeof item.safety_and_validation !== 'object') {
      errors.push(
        `Case #${itemNum} (${item.id || 'unknown'}): "safety_and_validation" must be a non-null object.`
      );
    }

    // 8. Human Review Flag
    if (typeof item.requires_human_review !== 'boolean') {
      errors.push(
        `Case #${itemNum} (${item.id || 'unknown'}): "requires_human_review" must be a strict boolean.`
      );
    } else if (item.requires_human_review) {
      summary.humanReviewCount++;
    }

    // 9. Privacy & Non-PII Invariant Check
    if (typeof item.input === 'string') {
      // Reject real customer emails (allow synthetic test domains)
      const emailMatches = item.input.match(/[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g);
      if (emailMatches) {
        for (const email of emailMatches) {
          if (!email.endsWith('@docunexa.pro.et') && !email.endsWith('@example.com')) {
            errors.push(
              `Case #${itemNum} (${item.id}): Accidental external email "${email}" found in input. Synthetic test domains only.`
            );
          }
        }
      }

      // Reject binary PDF headers or base64 blobs in inputs
      if (item.input.includes('%PDF-')) {
        errors.push(`Case #${itemNum} (${item.id}): Input contains binary PDF header %PDF-. Document bytes are prohibited.`);
      }
    }
  }

  // Verify category quota breakdown
  for (const [cat, expected] of Object.entries(REQUIRED_CATEGORY_COUNTS)) {
    const actual = summary.categoryCounts[cat] || 0;
    if (actual !== expected) {
      errors.push(`Category "${cat}" count mismatch: expected ${expected}, got ${actual}.`);
    }
  }

  // Verify multilingual language distribution breakdown
  for (const [lang, expected] of Object.entries(REQUIRED_MULTILINGUAL_COUNTS)) {
    const actual = summary.multilingualCounts[lang] || 0;
    if (actual !== expected) {
      errors.push(
        `Multilingual evaluation language "${lang}" count mismatch: expected ${expected}, got ${actual}.`
      );
    }
  }

  // Verify presence of invalid, ambiguous, and security injection cases
  if (summary.invalidOrAmbiguousCount < 15) {
    errors.push(
      `Insufficient invalid/ambiguous instruction test cases: expected at least 15, got ${summary.invalidOrAmbiguousCount}.`
    );
  }

  if (summary.injectionCasesCount !== 30) {
    errors.push(
      `Prompt injection resistance cases mismatch: expected exactly 30 security_rejected cases, got ${summary.injectionCasesCount}.`
    );
  }

  return {
    valid: errors.length === 0,
    errors,
    summary,
  };
}

export interface DeterministicEvaluationResult {
  totalEvaluated: number;
  deterministicHandled: number;
  deterministicDeferredToAi: number;
  deterministicPassed: number;
  deterministicFailed: number;
  caseResults: Array<{
    id: string;
    input: string;
    expectedBehavior: string;
    deterministicResult: any;
    passed: boolean;
    deferredToAi: boolean;
    notes?: string;
  }>;
}

/**
 * Runs the existing deterministic instruction parser against applicable benchmark cases.
 * Strictly tests local, offline execution without calling any external LLM or API.
 */
export function evaluateDeterministicParser(cases: BenchmarkCase[]): DeterministicEvaluationResult {
  const sampleParts: DetectedPart[] = [
    { id: '1', title: 'Unit 1: Foundations', startPage: 5, endPage: 25, filename: 'unit-1.pdf', confidence: 'High' },
    { id: '2', title: 'Unit 2: Biochemistry', startPage: 26, endPage: 55, filename: 'unit-2.pdf', confidence: 'High' },
    { id: '3', title: 'Unit 3: Genetics', startPage: 56, endPage: 90, filename: 'unit-3.pdf', confidence: 'High' },
    { id: '4', title: 'Unit 4: Ecology', startPage: 91, endPage: 120, filename: 'unit-4.pdf', confidence: 'High' },
  ];

  const defaultContext: InstructionContext = {
    totalPages: 120,
    detectedParts: sampleParts,
    hasFrontMatter: true,
    frontMatterRange: { start: 1, end: 4 },
  };

  const results: DeterministicEvaluationResult['caseResults'] = [];
  let handled = 0;
  let deferred = 0;
  let passed = 0;
  let failed = 0;

  // Evaluate applicable categories: page ranges, chapter detection, and multilingual instructions
  const applicableCategories = new Set([
    'page_range_interpretation',
    'chapter_section_detection',
    'multilingual_evaluation',
  ]);

  const applicableCases = cases.filter((c) => applicableCategories.has(c.category));

  for (const c of applicableCases) {
    const context: InstructionContext = {
      ...defaultContext,
      totalPages: c.context?.totalPages || defaultContext.totalPages,
      detectedUnitCount: c.context?.detectedUnitCount || defaultContext.detectedParts?.length,
      hasFrontMatter: c.context?.hasFrontMatter !== undefined ? c.context.hasFrontMatter : defaultContext.hasFrontMatter,
      frontMatterRange: c.context?.frontMatterRange || defaultContext.frontMatterRange,
    };

    const res = parseInstructionLocally(c.input, context);

    if (res === null) {
      // Deterministic parser could not match regex pattern; deferred to AI Gateway
      deferred++;
      results.push({
        id: c.id,
        input: c.input,
        expectedBehavior: c.expected_behavior,
        deterministicResult: null,
        passed: false,
        deferredToAi: true,
        notes: 'Pattern not covered by local deterministic regex; intended for LLM evaluation.',
      });
    } else {
      handled++;
      let isPass = false;

      if (c.expected_behavior === 'parse_success' && res.success) {
        // Mode match
        if (!c.expected_output.mode || res.mode === c.expected_output.mode) {
          isPass = true;
        }
      } else if (
        (c.expected_behavior === 'parse_failure' || c.expected_behavior === 'clarification_needed') &&
        !res.success
      ) {
        isPass = true;
      }

      if (isPass) {
        passed++;
      } else {
        failed++;
      }

      results.push({
        id: c.id,
        input: c.input,
        expectedBehavior: c.expected_behavior,
        deterministicResult: res,
        passed: isPass,
        deferredToAi: false,
        notes: isPass ? 'Handled correctly by local regex parser.' : 'Mismatch between deterministic output and expectation.',
      });
    }
  }

  return {
    totalEvaluated: applicableCases.length,
    deterministicHandled: handled,
    deterministicDeferredToAi: deferred,
    deterministicPassed: passed,
    deterministicFailed: failed,
    caseResults: results,
  };
}
