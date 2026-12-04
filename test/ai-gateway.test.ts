/**
 * DocuNexa 2.0 — Unified AI Gateway, Fallback, Circuit Breaker & Quota Verification Suite
 *
 * Enforces strict offline test isolation (DOCUNEXA_TEST_ENV=true, zero API keys).
 * Includes Phase 2 Safety Closure regression tests:
 * 1. Fowler Circuit Breaker state machine
 * 2. Multi-provider routing & dynamic fallback
 * 3. Fail-closed AI activation & emergency kill switches
 * 4. Mandatory provider pricing & non-zero cost validation
 * 5. Mandatory global monthly spending ceiling
 * 6. User daily token quotas (removal of unapproved defaults)
 * 7. Provider isolation, NVIDIA trial defense & consumer boundaries
 */

import assert from 'assert';
process.env.DOCUNEXA_TEST_ENV = 'true';

import { AiGateway } from '../src/lib/ai/gateway';
import { CircuitBreaker } from '../src/lib/ai/circuitBreaker';
import { MockProviderAdapter } from '../src/lib/ai/providers/mockAdapter';
import { NvidiaProviderAdapter } from '../src/lib/ai/providers/nvidiaAdapter';
import { SecondaryProviderAdapter } from '../src/lib/ai/providers/secondaryAdapter';
import { AiUsageLedger } from '../src/lib/ai/usageLedger';
import {
  AiRateLimitError,
  AiTimeoutError,
  AiProviderUnavailableError,
  AiInvalidInputError,
  AiAuthenticationError,
  AiQuotaExceededError,
  AiBudgetExceededError,
  AiKillSwitchError,
  AiCircuitBreakerOpenError,
  AiPricingError,
} from '../src/lib/ai/types';
import { isAiEnabled } from '../src/lib/security/killSwitches';
import { parseInstructionLocally, applyInstructionToParts } from '../src/lib/instructionParser';
import { DetectedPart } from '../src/types';
import { isTelegramAiEnabled, askDocuNexaAiSpecialist } from '../src/lib/telegram/ai';

console.log('================================================================');
console.log('  DOCUNEXA 2.0 — AI GATEWAY & SAFETY CLOSURE TEST SUITE        ');
console.log('================================================================\n');

