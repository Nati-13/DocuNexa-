import assert from 'node:assert/strict';
import { isDocumentAiTask, resolveNvidiaModel, DEFAULT_NVIDIA_MODEL } from '../src/lib/ai/modelRouting';
import { parseJsonObjectResponse } from '../src/lib/ai/jsonResponse';
import { NvidiaProviderAdapter } from '../src/lib/ai/providers/nvidiaAdapter';
import { AiGateway } from '../src/lib/ai/gateway';
import { MockProviderAdapter } from '../src/lib/ai/providers/mockAdapter';
import { AiUsageLedger } from '../src/lib/ai/usageLedger';
import { isAiEnabled } from '../src/lib/security/killSwitches';
import { setMockAdminSupabaseClient } from '../src/lib/supabase/server';

const ULTRA_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
const LEGACY_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';

function verifyUltraJsonExtraction(): void {
  const parsed = parseJsonObjectResponse(
    'Final result:\n```json\n{"message":"brace } and escaped quote \\"inside\\"","nested":{"count":2}}\n```'
  );
  assert.deepEqual(parsed, {
    message: 'brace } and escaped quote "inside"',
    nested: { count: 2 },
  });

  assert.deepEqual(
    parseJsonObjectResponse('<think>internal reasoning is excluded</think> Answer: {"ok":true} trailing text'),
    { ok: true }
  );

  assert.throws(() => parseJsonObjectResponse('not JSON'), /valid JSON object/);
  assert.throws(() => parseJsonObjectResponse('[1, 2, 3]'), /valid JSON object/);
  assert.throws(() => parseJsonObjectResponse(''), /empty/);
}

