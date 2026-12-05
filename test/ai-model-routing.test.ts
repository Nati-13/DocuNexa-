import assert from 'node:assert/strict';
import { isDocumentAiTask, resolveNvidiaModel } from '../src/lib/ai/modelRouting';
import { NvidiaProviderAdapter } from '../src/lib/ai/providers/nvidiaAdapter';
import { AiGateway } from '../src/lib/ai/gateway';
import { MockProviderAdapter } from '../src/lib/ai/providers/mockAdapter';
import { AiUsageLedger } from '../src/lib/ai/usageLedger';

async function verifyPrototypePreviewAndProductionBoundary(): Promise<void> {
  const envKeys = [
    'DOCUNEXA_AI_ENABLED',
    'NVIDIA_API_KEY',
    'NVIDIA_MODEL',
    'NVIDIA_API_BASE_URL',
    'NVIDIA_DOCUMENT_MODEL',
    'NVIDIA_ALLOW_PROTOTYPE_ENDPOINT',
    'NVIDIA_PROTOTYPE_ZERO_COST',
    'NVIDIA_DOCUMENT_PRICE_INPUT_PER_MILLION',
    'NVIDIA_DOCUMENT_PRICE_OUTPUT_PER_MILLION',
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
    process.env.NVIDIA_API_KEY = 'synthetic-nvidia-test-key';
    process.env.NVIDIA_API_BASE_URL = 'https://integrate.api.nvidia.com/v1';
    process.env.NVIDIA_DOCUMENT_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';
    process.env.NVIDIA_ALLOW_PROTOTYPE_ENDPOINT = 'true';
    process.env.NVIDIA_PROTOTYPE_ZERO_COST = 'true';
    (process.env as any).NODE_ENV = 'production';
    process.env.VERCEL_ENV = 'preview';
    delete process.env.NVIDIA_DOCUMENT_PRICE_INPUT_PER_MILLION;
    delete process.env.NVIDIA_DOCUMENT_PRICE_OUTPUT_PER_MILLION;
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
    await assert.rejects(
      () => previewAdapter.executeChat({
        requestId: 'synthetic-prototype-missing-classification',
        model: 'nvidia/nemotron-3-ultra-550b-a55b',
        messages: [{ role: 'user', content: 'Document text not explicitly marked synthetic.' }],
        metadata: { task: 'document_translation' },
      }),
      /accepts synthetic content only/
    );

    const previewResult = await previewAdapter.executeChat({
      requestId: 'synthetic-preview-model-route',
      model: 'nvidia/nemotron-3-ultra-550b-a55b',
      messages: [{ role: 'user', content: 'Synthetic fixture only: translate hello.' }],
      responseFormat: { type: 'json_object' },
      metadata: { task: 'document_translation', dataClassification: 'synthetic' },
    });

    assert.equal(previewResult.model, 'nvidia/nemotron-3-ultra-550b-a55b');
    assert.equal(previewResult.usage.estimatedCostUsd, 0);
    assert.equal(capturedBody?.model, 'nvidia/nemotron-3-ultra-550b-a55b');
    assert.equal(capturedBody?.reasoning_effort, 'medium');
    assert.equal(capturedBody?.response_format, undefined, 'Ultra must not receive unsupported native JSON mode.');

    // The synthetic-data restriction also applies to non-document tasks.
    await assert.rejects(
      () => previewAdapter.executeChat({
        requestId: 'synthetic-prototype-support-unclassified',
        model: 'nvidia/nemotron-3.5-lightning-30b-a3b',
        messages: [{ role: 'user', content: 'A support question without classification.' }],
        metadata: { task: 'support_qa' },
      }),
      /accepts synthetic content only/
    );

    // Nemotron 3.5 retains native JSON response mode for structured planning tasks.
    process.env.NVIDIA_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
    const standardResult = await previewAdapter.executeChat({
      requestId: 'synthetic-preview-standard-model',
      model: 'nvidia/nemotron-3.5-lightning-30b-a3b',
      messages: [{ role: 'user', content: 'Synthetic support fixture.' }],
      responseFormat: { type: 'json_object' },
      metadata: { task: 'support_qa', dataClassification: 'synthetic' },
    });
    assert.equal(standardResult.model, 'nvidia/nemotron-3.5-lightning-30b-a3b');
    assert.deepEqual(capturedBody?.response_format, { type: 'json_object' });
    assert.equal(capturedBody?.reasoning_effort, undefined);

    process.env.VERCEL_ENV = 'production';
    await assert.rejects(
      () => previewAdapter.executeChat({
        requestId: 'synthetic-production-block',
        messages: [{ role: 'user', content: 'synthetic only' }],
      }),
      /permanently prohibited in production/
    );
  } finally {
    globalThis.fetch = originalFetch;
    for (const key of envKeys) {
      if (previous[key] === undefined) delete process.env[key];
      else process.env[key] = previous[key]!;
    }
  }
}

