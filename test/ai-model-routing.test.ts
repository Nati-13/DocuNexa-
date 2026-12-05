import assert from 'node:assert/strict';
import { isDocumentAiTask, resolveNvidiaModel } from '../src/lib/ai/modelRouting';
import { NvidiaProviderAdapter } from '../src/lib/ai/providers/nvidiaAdapter';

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

console.log('AI model routing tests passed.');

async function verifyPrototypePreviewAndProductionBoundary(): Promise<void> {
  const envKeys = [
    'DOCUNEXA_AI_ENABLED',
    'NVIDIA_API_KEY',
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
    process.env.NODE_ENV = 'production';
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
    const previewResult = await previewAdapter.executeChat({
      requestId: 'synthetic-preview-model-route',
      model: 'nvidia/nemotron-3-ultra-550b-a55b',
      messages: [{ role: 'user', content: 'Synthetic fixture only: translate hello.' }],
      metadata: { task: 'document_translation' },
    });

    assert.equal(previewResult.model, 'nvidia/nemotron-3-ultra-550b-a55b');
    assert.equal(previewResult.usage.estimatedCostUsd, 0);
    assert.equal(capturedBody?.model, 'nvidia/nemotron-3-ultra-550b-a55b');
    assert.equal(capturedBody?.reasoning_effort, 'high');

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

await verifyPrototypePreviewAndProductionBoundary();