async function verifyPrototypePreviewAndProductionBoundary(): Promise<void> {
  const envKeys = [
    'DOCUNEXA_AI_ENABLED',
    'DOCUNEXA_KILL_SWITCH_AI',
    'NVIDIA_API_KEY',
    'NVIDIA_MODEL',
    'NVIDIA_API_BASE_URL',
    'NVIDIA_ALLOW_PROTOTYPE_ENDPOINT',
    'NVIDIA_PROTOTYPE_ZERO_COST',
    'NVIDIA_PRICE_INPUT_PER_MILLION',
    'NVIDIA_PRICE_OUTPUT_PER_MILLION',
    'NODE_ENV',
    'VERCEL_ENV',
  ];
  const previous: Record<string, string | undefined> = {};
  for (const key of envKeys) previous[key] = process.env[key];

  const originalFetch = globalThis.fetch;
  let capturedBody: Record<string, unknown> | undefined;

  try {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    process.env.NVIDIA_API_KEY = 'synthetic-nvidia-test-key';
    process.env.NVIDIA_MODEL = ULTRA_MODEL;
    process.env.NVIDIA_API_BASE_URL = 'https://integrate.api.nvidia.com/v1';
    process.env.NVIDIA_ALLOW_PROTOTYPE_ENDPOINT = 'true';
    process.env.NVIDIA_PROTOTYPE_ZERO_COST = 'true';
    (process.env as any).NODE_ENV = 'production';
    process.env.VERCEL_ENV = 'preview';
    delete process.env.NVIDIA_PRICE_INPUT_PER_MILLION;
    delete process.env.NVIDIA_PRICE_OUTPUT_PER_MILLION;

    globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = JSON.parse(String(init?.body || '{}')) as Record<string, unknown>;
      return new Response(JSON.stringify({
        choices: [{ message: { role: 'assistant', content: 'Synthetic preview response' } }],
        usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
      }), { status: 200, headers: { 'content-type': 'application/json' } });
    }) as typeof fetch;

    const previewAdapter = new NvidiaProviderAdapter();
    assert.equal(previewAdapter.defaultModel, ULTRA_MODEL);

    await assert.rejects(
      () => previewAdapter.executeChat({
        requestId: 'synthetic-prototype-missing-classification',
        messages: [{ role: 'user', content: 'Unclassified user-provided text.' }],
        metadata: { task: 'document_translation' },
      }),
      /accepts synthetic content only/
    );

    const previewResult = await previewAdapter.executeChat({
      requestId: 'synthetic-preview-model-route',
      messages: [{ role: 'user', content: 'Synthetic fixture only: translate the word chapter.' }],
      // Legacy callers may still carry this hint; the NVIDIA Ultra adapter never sends native JSON mode.
      responseFormat: { type: 'json_object' },
      metadata: { task: 'document_translation', dataClassification: 'synthetic' },
    });

    assert.equal(previewResult.model, ULTRA_MODEL);
    assert.equal(previewResult.usage.estimatedCostUsd, 0);
    assert.equal(capturedBody?.model, ULTRA_MODEL);
    assert.equal(capturedBody?.reasoning_effort, 'medium');
    assert.equal(capturedBody?.response_format, undefined);

    // The support role also uses Ultra; it cannot switch to the retired 3.5 model.
    const supportResult = await previewAdapter.executeChat({
      requestId: 'synthetic-preview-support-role',
      messages: [{ role: 'user', content: 'Synthetic support fixture.' }],
      metadata: { task: 'support_qa', dataClassification: 'synthetic', reasoningEffort: 'none' },
    });
    assert.equal(supportResult.model, ULTRA_MODEL);
    assert.equal(capturedBody?.model, ULTRA_MODEL);
    assert.equal(capturedBody?.reasoning_effort, 'none');
    assert.equal(capturedBody?.response_format, undefined);

    process.env.NVIDIA_MODEL = LEGACY_MODEL;
    await assert.rejects(
      () => previewAdapter.executeChat({
        requestId: 'legacy-env-model-rejection',
        messages: [{ role: 'user', content: 'Synthetic legacy environment configuration test.' }],
        metadata: { dataClassification: 'synthetic' },
      }),
      /NVIDIA_MODEL must be/
    );
    process.env.NVIDIA_MODEL = ULTRA_MODEL;

    await assert.rejects(
      () => previewAdapter.executeChat({
        requestId: 'retired-model-rejection',
        model: LEGACY_MODEL,
        messages: [{ role: 'user', content: 'Synthetic legacy-model rejection test.' }],
        metadata: { task: 'support_qa', dataClassification: 'synthetic' },
      }),
      /Only the configured NVIDIA model/
    );

    process.env.VERCEL_ENV = 'production';
    assert.equal(isAiEnabled(), false, 'Production AI must remain disabled until a durable shared usage ledger and approvals exist, even when the general enable flag is true.');
    await assert.rejects(
      () => previewAdapter.executeChat({
        requestId: 'synthetic-production-block',
        messages: [{ role: 'user', content: 'synthetic only' }],
        metadata: { dataClassification: 'synthetic' },
      }),
      /AI is disabled by policy/
    );
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of envKeys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key]!;
    }
  }
}