async function verifyGatewayUsesTaskRoutingAndProviderSpecificFallback(): Promise<void> {
  const previous = {
    DOCUNEXA_AI_ENABLED: process.env.DOCUNEXA_AI_ENABLED,
    DOCUNEXA_KILL_SWITCH_AI: process.env.DOCUNEXA_KILL_SWITCH_AI,
    NVIDIA_DOCUMENT_MODEL: process.env.NVIDIA_DOCUMENT_MODEL,
  };

  try {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    process.env.NVIDIA_DOCUMENT_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';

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

    await gateway.executeChat({
      requestId: 'model-route-document-task',
      planId: 'free',
      messages: [{ role: 'user', content: 'Synthetic document fixture only.' }],
      metadata: { task: 'document_chat' },
    });

    assert.equal(
      primary.requestsReceived[0]?.model,
      'nvidia/nemotron-3-ultra-550b-a55b',
      'Document task must use the configured Ultra model.'
    );

    const failingPrimary = new MockProviderAdapter('Failing Primary', { mode: 'server_error' });
    const fallback = new MockProviderAdapter('Synthetic Secondary', { mode: 'success' });
    const fallbackGateway = new AiGateway({
      primaryProvider: failingPrimary,
      secondaryProvider: fallback,
      usageLedger: ledger,
    });

    await fallbackGateway.executeChat({
      requestId: 'model-route-fallback-task',
      planId: 'free',
      messages: [{ role: 'user', content: 'Synthetic fixture for fallback.' }],
      metadata: { task: 'document_chat' },
    });

    assert.equal(
      fallback.requestsReceived[0]?.model,
      fallback.defaultModel,
      'Fallback must use the secondary provider model, not the NVIDIA model identifier.'
    );
  } finally {
    if (previous.DOCUNEXA_AI_ENABLED === undefined) delete process.env.DOCUNEXA_AI_ENABLED;
    else process.env.DOCUNEXA_AI_ENABLED = previous.DOCUNEXA_AI_ENABLED;
    if (previous.DOCUNEXA_KILL_SWITCH_AI === undefined) delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    else process.env.DOCUNEXA_KILL_SWITCH_AI = previous.DOCUNEXA_KILL_SWITCH_AI;
    if (previous.NVIDIA_DOCUMENT_MODEL === undefined) delete process.env.NVIDIA_DOCUMENT_MODEL;
    else process.env.NVIDIA_DOCUMENT_MODEL = previous.NVIDIA_DOCUMENT_MODEL;
    AiUsageLedger.resetInstance();
  }
}

async function runModelRoutingTests(): Promise<void> {
  const original = {
    NVIDIA_MODEL: process.env.NVIDIA_MODEL,
    NVIDIA_DOCUMENT_MODEL: process.env.NVIDIA_DOCUMENT_MODEL,
  };

  try {
    process.env.NVIDIA_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
    process.env.NVIDIA_DOCUMENT_MODEL = 'nvidia/nemotron-3-ultra-550b-a55b';

    assert.equal(isDocumentAiTask('document_translation'), true);
    assert.equal(isDocumentAiTask('document_chat'), true);
    assert.equal(isDocumentAiTask('support_qa'), false);
    assert.equal(isDocumentAiTask('tool_instruction_parser'), false);
    assert.equal(isDocumentAiTask('tool_planning'), false);

    assert.equal(
      resolveNvidiaModel('document_translation'),
      'nvidia/nemotron-3-ultra-550b-a55b'
    );
    assert.equal(
      resolveNvidiaModel('document_chat'),
      'nvidia/nemotron-3-ultra-550b-a55b'
    );
    assert.equal(
      resolveNvidiaModel('support_qa'),
      'nvidia/nemotron-3.5-lightning-30b-a3b'
    );
    assert.equal(
      resolveNvidiaModel('tool_instruction_parser'),
      'nvidia/nemotron-3.5-lightning-30b-a3b'
    );
    assert.equal(
      resolveNvidiaModel('tool_planning'),
      'nvidia/nemotron-3.5-lightning-30b-a3b'
    );
    assert.equal(
      resolveNvidiaModel('document_translation', 'nvidia/custom-approved-model'),
      'nvidia/custom-approved-model'
    );

    delete process.env.NVIDIA_DOCUMENT_MODEL;
    assert.throws(
      () => resolveNvidiaModel('document_translation'),
      /NVIDIA_DOCUMENT_MODEL is not configured/
    );
  } finally {
    if (original.NVIDIA_MODEL === undefined) delete process.env.NVIDIA_MODEL;
    else process.env.NVIDIA_MODEL = original.NVIDIA_MODEL;
    if (original.NVIDIA_DOCUMENT_MODEL === undefined) delete process.env.NVIDIA_DOCUMENT_MODEL;
    else process.env.NVIDIA_DOCUMENT_MODEL = original.NVIDIA_DOCUMENT_MODEL;
  }

  await verifyPrototypePreviewAndProductionBoundary();
  await verifyGatewayUsesTaskRoutingAndProviderSpecificFallback();
  console.log('AI model routing tests passed.');
}

runModelRoutingTests().catch((error) => {
  console.error('AI model routing tests failed:', error);
  process.exitCode = 1;
});