async function runGatewayTests() {
  let passed = 0;
  let total = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      await fn();
      console.log(`✓ [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`✗ [FAIL] ${name}:`, err.message);
      throw err;
    }
  }

  // Helper to setup mock gateway test environment with active enable flag and synthetic budget
  function setupSyntheticGatewayEnv(ledger: AiUsageLedger) {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    process.env.AI_MONTHLY_SPEND_LIMIT_USD = '100.00';
    process.env.AI_DAILY_TOKEN_LIMIT_FREE = '50000';
    process.env.AI_DAILY_TOKEN_LIMIT_DEFAULT = '50000';
    ledger.setMonthlySpendCeiling(100.00);
    ledger.setTierQuota('free', 50000);
  }

  function cleanSyntheticEnv() {
    delete process.env.DOCUNEXA_AI_ENABLED;
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    delete process.env.AI_MONTHLY_SPEND_LIMIT_USD;
    delete process.env.AI_DAILY_TOKEN_LIMIT_FREE;
    delete process.env.AI_DAILY_TOKEN_LIMIT_DEFAULT;
  }

  // --- 1. CIRCUIT BREAKER FOWLER PATTERN VERIFICATION ---
  console.log('--- 1. CIRCUIT BREAKER FOWLER PATTERN VERIFICATION ---');

  await test('Circuit breaker initializes in CLOSED state with execution permitted', () => {
    const cb = new CircuitBreaker({ failureThreshold: 3, resetTimeoutMs: 1000 });
    assert.strictEqual(cb.getState(), 'CLOSED');
    assert.strictEqual(cb.canExecute(), true);
  });

  await test('Circuit breaker stays CLOSED on fewer failures than threshold', () => {
    const cb = new CircuitBreaker({ failureThreshold: 3 });
    cb.recordFailure();
    cb.recordFailure();
    assert.strictEqual(cb.getState(), 'CLOSED');
    assert.strictEqual(cb.canExecute(), true);
  });

  await test('Circuit breaker trips to OPEN upon reaching failure threshold', () => {
    const cb = new CircuitBreaker({ failureThreshold: 3 });
    cb.recordFailure();
    cb.recordFailure();
    cb.recordFailure();
    assert.strictEqual(cb.getState(), 'OPEN');
    assert.strictEqual(cb.canExecute(), false);
  });

  await test('Circuit breaker transitions from OPEN to HALF_OPEN after reset timeout', async () => {
    const cb = new CircuitBreaker({ failureThreshold: 2, resetTimeoutMs: 50 });
    cb.recordFailure();
    cb.recordFailure();
    assert.strictEqual(cb.getState(), 'OPEN');

    await new Promise((r) => setTimeout(r, 60));
    assert.strictEqual(cb.getState(), 'HALF_OPEN');
    assert.strictEqual(cb.canExecute(), true);
  });

  await test('Circuit breaker closes after successful trial calls in HALF_OPEN', async () => {
    const cb = new CircuitBreaker({ failureThreshold: 2, resetTimeoutMs: 30, halfOpenMaxTrials: 2 });
    cb.recordFailure();
    cb.recordFailure();
    assert.strictEqual(cb.getState(), 'OPEN');

    await new Promise((r) => setTimeout(r, 40));
    assert.strictEqual(cb.getState(), 'HALF_OPEN');

    cb.recordSuccess();
    assert.strictEqual(cb.getState(), 'HALF_OPEN');
    cb.recordSuccess();
    assert.strictEqual(cb.getState(), 'CLOSED');
    assert.strictEqual(cb.canExecute(), true);
  });

  await test('Circuit breaker immediately re-opens on any failure in HALF_OPEN', async () => {
    const cb = new CircuitBreaker({ failureThreshold: 2, resetTimeoutMs: 30 });
    cb.recordFailure();
    cb.recordFailure();
    await new Promise((r) => setTimeout(r, 40));
    assert.strictEqual(cb.getState(), 'HALF_OPEN');

    cb.recordFailure();
    assert.strictEqual(cb.getState(), 'OPEN');
    assert.strictEqual(cb.canExecute(), false);
  });

  // --- 2. MULTI-PROVIDER ROUTING & DYNAMIC FALLBACK ---
  console.log('\n--- 2. MULTI-PROVIDER ROUTING & DYNAMIC FALLBACK ---');

  await test('Directs standard request to primary provider when healthy (no fallback)', async () => {
    const ledger = AiUsageLedger.getInstance();
    setupSyntheticGatewayEnv(ledger);

    const primary = new MockProviderAdapter('Mock Primary', { mode: 'success' });
    const secondary = new MockProviderAdapter('Mock Secondary', { mode: 'success' });
    const gateway = new AiGateway({ primaryProvider: primary, secondaryProvider: secondary, usageLedger: ledger });

    const res = await gateway.executeChat({
      requestId: 'req_1',
      messages: [{ role: 'user', content: 'Extract unit 1' }],
    });

    assert.strictEqual(res.providerId, 'mock');
    assert.strictEqual(res.fallbackOccurred, false);
    assert.strictEqual(primary.callCount, 1);
    assert.strictEqual(secondary.callCount, 0);

    cleanSyntheticEnv();
  });

  await test('Fails over to secondary provider on transient primary 500 error', async () => {
    const ledger = AiUsageLedger.getInstance();
    setupSyntheticGatewayEnv(ledger);

    const primary = new MockProviderAdapter('Mock Primary', { mode: 'server_error' });
    const secondary = new MockProviderAdapter('Mock Secondary', { mode: 'success' });
    const gateway = new AiGateway({ primaryProvider: primary, secondaryProvider: secondary, usageLedger: ledger });

    let fallbackEventTriggered = false;
    gateway.onEvent((e) => {
      if (e.type === 'FALLBACK_TRIGGERED') fallbackEventTriggered = true;
    });

    const res = await gateway.executeChat({
      requestId: 'req_fallback_1',
      messages: [{ role: 'user', content: 'Extract unit 2' }],
    });

    assert.strictEqual(res.fallbackOccurred, true);
    assert.strictEqual(primary.callCount, 1);
    assert.strictEqual(secondary.callCount, 1);
    assert.strictEqual(fallbackEventTriggered, true);

    cleanSyntheticEnv();
  });

  await test('Fails over to secondary provider on transient primary 429 rate limit error', async () => {
    const ledger = AiUsageLedger.getInstance();
    setupSyntheticGatewayEnv(ledger);

    const primary = new MockProviderAdapter('Mock Primary', { mode: 'rate_limit' });
    const secondary = new MockProviderAdapter('Mock Secondary', { mode: 'success' });
    const gateway = new AiGateway({ primaryProvider: primary, secondaryProvider: secondary, usageLedger: ledger });

    const res = await gateway.executeChat({
      requestId: 'req_fallback_rate_limit',
      messages: [{ role: 'user', content: 'Extract pages 10-20' }],
    });

    assert.strictEqual(res.fallbackOccurred, true);
    assert.strictEqual(primary.callCount, 1);
    assert.strictEqual(secondary.callCount, 1);

    cleanSyntheticEnv();
  });

  await test('Fails over to secondary provider on primary timeout error', async () => {
    const ledger = AiUsageLedger.getInstance();
    setupSyntheticGatewayEnv(ledger);

    const primary = new MockProviderAdapter('Mock Primary', { mode: 'timeout' });
    const secondary = new MockProviderAdapter('Mock Secondary', { mode: 'success' });
    const gateway = new AiGateway({ primaryProvider: primary, secondaryProvider: secondary, usageLedger: ledger });

    const res = await gateway.executeChat({
      requestId: 'req_fallback_timeout',
      messages: [{ role: 'user', content: 'Extract chapters 1 to 3' }],
    });

    assert.strictEqual(res.fallbackOccurred, true);
    assert.strictEqual(secondary.callCount, 1);

    cleanSyntheticEnv();
  });

  await test('Throws aggregated error when both primary and secondary fail', async () => {
    const ledger = AiUsageLedger.getInstance();
    setupSyntheticGatewayEnv(ledger);

    const primary = new MockProviderAdapter('Mock Primary', { mode: 'server_error' });
    const secondary = new MockProviderAdapter('Mock Secondary', { mode: 'server_error' });
    const gateway = new AiGateway({ primaryProvider: primary, secondaryProvider: secondary, usageLedger: ledger });

    await assert.rejects(
      async () => {
        await gateway.executeChat({
          requestId: 'req_dual_fail',
          messages: [{ role: 'user', content: 'Extract chapters' }],
        });
      },
      (err: any) => {
        return (
          err instanceof AiProviderUnavailableError &&
          err.message.includes('Primary provider failed') &&
          err.message.includes('secondary fallback failed')
        );
      }
    );

    cleanSyntheticEnv();
  });

  await test('NEVER fails over on non-retryable 400 Invalid Input error', async () => {
    const ledger = AiUsageLedger.getInstance();
    setupSyntheticGatewayEnv(ledger);

    const primary = new MockProviderAdapter('Mock Primary', { mode: 'success' });
    const secondary = new MockProviderAdapter('Mock Secondary', { mode: 'success' });
    const gateway = new AiGateway({ primaryProvider: primary, secondaryProvider: secondary, usageLedger: ledger });

    await assert.rejects(
      async () => {
        await gateway.executeChat({
          requestId: 'req_invalid_input',
          messages: [],
        });
      },
      (err: any) => err instanceof AiInvalidInputError
    );

    assert.strictEqual(secondary.callCount, 0, 'Secondary provider must NEVER be called on invalid input');
    cleanSyntheticEnv();
  });

  await test('NEVER fails over on non-retryable 401 Authentication error', async () => {
    const ledger = AiUsageLedger.getInstance();
    setupSyntheticGatewayEnv(ledger);

    const primary = new MockProviderAdapter('Mock Primary', { mode: 'auth_error' });
    const secondary = new MockProviderAdapter('Mock Secondary', { mode: 'success' });
    const gateway = new AiGateway({ primaryProvider: primary, secondaryProvider: secondary, usageLedger: ledger });

    await assert.rejects(
      async () => {
        await gateway.executeChat({
          requestId: 'req_auth_err',
          messages: [{ role: 'user', content: 'Extract unit 1' }],
        });
      },
      (err: any) => err instanceof AiAuthenticationError
    );

    assert.strictEqual(secondary.callCount, 0, 'Secondary provider must NEVER be called on auth failure');
    cleanSyntheticEnv();
  });

  // --- 3. AI ACTIVATION & FAIL-CLOSED ENFORCEMENT ---
  console.log('\n--- 3. AI ACTIVATION & EMERGENCY KILL SWITCH VERIFICATION ---');

  await test('AI Activation: No environment configuration -> AI disabled (fail-closed)', () => {
    delete process.env.DOCUNEXA_AI_ENABLED;
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    assert.strictEqual(isAiEnabled(), false, 'AI must be disabled when no configuration is provided');
  });

  await test('AI Activation: Enable flag absent -> AI disabled', () => {
    delete process.env.DOCUNEXA_AI_ENABLED;
    assert.strictEqual(isAiEnabled(), false);
  });

  await test('AI Activation: Enable flag invalid ("1", "yes", "TRUE", "enabled") -> AI disabled', () => {
    const invalidValues = ['1', 'yes', 'TRUE', 'enabled', 'on', 'true '];
    for (const val of invalidValues) {
      process.env.DOCUNEXA_AI_ENABLED = val;
      assert.strictEqual(isAiEnabled(), false, `Value "${val}" must not enable AI`);
    }
    delete process.env.DOCUNEXA_AI_ENABLED;
  });

  await test('AI Activation: Enable flag explicitly "true" -> permitted when other policies satisfied', () => {
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    assert.strictEqual(isAiEnabled(), true);
    delete process.env.DOCUNEXA_AI_ENABLED;
  });

  await test('AI Activation: Emergency kill switch "true" -> AI disabled even if enable flag is true', () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    process.env.DOCUNEXA_KILL_SWITCH_AI = 'true';
    assert.strictEqual(isAiEnabled(), false, 'Kill switch must override affirmative enable flag');
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    delete process.env.DOCUNEXA_AI_ENABLED;
  });

  // --- 4. MANDATORY MODEL PRICING & COST VALIDATION ---
  console.log('\n--- 4. MANDATORY MODEL PRICING & COST VALIDATION ---');

  await test('Missing model price -> request rejected with AiPricingError (fail closed)', () => {
    delete process.env.NVIDIA_PRICE_INPUT_PER_MILLION;
    delete process.env.NVIDIA_PRICE_OUTPUT_PER_MILLION;
    delete process.env.AI_MODEL_INPUT_PRICE_PER_MILLION;
    delete process.env.AI_MODEL_OUTPUT_PRICE_PER_MILLION;

    const adapter = new NvidiaProviderAdapter({ apiKey: 'nvapi-test-dummy-key-12345' });
    assert.throws(
      () => adapter.calculateCost(100, 50),
      (err: any) => err instanceof AiPricingError && err.message.includes('Pricing configuration missing')
    );
  });

  await test('Invalid model price (non-numeric NaN) -> rejected with AiPricingError', () => {
    const adapter = new NvidiaProviderAdapter({
      apiKey: 'nvapi-test-dummy-key-12345',
      inputPricePerMillion: 'invalid-price',
      outputPricePerMillion: 1.5,
    });
    assert.throws(
      () => adapter.calculateCost(100, 50),
      (err: any) => err instanceof AiPricingError && err.message.includes('Invalid pricing configuration')
    );
  });

  await test('Negative or zero model price -> rejected (no unverified free usage)', () => {
    const zeroAdapter = new NvidiaProviderAdapter({
      apiKey: 'nvapi-test-dummy-key-12345',
      inputPricePerMillion: 0,
      outputPricePerMillion: 1.5,
    });
    assert.throws(
      () => zeroAdapter.calculateCost(100, 50),
      (err: any) => err instanceof AiPricingError
    );

    const negativeAdapter = new NvidiaProviderAdapter({
      apiKey: 'nvapi-test-dummy-key-12345',
      inputPricePerMillion: -0.5,
      outputPricePerMillion: 1.5,
    });
    assert.throws(
      () => negativeAdapter.calculateCost(100, 50),
      (err: any) => err instanceof AiPricingError
    );
  });

  await test('Known explicit synthetic test pricing -> calculation succeeds accurately', () => {
    const adapter = new NvidiaProviderAdapter({
      apiKey: 'nvapi-test-dummy-key-12345',
      inputPricePerMillion: 0.50,
      outputPricePerMillion: 1.50,
    });

    // 1,000 prompt tokens ($0.0005) + 1,000 completion tokens ($0.0015) = $0.002
    const cost = adapter.calculateCost(1000, 1000);
    assert.strictEqual(cost, 0.002);
  });

  await test('NVIDIA_MODEL selects the configured DeepSeek V4.1 model and adapter options override env', () => {
    const previousModel = process.env.NVIDIA_MODEL;
    try {
      process.env.NVIDIA_MODEL = 'deepseek-ai/deepseek-v4.1-flash';
      const envAdapter = new NvidiaProviderAdapter({
        apiKey: 'nvapi-test-dummy-key-12345',
        inputPricePerMillion: 0.5,
        outputPricePerMillion: 1.5,
      });
      assert.strictEqual(envAdapter.defaultModel, 'deepseek-ai/deepseek-v4.1-flash');
      assert.strictEqual(envAdapter.isConfigured(), true);

      const overrideAdapter = new NvidiaProviderAdapter({
        apiKey: 'nvapi-test-dummy-key-12345',
        model: 'deepseek-ai/deepseek-v4.1-flash',
        inputPricePerMillion: 0.5,
        outputPricePerMillion: 1.5,
      });
      assert.strictEqual(overrideAdapter.defaultModel, 'deepseek-ai/deepseek-v4.1-flash');
      assert.strictEqual(overrideAdapter.calculateCost(1000, 1000, overrideAdapter.defaultModel), 0.002);
    } finally {
      if (previousModel === undefined) delete process.env.NVIDIA_MODEL;
      else process.env.NVIDIA_MODEL = previousModel;
    }
  });

  await test('Invalid NVIDIA model identifier fails closed before provider execution', () => {
    const adapter = new NvidiaProviderAdapter({
      apiKey: 'nvapi-test-dummy-key-12345',
      model: '../untrusted/model',
      inputPricePerMillion: 0.5,
      outputPricePerMillion: 1.5,
    });
    assert.strictEqual(adapter.isConfigured(), false);
    assert.throws(
      () => adapter.calculateCost(100, 50, '../untrusted/model'),
      (err: any) => err instanceof AiPricingError && err.message.includes('model identifier is invalid')
    );
  });

  await test('Missing price is never silently interpreted as zero cost', () => {
    const fallbackAdapter = new SecondaryProviderAdapter({
      enabled: true,
      apiKey: 'sk-test-dummy-key-12345',
    });
    assert.throws(
      () => fallbackAdapter.calculateCost(500, 500),
      (err: any) => err instanceof AiPricingError
    );
  });

  // --- 5. GLOBAL MONTHLY SPENDING CEILING ENFORCEMENT ---
  console.log('\n--- 5. GLOBAL MONTHLY SPENDING CEILING ENFORCEMENT ---');

  await test('Missing monthly spending cap -> external AI blocked with AiBudgetExceededError', async () => {
    const ledger = AiUsageLedger.resetInstance();
    delete process.env.AI_MONTHLY_SPEND_LIMIT_USD;

    await assert.rejects(
      async () => {
        await ledger.reserve({
          userId: 'user_spend_test',
          requestId: 'req_unconfigured_cap',
          tier: 'free',
        });
      },
      (err: any) => err instanceof AiBudgetExceededError && err.message.includes('ceiling')
    );
  });

  await test('Invalid monthly spending cap (negative, zero, NaN) -> external AI blocked', async () => {
    const ledger = AiUsageLedger.resetInstance();

    process.env.AI_MONTHLY_SPEND_LIMIT_USD = '-5.00';
    await assert.rejects(
      async () => {
        await ledger.reserve({ userId: 'u1', requestId: 'req_neg_cap' });
      },
      (err: any) => err instanceof AiBudgetExceededError
    );

    process.env.AI_MONTHLY_SPEND_LIMIT_USD = 'not-a-number';
    await assert.rejects(
      async () => {
        await ledger.reserve({ userId: 'u1', requestId: 'req_nan_cap' });
      },
      (err: any) => err instanceof AiBudgetExceededError
    );
    delete process.env.AI_MONTHLY_SPEND_LIMIT_USD;
  });

  await test('Requests exceeding remaining monthly budget -> rejected with AiBudgetExceededError', async () => {
    const ledger = AiUsageLedger.resetInstance();
    ledger.setMonthlySpendCeiling(0.05); // $0.05 limit
    ledger.setTierQuota('free', 100000);

    const { reservationId } = await ledger.reserve({
      userId: 'user_budget_1',
      requestId: 'req_budget_initial',
      tier: 'free',
      estimatedTokens: 100,
      estimatedCostUsd: 0.04,
    });

    await ledger.settle(reservationId, {
      promptTokens: 100,
      completionTokens: 100,
      totalTokens: 200,
      estimatedCostUsd: 0.04,
    });

    // Attempting a second reservation requesting $0.02 when only $0.01 remains -> Must reject!
    await assert.rejects(
      async () => {
        await ledger.reserve({
          userId: 'user_budget_2',
          requestId: 'req_budget_overflow',
          tier: 'free',
          estimatedTokens: 100,
          estimatedCostUsd: 0.02,
        });
      },
      (err: any) => err instanceof AiBudgetExceededError
    );
  });

  await test('Concurrent reservations cannot exceed configured ceiling (active reservation protection)', async () => {
    const ledger = AiUsageLedger.resetInstance();
    ledger.setMonthlySpendCeiling(0.10);
    ledger.setTierQuota('free', 100000);

    // 1st concurrent in-flight reservation takes $0.07 of $0.10 budget
    await ledger.reserve({
      userId: 'user_conc_1',
      requestId: 'req_conc_1',
      tier: 'free',
      estimatedTokens: 500,
      estimatedCostUsd: 0.07,
    });

    // 2nd concurrent reservation requests $0.05 (0.07 + 0.05 = 0.12 > 0.10) -> Must reject before settlement!
    await assert.rejects(
      async () => {
        await ledger.reserve({
          userId: 'user_conc_2',
          requestId: 'req_conc_2',
          tier: 'free',
          estimatedTokens: 500,
          estimatedCostUsd: 0.05,
        });
      },
      (err: any) => err instanceof AiBudgetExceededError
    );
  });

  await test('Duplicate settlement does not double count (idempotent accounting)', async () => {
    const ledger = AiUsageLedger.resetInstance();
    ledger.setMonthlySpendCeiling(10.00);
    ledger.setTierQuota('free', 10000);

    const { reservationId } = await ledger.reserve({
      userId: 'user_idem_test',
      requestId: 'req_idem_unique',
      tier: 'free',
      estimatedTokens: 500,
      estimatedCostUsd: 0.005,
    });

    const usage = { promptTokens: 100, completionTokens: 50, totalTokens: 150, estimatedCostUsd: 0.001 };
    await ledger.settle(reservationId, usage);
    await ledger.settle(reservationId, usage); // Duplicate call

    const summary = ledger.getUserDailySummary('user_idem_test', 'free');
    assert.strictEqual(summary.consumedTokens, 150);
  });

  // --- 6. USER DAILY TOKEN QUOTAS & UNAPPROVED DEFAULTS REMOVAL ---
  console.log('\n--- 6. USER DAILY TOKEN QUOTAS & UNAPPROVED DEFAULTS REMOVAL ---');

  await test('Unconfigured plan quota -> external AI blocked (zero unapproved production defaults)', async () => {
    const ledger = AiUsageLedger.resetInstance();
    ledger.setMonthlySpendCeiling(100.00);
    ledger.clearCustomQuotas();
    delete process.env.AI_DAILY_TOKEN_LIMIT_PRO;
    delete process.env.AI_DAILY_TOKEN_LIMIT_FREE;
    delete process.env.AI_DAILY_TOKEN_LIMIT_DEFAULT;

    await assert.rejects(
      async () => {
        await ledger.reserve({
          userId: 'user_unconfigured_quota',
          requestId: 'req_no_quota',
          tier: 'pro',
          estimatedTokens: 500,
        });
      },
      (err: any) => err instanceof AiQuotaExceededError && err.message.includes('NOT CONFIGURED')
    );
  });

  await test('Client-supplied quotas are ignored and server tier policy is strictly enforced', async () => {
    const ledger = AiUsageLedger.resetInstance();
    ledger.setMonthlySpendCeiling(100.00);
    ledger.setTierQuota('free', 1000); // Server policy: 1,000 tokens

    // Client passes arbitrary parameters; server strictly looks up tier policy
    const { reservationId } = await ledger.reserve({
      userId: 'user_tamper',
      requestId: 'req_tamper_1',
      tier: 'free',
      estimatedTokens: 800,
    });
    await ledger.settle(reservationId, { promptTokens: 400, completionTokens: 400, totalTokens: 800, estimatedCostUsd: 0.001 });

    // Client attempts request exceeding server policy
    await assert.rejects(
      async () => {
        await ledger.reserve({
          userId: 'user_tamper',
          requestId: 'req_tamper_2',
          tier: 'free',
          estimatedTokens: 500, // 800 + 500 = 1300 > 1000
        });
      },
      (err: any) => err instanceof AiQuotaExceededError
    );
  });

  await test('Excess daily token request is rejected when quota exceeded', async () => {
    const ledger = AiUsageLedger.resetInstance();
    ledger.setMonthlySpendCeiling(100.00);
    ledger.setTierQuota('free', 500);

    await assert.rejects(
      async () => {
        await ledger.reserve({
          userId: 'user_overflow',
          requestId: 'req_ovf_1',
          tier: 'free',
          estimatedTokens: 600,
        });
      },
      (err: any) => err instanceof AiQuotaExceededError
    );
  });

  await test('Tier mapping: STANDARD, BASIC alias, and canonical precedence', () => {
    const ledger = AiUsageLedger.resetInstance();

    // 1. STANDARD mapping
    process.env.AI_DAILY_TOKEN_LIMIT_STANDARD = '5000';
    delete process.env.AI_DAILY_TOKEN_LIMIT_BASIC;
    assert.strictEqual(ledger.getDailyQuotaForTier('standard'), 5000);

    // 2. BASIC alias mapping when STANDARD is unset
    delete process.env.AI_DAILY_TOKEN_LIMIT_STANDARD;
    process.env.AI_DAILY_TOKEN_LIMIT_BASIC = '4000';
    assert.strictEqual(ledger.getDailyQuotaForTier('standard'), 4000);
    assert.strictEqual(ledger.getDailyQuotaForTier('basic'), 4000);

    // 3. Precedence: STANDARD takes precedence over BASIC
    process.env.AI_DAILY_TOKEN_LIMIT_STANDARD = '7000';
    process.env.AI_DAILY_TOKEN_LIMIT_BASIC = '4000';
    assert.strictEqual(ledger.getDailyQuotaForTier('standard'), 7000);
    assert.strictEqual(ledger.getDailyQuotaForTier('basic'), 7000);

    delete process.env.AI_DAILY_TOKEN_LIMIT_STANDARD;
    delete process.env.AI_DAILY_TOKEN_LIMIT_BASIC;
  });

  await test('Tier mapping: PRO, LIFETIME, ADMIN fail-closed, and unknown tier rejection', () => {
    const ledger = AiUsageLedger.resetInstance();

    // PRO tier
    process.env.AI_DAILY_TOKEN_LIMIT_PRO = '15000';
    assert.strictEqual(ledger.getDailyQuotaForTier('pro'), 15000);
    assert.strictEqual(ledger.getDailyQuotaForTier('weekly_pro'), 15000);
    delete process.env.AI_DAILY_TOKEN_LIMIT_PRO;

    // LIFETIME / AD_FREE tier: maps to explicit policy or standard fallback, never unlimited
    process.env.AI_DAILY_TOKEN_LIMIT_LIFETIME = '20000';
    assert.strictEqual(ledger.getDailyQuotaForTier('lifetime'), 20000);
    assert.strictEqual(ledger.getDailyQuotaForTier('ad_free'), 20000);
    delete process.env.AI_DAILY_TOKEN_LIMIT_LIFETIME;

    // ADMIN tier: fails closed if not configured
    delete process.env.AI_DAILY_TOKEN_LIMIT_ADMIN;
    assert.throws(
      () => ledger.getDailyQuotaForTier('admin'),
      (err: any) => err instanceof AiQuotaExceededError && err.message.includes('NOT CONFIGURED')
    );
    process.env.AI_DAILY_TOKEN_LIMIT_ADMIN = '50000';
    assert.strictEqual(ledger.getDailyQuotaForTier('admin'), 50000);
    delete process.env.AI_DAILY_TOKEN_LIMIT_ADMIN;

    // Unknown tier: fails closed without arbitrary fallback
    assert.throws(
      () => ledger.getDailyQuotaForTier('enterprise_unapproved'),
      (err: any) => err instanceof AiQuotaExceededError && err.message.includes('Unrecognized subscription tier')
    );
  });

  // --- 7. PROVIDER RESTRICTIONS & CONSUMER BOUNDARIES ---
  console.log('\n--- 7. PROVIDER RESTRICTIONS, NVIDIA TRIAL DEFENSE & CONSUMER BOUNDARIES ---');

  await test('NVIDIA trial endpoint: strict prohibition in production without override', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    const oldEnv = process.env.NODE_ENV;
    (process.env as any).NODE_ENV = 'production';

    const trialAdapter = new NvidiaProviderAdapter({
      apiKey: 'nvapi-test-dummy-key-12345',
      baseUrl: 'https://integrate.api.nvidia.com/v1',
      inputPricePerMillion: 0.5,
      outputPricePerMillion: 1.5,
    });

    // 1. Production + trial endpoint = rejected
    await assert.rejects(
      async () => {
        await trialAdapter.executeChat({
          requestId: 'req_prod_trial_1',
          messages: [{ role: 'user', content: 'test' }],
        });
      },
      (err: any) => err instanceof AiAuthenticationError && err.message.includes('permanently prohibited in production')
    );

    // 2. Production + trial endpoint + former override flag = STILL rejected (no override possible)
    process.env.DOCUNEXA_ALLOW_NVIDIA_TRIAL = 'true';
    await assert.rejects(
      async () => {
        await trialAdapter.executeChat({
          requestId: 'req_prod_trial_2',
          messages: [{ role: 'user', content: 'test' }],
        });
      },
      (err: any) => err instanceof AiAuthenticationError && err.message.includes('permanently prohibited in production')
    );
    delete process.env.DOCUNEXA_ALLOW_NVIDIA_TRIAL;

    // 3. Commercial separately approved endpoint in production is NOT classified as trial
    const commercialAdapter = new NvidiaProviderAdapter({
      apiKey: 'nvapi-commercial-key-12345',
      baseUrl: 'https://enterprise.api.nvidia.com/v1',
      inputPricePerMillion: 0.5,
      outputPricePerMillion: 1.5,
    });
    // This will proceed past the endpoint trial check (it will fail later at network fetch in offline test mode)
    try {
      await commercialAdapter.executeChat({
        requestId: 'req_commercial_prod',
        messages: [{ role: 'user', content: 'test' }],
      });
    } catch (err: any) {
      assert.ok(
        !err.message.includes('permanently prohibited in production'),
        `Commercial endpoint must not trigger trial error: ${err.message}`
      );
    }

    (process.env as any).NODE_ENV = oldEnv;
    delete process.env.DOCUNEXA_AI_ENABLED;
  });

  await test('Unconfigured fallback cannot receive requests (isConfigured === false)', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    const adapter = new SecondaryProviderAdapter({ enabled: false });
    assert.strictEqual(adapter.isConfigured(), false);

    await assert.rejects(
      async () => {
        await adapter.executeChat({
          requestId: 'req_unconf_fb',
          messages: [{ role: 'user', content: 'test' }],
        });
      },
      (err: any) => err instanceof AiProviderUnavailableError
    );

    delete process.env.DOCUNEXA_AI_ENABLED;
  });

  await test('Consumer boundary test: removing all pages in document fails safely', () => {
    const sampleParts: DetectedPart[] = [
      { id: '1', title: 'Unit 1', startPage: 1, endPage: 10, filename: 'u1.pdf', confidence: 'High' },
    ];
    const parsed = parseInstructionLocally('Remove pages 1 to 10', { totalPages: 10, detectedParts: sampleParts })!;
    assert.strictEqual(parsed.mode, 'remove_pages');

    const applied = applyInstructionToParts(parsed, sampleParts, 10, 'Document');
    assert.strictEqual(applied.success, false);
    assert.ok(applied.error?.includes('Cannot remove all pages'));
    assert.strictEqual(applied.parts.length, 1, 'Original parts preserved untouched');
  });

  await test('Consumer boundary test: remove_pages on document without pre-detected parts generates clean retained ranges', () => {
    const parsed = parseInstructionLocally('Remove pages 4, 7, and 11', { totalPages: 20 })!;
    assert.strictEqual(parsed.mode, 'remove_pages');

    const applied = applyInstructionToParts(parsed, [], 20, 'Textbook');
    assert.strictEqual(applied.success, true);
    assert.strictEqual(applied.parts.length, 4);
    assert.strictEqual(applied.parts[0].startPage, 1);
    assert.strictEqual(applied.parts[0].endPage, 3);
    assert.strictEqual(applied.parts[1].startPage, 5);
    assert.strictEqual(applied.parts[1].endPage, 6);
    assert.strictEqual(applied.parts[2].startPage, 8);
    assert.strictEqual(applied.parts[2].endPage, 10);
    assert.strictEqual(applied.parts[3].startPage, 12);
    assert.strictEqual(applied.parts[3].endPage, 20);
  });

  await test('Consumer boundary test: custom mode with missing unit on existing parts reports clear error and preserves parts', () => {
    const sampleParts: DetectedPart[] = [
      { id: '1', title: 'Unit 1: Fundamentals', startPage: 1, endPage: 30, filename: 'u1.pdf', confidence: 'High' },
    ];
    const customProposal: any = {
      success: true,
      mode: 'custom',
      confidence: 90,
      targets: [
        { type: 'unit', unitNumber: 3, label: 'Unit 3' },
        { type: 'range', start: 50, end: 80, label: 'Pages 50–80' },
      ],
      explanation: 'Custom proposal',
    };

    const applied = applyInstructionToParts(customProposal, sampleParts, 100, 'Textbook');
    assert.strictEqual(applied.success, false);
    assert.ok(applied.error?.includes('Requested Unit 3 not found'));
    assert.strictEqual(applied.parts.length, 1, 'Original parts preserved untouched');
  });

  // --- 8. FALLBACK COST RESERVATION & TELEGRAM ROUTING ---
  console.log('\n--- 8. FALLBACK COST RESERVATION & TELEGRAM ROUTING ---');

  await test('Fallback cost: Primary cheaper than secondary, primary success settles primary cost only', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    const ledger = AiUsageLedger.resetInstance();
    ledger.setMonthlySpendCeiling(10.00);
    ledger.setTierQuota('free', 10000);

    const primaryMock = new MockProviderAdapter('Primary Cheap', { mode: 'success' }, { inputPricePerM: 0.5, outputPricePerM: 0.5 });
    const secondaryMock = new MockProviderAdapter('Secondary Expensive', { mode: 'success' }, { inputPricePerM: 2.0, outputPricePerM: 2.0 });

    const gateway = new AiGateway({
      primaryProvider: primaryMock,
      secondaryProvider: secondaryMock,
      usageLedger: ledger,
    });

    const res = await gateway.executeChat({
      requestId: 'req_fallback_primary_success',
      userId: 'user_fb_1',
      planId: 'free',
      messages: [{ role: 'user', content: 'hello' }],
      maxTokens: 1000,
    });

    assert.strictEqual(res.fallbackOccurred, false);
    const summary = ledger.getPlatformMonthlySummary();
    // Primary cost for ~40 tokens at $0.50/M is < $0.001
    assert.ok(summary.totalSpendUsd < 0.001);
    delete process.env.DOCUNEXA_AI_ENABLED;
  });

  await test('Fallback cost: Primary fails transiently, Gateway atomically reserves delta for more expensive secondary', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    const ledger = AiUsageLedger.resetInstance();
    ledger.setMonthlySpendCeiling(10.00);
    ledger.setTierQuota('free', 10000);

    const primaryFailing = new MockProviderAdapter(
      'Primary Failing',
      { mode: 'rate_limit' },
      { inputPricePerM: 0.5, outputPricePerM: 0.5 }
    );
    const secondaryMock = new MockProviderAdapter(
      'Secondary Expensive',
      { mode: 'success' },
      { inputPricePerM: 3.0, outputPricePerM: 3.0 }
    );

    const gateway = new AiGateway({
      primaryProvider: primaryFailing,
      secondaryProvider: secondaryMock,
      usageLedger: ledger,
    });

    const res = await gateway.executeChat({
      requestId: 'req_fallback_delta_reserved',
      userId: 'user_fb_2',
      planId: 'free',
      messages: [{ role: 'user', content: 'hello fallback' }],
      maxTokens: 1000,
    });

    assert.strictEqual(res.fallbackOccurred, true);
    assert.strictEqual(res.providerId, 'mock');
    const summary = ledger.getPlatformMonthlySummary();
    // Settled at secondary price (approx 3x primary price)
    assert.ok(summary.totalSpendUsd > 0);
    delete process.env.DOCUNEXA_AI_ENABLED;
  });

  await test('Fallback cost: Secondary would exceed monthly budget ceiling, Gateway rejects fallback before dispatch', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    const ledger = AiUsageLedger.resetInstance();
    // Set tight budget: $0.001 ceiling. Primary estimated is $0.00025 (fits), Secondary is $0.005 (exceeds)
    ledger.setMonthlySpendCeiling(0.001);
    ledger.setTierQuota('free', 10000);

    const primaryFailing = new MockProviderAdapter(
      'Primary Failing',
      { mode: 'rate_limit' },
      { inputPricePerM: 0.25, outputPricePerM: 0.25 }
    );
    const expensiveSecondary = new MockProviderAdapter(
      'Secondary Expensive',
      { mode: 'success' },
      { inputPricePerM: 5.0, outputPricePerM: 5.0 }
    );

    const gateway = new AiGateway({
      primaryProvider: primaryFailing,
      secondaryProvider: expensiveSecondary,
      usageLedger: ledger,
    });

    await assert.rejects(
      async () => {
        await gateway.executeChat({
          requestId: 'req_fallback_exceeds_budget',
          userId: 'user_fb_3',
          planId: 'free',
          messages: [{ role: 'user', content: 'test budget' }],
          maxTokens: 1000,
        });
      },
      (err: any) => err instanceof AiBudgetExceededError && err.message.includes('budget ceiling')
    );

    // Verify reservation was safely released
    const summary = ledger.getPlatformMonthlySummary();
    assert.strictEqual(summary.totalSpendUsd, 0);
    delete process.env.DOCUNEXA_AI_ENABLED;
  });

  await test('Fallback cost: Secondary pricing missing or invalid rejects failover safely', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    const ledger = AiUsageLedger.resetInstance();
    ledger.setMonthlySpendCeiling(10.00);
    ledger.setTierQuota('free', 10000);

    const primaryFailing = new MockProviderAdapter(
      'Primary Failing',
      { mode: 'rate_limit' },
      { inputPricePerM: 0.5, outputPricePerM: 0.5 }
    );
    // Secondary adapter with missing pricing
    const unpricedSecondary = new SecondaryProviderAdapter({
      enabled: true,
      apiKey: 'test-fallback-key-12345',
      baseUrl: 'https://api.openai.com/v1',
      // inputPricePerMillion and outputPricePerMillion omitted
    });

    const gateway = new AiGateway({
      primaryProvider: primaryFailing,
      secondaryProvider: unpricedSecondary,
      usageLedger: ledger,
    });

    await assert.rejects(
      async () => {
        await gateway.executeChat({
          requestId: 'req_fallback_unpriced',
          userId: 'user_fb_4',
          planId: 'free',
          messages: [{ role: 'user', content: 'test unpriced fallback' }],
          maxTokens: 1000,
        });
      },
      (err: any) => err instanceof AiProviderUnavailableError && err.message.includes('invalid pricing')
    );

    delete process.env.DOCUNEXA_AI_ENABLED;
  });

  await test('Telegram AI: Disabled by default and routes to human support without external API call', async () => {
    // Under Phase 3 Option B, Telegram AI is strictly dormant by default
    assert.strictEqual(isTelegramAiEnabled(), false);

    const result = await askDocuNexaAiSpecialist(123456789, 'How do I cut a PDF?');
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.error, 'TELEGRAM_AI_DISABLED');
    assert.ok(result.text.includes('DocuNexa AI Assistant is currently in maintenance mode'));
    assert.ok(result.text.includes('/tools'));
    assert.ok(result.text.includes('/support'));
    assert.ok(result.suggestedButtons && result.suggestedButtons.length > 0);
  });

  await test('Telegram AI: Rejects binary document content with PRIVACY_VIOLATION', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    process.env.DOCUNEXA_TELEGRAM_AI_ENABLED = 'true';

    const result = await askDocuNexaAiSpecialist(123456789, '%PDF-1.7 raw binary document header');
    assert.strictEqual(result.ok, false);
    assert.strictEqual(result.error, 'PRIVACY_VIOLATION');
    assert.ok(result.text.includes('Binary documents or file content cannot be processed'));

    delete process.env.DOCUNEXA_TELEGRAM_AI_ENABLED;
    delete process.env.DOCUNEXA_AI_ENABLED;
  });

  console.log(`\n================================================================`);
  console.log(`RESULT: ${passed} / ${total} tests passed successfully.`);
  console.log(`================================================================\n`);
}

runGatewayTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