async function verifyPersistentSupabaseUsageLedgerPath(): Promise<void> {
  const keys = ['VERCEL_ENV', 'NODE_ENV', 'DOCUNEXA_TEST_ENV', 'AI_DAILY_TOKEN_LIMIT_FREE', 'AI_MONTHLY_SPEND_LIMIT_USD'];
  const previous: Record<string, string | undefined> = {};
  for (const key of keys) previous[key] = process.env[key];
  const calls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const mockAdmin = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      if (name === 'reserve_ai_usage_v2') return { data: { success: true, reservation_id: '11111111-1111-4111-8111-111111111111' }, error: null };
      if (name === 'increase_ai_usage_reservation_v2' || name === 'settle_ai_usage_v2' || name === 'cancel_ai_usage_v2') return { data: { success: true }, error: null };
      if (name === 'get_ai_usage_daily_summary_v2') return { data: { success: true, consumed_tokens: 25, reserved_tokens: 5, total_tokens: 30, quota_limit: 5000, remaining_tokens: 4970 }, error: null };
      if (name === 'get_ai_usage_monthly_summary_v2') return { data: { success: true, spent_usd: 0.25, reserved_usd: 0.05, budget_limit_usd: 5, is_budget_exceeded: false }, error: null };
      return { data: { success: false, error: 'UNKNOWN', message: 'Unexpected RPC' }, error: null };
    },
  };

  try {
    process.env.VERCEL_ENV = 'preview';
    (process.env as any).NODE_ENV = 'production';
    process.env.DOCUNEXA_TEST_ENV = 'true';
    process.env.AI_DAILY_TOKEN_LIMIT_FREE = '5000';
    process.env.AI_MONTHLY_SPEND_LIMIT_USD = '5';
    setMockAdminSupabaseClient(mockAdmin);
    const ledger = AiUsageLedger.resetInstance();
    const reserved = await ledger.reserve({
      userId: 'anonymous:synthetic-actor-hash',
      requestId: 'synthetic-persistent-ledger-test',
      tier: 'free',
      estimatedTokens: 10,
      estimatedCostUsd: 0.01,
      provider: 'nvidia',
      model: ULTRA_MODEL,
    });
    assert.equal(reserved.reservationId, '11111111-1111-4111-8111-111111111111');
    await ledger.increaseReservation(reserved.reservationId, 0.005);
    await ledger.settle(reserved.reservationId, {
      promptTokens: 8, completionTokens: 4, totalTokens: 12, estimatedCostUsd: 0.012,
    }, 'nvidia', ULTRA_MODEL);
    const daily = await ledger.getUserDailySummaryPersistent('anonymous:synthetic-actor-hash', 'free');
    assert.equal(daily.totalTokens, 30);
    assert.equal(daily.remainingTokens, 4970);
    const monthly = await ledger.getPlatformMonthlySummaryPersistent();
    assert.equal(monthly.totalSpendUsd, 0.25);
    assert.equal(monthly.budgetLimitUsd, 5);
    assert.deepEqual(calls.map((call) => call.name), [
      'reserve_ai_usage_v2', 'increase_ai_usage_reservation_v2', 'settle_ai_usage_v2',
      'get_ai_usage_daily_summary_v2', 'get_ai_usage_monthly_summary_v2',
    ]);
    assert.equal(calls[0].args.p_user_id, null);
    assert.equal(calls[0].args.p_actor_id, 'anonymous:synthetic-actor-hash');
    assert.equal(calls[2].args.p_provider, 'nvidia');
    assert.equal(calls[2].args.p_model, ULTRA_MODEL);
  } finally {
    setMockAdminSupabaseClient(null);
    for (const key of keys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key]!;
    }
  }
}

async function verifyEveryGatewayTaskUsesOneModelAndFallbackRemainsProviderSpecific(): Promise<void> {
  const previous = {
    DOCUNEXA_AI_ENABLED: process.env.DOCUNEXA_AI_ENABLED,
    DOCUNEXA_KILL_SWITCH_AI: process.env.DOCUNEXA_KILL_SWITCH_AI,
    NVIDIA_MODEL: process.env.NVIDIA_MODEL,
  };

  try {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    process.env.NVIDIA_MODEL = ULTRA_MODEL;

    const ledger = AiUsageLedger.resetInstance();
    ledger.setMonthlySpendCeiling(100);
    ledger.setTierQuota('free', 50000);

    const primary = new MockProviderAdapter('Synthetic Primary', { mode: 'success' });
    const secondary = new MockProviderAdapter('Synthetic Fallback', { mode: 'success' });
    const gateway = new AiGateway({
      primaryProvider: primary,
      secondaryProvider: secondary,
      usageLedger: ledger,
    });

    const tasks = [
      'support_qa',
      'tool_instruction_parser',
      'tool_planning',
      'document_chat',
      'document_translation',
      'document_summarization',
    ];

    for (const task of tasks) {
      await gateway.executeChat({
        requestId: `single-model-${task}`,
        planId: 'free',
        messages: [{ role: 'user', content: 'Synthetic fixture only.' }],
        metadata: { task },
      });
    }

    assert.deepEqual(
      primary.requestsReceived.map((request) => request.model),
      tasks.map(() => ULTRA_MODEL),
      'Every task must use the same configured primary-provider model.'
    );

    const failingPrimary = new MockProviderAdapter('Failing Primary', { mode: 'server_error' });
    const fallback = new MockProviderAdapter('Synthetic Secondary', { mode: 'success' });
    const fallbackGateway = new AiGateway({
      primaryProvider: failingPrimary,
      secondaryProvider: fallback,
      usageLedger: ledger,
    });

    await fallbackGateway.executeChat({
      requestId: 'single-model-provider-fallback',
      planId: 'free',
      messages: [{ role: 'user', content: 'Synthetic fixture for fallback.' }],
      metadata: { task: 'document_chat' },
    });

    assert.equal(
      fallback.requestsReceived[0]?.model,
      fallback.defaultModel,
      'Fallback must use the secondary provider model, not an NVIDIA model identifier.'
    );
  } finally {
    if (previous.DOCUNEXA_AI_ENABLED === undefined) delete process.env.DOCUNEXA_AI_ENABLED;
    else process.env.DOCUNEXA_AI_ENABLED = previous.DOCUNEXA_AI_ENABLED;
    if (previous.DOCUNEXA_KILL_SWITCH_AI === undefined) delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    else process.env.DOCUNEXA_KILL_SWITCH_AI = previous.DOCUNEXA_KILL_SWITCH_AI;
    if (previous.NVIDIA_MODEL === undefined) delete process.env.NVIDIA_MODEL;
    else process.env.NVIDIA_MODEL = previous.NVIDIA_MODEL;
    AiUsageLedger.resetInstance();
  }
}

async function runModelRoutingTests(): Promise<void> {
  const original = process.env.NVIDIA_MODEL;

  try {
    process.env.NVIDIA_MODEL = LEGACY_MODEL;
    assert.throws(
      () => resolveNvidiaModel('support_qa'),
      /NVIDIA_MODEL is configured as/
    );

    process.env.NVIDIA_MODEL = ULTRA_MODEL;

    assert.equal(isDocumentAiTask('document_translation'), true);
    assert.equal(isDocumentAiTask('document_chat'), true);
    assert.equal(isDocumentAiTask('support_qa'), false);
    assert.equal(isDocumentAiTask('tool_instruction_parser'), false);
    assert.equal(isDocumentAiTask('tool_planning'), false);

    const tasks = [
      'document_translation',
      'document_chat',
      'document_summarization',
      'document_rewriting',
      'document_assistance',
      'support_qa',
      'tool_instruction_parser',
      'tool_planning',
    ];
    for (const task of tasks) {
      assert.equal(resolveNvidiaModel(task), ULTRA_MODEL, `${task} must use Nemotron 3 Ultra.`);
    }

    assert.equal(resolveNvidiaModel('support_qa', ULTRA_MODEL), ULTRA_MODEL);
    assert.throws(
      () => resolveNvidiaModel('support_qa', LEGACY_MODEL),
      /per-request model overrides are disabled/
    );

    // The document-specific environment variable is no longer read or required.
    delete process.env.NVIDIA_MODEL;
    assert.equal(resolveNvidiaModel('document_translation'), DEFAULT_NVIDIA_MODEL);
  } finally {
    if (original === undefined) delete process.env.NVIDIA_MODEL;
    else process.env.NVIDIA_MODEL = original;
  }

  verifyUltraJsonExtraction();
  await verifyPrototypePreviewAndProductionBoundary();
  await verifyPersistentSupabaseUsageLedgerPath();
  await verifyEveryGatewayTaskUsesOneModelAndFallbackRemainsProviderSpecific();
  console.log('AI single-model routing tests passed.');
}

runModelRoutingTests().catch((error) => {
  console.error('AI single-model routing tests failed:', error);
  process.exitCode = 1;
});
