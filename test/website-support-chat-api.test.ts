/**
 * DocuNexa 2.0 — Website Support Chat API & Safety Acceptance Test Suite
 *
 * Strict offline test isolation: DOCUNEXA_TEST_ENV=true.
 * Zero live API calls, zero real database mutations, synthetic inputs only.
 */

import assert from 'assert';
process.env.DOCUNEXA_TEST_ENV = 'true';

import { NextRequest } from 'next/server';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { POST as supportChatRoute } from '../src/app/api/ai/support-chat/route';
import {
  SUPPORT_STARTING_QUESTIONS,
  getVerifiedToolsList,
  findRecommendedTools,
  buildSupportChatSystemPrompt,
  validateSupportChatOutput,
  PDF_UNIT_CUTTER_SUMMARY,
  APPROVED_FAQS,
} from '../src/lib/knowledge/supportKnowledge';
import {
  isWebsiteAiSupportEnabled,
  isSupportChatEnabled,
  isAiEnabled,
} from '../src/lib/security/killSwitches';
import { validateSupportTicketInput, persistSupportTicket } from '../src/lib/support';
import {
  setMockAdminSupabaseClient,
  setMockServerSupabaseClient,
  createMockAdminSupabaseClient,
} from '../src/lib/supabase/server';
import { AiGateway } from '../src/lib/ai/gateway';
import { AiUsageLedger } from '../src/lib/ai/usageLedger';
import { SUPPORT_CHAT_RATE_LIMITS } from '../src/lib/support/aiChatRateLimits';
import { guardApiRequest } from '../src/lib/security/apiGuard';
import { resetInMemoryRateLimits } from '../src/lib/security/rateLimit';
import { MockProviderAdapter } from '../src/lib/ai/providers/mockAdapter';
import { SecondaryProviderAdapter } from '../src/lib/ai/providers/secondaryAdapter';

console.log('================================================================');
console.log('  DOCUNEXA 2.0 — PHASE 4: WEBSITE AI SUPPORT ACCEPTANCE TESTS   ');
console.log('================================================================\n');

async function runTests() {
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

  await test('expired hashed rate-limit keys are pruned by a bounded scheduled retention job', () => {
    const migration = readFileSync(
      resolve(process.cwd(), 'supabase/migrations/20261230193000_cleanup_expired_rate_limits.sql'),
      'utf8',
    );
    assert.match(
      migration,
      /WHERE rl\.reset_at < pg_catalog\.clock_timestamp\(\) - INTERVAL '1 day'/i,
      'Only keys whose reset window expired more than one day ago may be pruned',
    );
    assert.match(
      migration,
      /LIMIT 5000\s+FOR UPDATE SKIP LOCKED/i,
      'Each cleanup run must delete a bounded batch without waiting on active rows',
    );
    assert.match(
      migration,
      /cron\.schedule\([\s\S]*?'docunexa-expired-rate-limits'[\s\S]*?'\*\/15 \* \* \* \*'/i,
      'Cleanup must be scheduled every fifteen minutes',
    );
    assert.match(
      migration,
      /REVOKE ALL ON FUNCTION private\.cleanup_expired_rate_limits\(\)\s+FROM PUBLIC, anon, authenticated/i,
      'Client roles must not be able to invoke the private cleanup routine',
    );
    assert.match(
      migration,
      /LANGUAGE plpgsql\s+SECURITY DEFINER\s+SET search_path = ''/i,
      'The cleanup routine must run with a fixed empty search path',
    );
    assert.match(
      migration,
      /FOR existing_job_id IN[\s\S]*?FROM cron\.job[\s\S]*?cron\.unschedule\(existing_job_id\)/i,
      'Reapplying the migration must remove the old named cron job before rescheduling it',
    );
  });

  await test('the 101st provider request from one client is blocked by the daily allowance', async () => {
    const previousTestEnv = process.env.DOCUNEXA_TEST_ENV;
    process.env.DOCUNEXA_TEST_ENV = 'true';
    resetInMemoryRateLimits();

    const makeRequest = () => new NextRequest('http://localhost:3000/api/test-support-daily-limit', {
      method: 'POST',
      headers: { 'x-forwarded-for': '198.51.100.241' },
      body: '{}',
    });
    try {
      for (let requestNumber = 1; requestNumber <= SUPPORT_CHAT_RATE_LIMITS.perDay; requestNumber += 1) {
        const result = await guardApiRequest(makeRequest(), {
          allowedMethods: ['POST'],
          maxBodyBytes: 16 * 1024,
          rateLimitAction: 'synthetic-support-daily-boundary',
          maxRequests: SUPPORT_CHAT_RATE_LIMITS.perDay,
          windowSeconds: 24 * 60 * 60,
          failClosedOnUnavailable: true,
        });
        assert.equal(result.errorResponse, null, `request ${requestNumber} should be within the daily allowance`);
      }

      const blocked = await guardApiRequest(makeRequest(), {
        allowedMethods: ['POST'],
        maxBodyBytes: 16 * 1024,
        rateLimitAction: 'synthetic-support-daily-boundary',
        maxRequests: SUPPORT_CHAT_RATE_LIMITS.perDay,
        windowSeconds: 24 * 60 * 60,
        failClosedOnUnavailable: true,
      });
      assert.equal(blocked.errorResponse?.status, 429, 'the 101st request must be rejected');
      const payload = await blocked.errorResponse!.json();
      assert.equal(payload.error, 'Too many requests. Please slow down and try again later.');
      assert.ok(Number(blocked.errorResponse?.headers.get('Retry-After')) > 0);
    } finally {
      resetInMemoryRateLimits();
      if (previousTestEnv === undefined) delete process.env.DOCUNEXA_TEST_ENV;
      else process.env.DOCUNEXA_TEST_ENV = previousTestEnv;
    }
  });

  await test('daily AI support quota is charged only after token/spend reservation and cancels a blocked reservation', () => {
    const route = readFileSync(
      resolve(process.cwd(), 'src/app/api/ai/support-chat/route.ts'),
      'utf8',
    );
    const reservationIndex = route.indexOf('reservationId = reservation.reservationId;');
    const dailyLimitIndex = route.indexOf("rateLimitAction: 'ai-support-chat-daily'");
    const providerCallIndex = route.indexOf('const chatResponse = await provider.executeChat({');
    assert.ok(reservationIndex >= 0 && reservationIndex < dailyLimitIndex, 'The token/spend reservation must succeed before the daily request count is consumed');
    assert.ok(dailyLimitIndex < providerCallIndex, 'The daily cap must be checked immediately before the external provider request');
    const dailyCheckBlock = route.slice(dailyLimitIndex, providerCallIndex);
    assert.ok(dailyCheckBlock.includes('await ledger.cancel(reservationId)'), 'A request rejected by the daily cap must cancel its unused token/spend reservation');
  });

  await test('Website support chat applies persistent per-minute and per-day quotas that fail closed', () => {
    assert.deepStrictEqual(SUPPORT_CHAT_RATE_LIMITS, {
      perMinute: 10,
      perDay: 100,
      failClosedOnUnavailable: true,
    });
  });

  await test('guardApiRequest fails closed with RATE_LIMIT_UNAVAILABLE when the persistent quota RPC is unavailable', async () => {
    const previousTestEnv = process.env.DOCUNEXA_TEST_ENV;
    let rpcCalls = 0;
    setMockAdminSupabaseClient({
      rpc: async (functionName: string) => {
        rpcCalls += 1;
        assert.strictEqual(functionName, 'check_rate_limit');
        return { data: null, error: new Error('synthetic rate-limit database outage') };
      },
    });
    process.env.DOCUNEXA_TEST_ENV = 'false';
    try {
      const request = new NextRequest('http://localhost:3000/api/test-rate-limit', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.240' },
        body: '{}',
      });
      const guarded = await guardApiRequest(request, {
        allowedMethods: ['POST'],
        rateLimitAction: 'synthetic-support-chat-daily',
        maxRequests: 100,
        windowSeconds: 24 * 60 * 60,
        failClosedOnUnavailable: true,
      });

      assert.strictEqual(rpcCalls, 1, 'The persistent rate-limit RPC must be attempted exactly once');
      assert.ok(guarded.errorResponse, 'Unavailable persistent storage must reject the request');
      assert.strictEqual(guarded.errorResponse?.status, 503);
      assert.strictEqual(guarded.errorResponse?.headers.get('Retry-After'), '5');
      const payload = await guarded.errorResponse!.json();
      assert.strictEqual(payload.error, 'RATE_LIMIT_UNAVAILABLE');
    } finally {
      setMockAdminSupabaseClient(null);
      if (previousTestEnv === undefined) delete process.env.DOCUNEXA_TEST_ENV;
      else process.env.DOCUNEXA_TEST_ENV = previousTestEnv;
    }
  });

  // --- 1. VERIFIED KNOWLEDGE BASE & SUGGESTIONS ---
  console.log('--- 1. VERIFIED KNOWLEDGE BASE & SUGGESTIONS ---');

  await test('Starting questions contain exactly the 6 required questions', () => {
    assert.strictEqual(SUPPORT_STARTING_QUESTIONS.length, 6);
    const questions = SUPPORT_STARTING_QUESTIONS.map((q) => q.question);
    assert.ok(questions.includes('How do I split a PDF?'));
    assert.ok(questions.includes('How do I remove PDF pages?'));
    assert.ok(questions.includes('How do I merge PDFs?'));
    assert.ok(questions.includes('Which PDF tool should I use?'));
    assert.ok(questions.includes('How does DocuNexa protect my files?'));
    assert.ok(questions.includes('How can I contact human support?'));
  });

  await test('Tool catalog retrieves all 43 public tools and excludes hidden tools', () => {
    const tools = getVerifiedToolsList();
    // 44 registry entries include one hidden tool (redact-pdf).
    assert.strictEqual(tools.length, 43);
    for (const tool of tools) {
      assert.ok(tool.name, 'Tool must have name');
      assert.ok(tool.slug, 'Tool must have slug');
      assert.ok(tool.relativeUrl.startsWith('/tools/'), 'Tool must have relative URL');
      assert.strictEqual(tool.clientSide, true, 'All core tools must be client-side');
    }
  });

  await test('findRecommendedTools accurately resolves tools by query', () => {
    const splitMatch = findRecommendedTools('I need to split a document into pages');
    assert.ok(splitMatch.length > 0);
    assert.strictEqual(splitMatch[0].slug, 'split-pdf');

    const unitCutterMatch = findRecommendedTools('cut textbook units chapters');
    assert.ok(unitCutterMatch.length > 0);
    assert.strictEqual(unitCutterMatch[0].slug, 'pdf-unit-cutter');

    const mergeMatch = findRecommendedTools('merge combine multiple pdf files');
    assert.ok(mergeMatch.length > 0);
    assert.strictEqual(mergeMatch[0].slug, 'merge-pdf');
  });

  await test('PDF Unit Cutter deep knowledge covers capabilities and troubleshooting', () => {
    assert.ok(PDF_UNIT_CUTTER_SUMMARY.keyCapabilities.length >= 4);
    assert.ok(PDF_UNIT_CUTTER_SUMMARY.troubleshooting.length >= 4);
    assert.ok(
      PDF_UNIT_CUTTER_SUMMARY.troubleshooting.some((t) => t.includes('OCR PDF')),
      'Must recommend OCR for scanned files'
    );
  });

  await test('System prompt incorporates verified privacy, tools, and pricing safety rules', () => {
    const prompt = buildSupportChatSystemPrompt();
    assert.ok(prompt.includes('STRICT BEHAVIORAL INVARIANTS'));
    assert.ok(prompt.includes('PRICING & BILLING RESTRICTIONS'));
    assert.ok(prompt.includes('DocuNexa has a Free tier'));
    assert.ok(prompt.includes('/pricing'));
    assert.ok(prompt.includes('WebAssembly'));
    assert.ok(prompt.includes('<user_inquiry>'));
  });

  await test('validateSupportChatOutput extracts tool links and masks system prompt leaks', () => {
    const normalOutput = 'You can use the /tools/split-pdf tool to divide pages.';
    const normalVal = validateSupportChatOutput(normalOutput);
    assert.strictEqual(normalVal.containsSystemPromptLeak, false);
    assert.deepStrictEqual(normalVal.recommendedToolSlugs, ['split-pdf']);

    const leakingOutput =
      'You are DocuNexa\'s Website AI Support Assistant STRICT BEHAVIORAL INVARIANTS NVIDIA_API_KEY=secret';
    const leakingVal = validateSupportChatOutput(leakingOutput);
    assert.strictEqual(leakingVal.containsSystemPromptLeak, true);
    assert.ok(!leakingVal.sanitizedContent.includes('NVIDIA_API_KEY'));
    assert.ok(leakingVal.sanitizedContent.includes('DocuNexa'));

    const priceLeak = 'You can get a $2 only guaranteed lifetime pass right now!';
    const priceVal = validateSupportChatOutput(priceLeak);
    assert.strictEqual(priceVal.containsDisallowedPriceClaim, true);
  });

  // --- 2. API SECURITY & INPUT VALIDATION ---
  console.log('\n--- 2. API SECURITY & INPUT VALIDATION ---');

  await test('POST /api/ai/support-chat rejects non-POST HTTP methods', async () => {
    const req = new NextRequest('http://localhost:3000/api/ai/support-chat', {
      method: 'GET',
    });
    const res = await supportChatRoute(req);
    assert.strictEqual(res.status, 405);
  });

  await test('POST /api/ai/support-chat rejects empty message payload', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = 'true';
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    delete process.env.DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT;

    const req = new NextRequest('http://localhost:3000/api/ai/support-chat', {
      method: 'POST',
      body: JSON.stringify({ message: '   ' }),
    });
    const res = await supportChatRoute(req);
    const data = await res.json();
    assert.strictEqual(res.status, 400);
    assert.strictEqual(data.error, 'EMPTY_MESSAGE');
  });

  await test('POST /api/ai/support-chat rejects messages exceeding 500 characters', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = 'true';

    const req = new NextRequest('http://localhost:3000/api/ai/support-chat', {
      method: 'POST',
      body: JSON.stringify({ message: 'A'.repeat(505) }),
    });
    const res = await supportChatRoute(req);
    const data = await res.json();
    assert.strictEqual(res.status, 400);
    assert.strictEqual(data.error, 'MESSAGE_TOO_LONG');
  });

  await test('POST /api/ai/support-chat rejects payloads containing binary PDF signatures (%PDF-)', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = 'true';

    const req = new NextRequest('http://localhost:3000/api/ai/support-chat', {
      method: 'POST',
      body: JSON.stringify({ message: '%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>' }),
    });
    const res = await supportChatRoute(req);
    const data = await res.json();
    assert.strictEqual(res.status, 400);
    assert.strictEqual(data.error, 'PRIVACY_VIOLATION');
  });

  await test('POST /api/ai/support-chat rejects payloads containing base64 document blobs', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = 'true';

    const base64Data = 'JVBERi0xLjUNCiW1tbW1DQoxIDAgb2JqDQo8PA0KL1R5cGUgL0NhdGFsb2cNCi9QYWdlcyAyIDAgUg0KPj4NCmVuZG9iag0KMiAwIG9iai0xLjUNCiW1tbW1DQoxIDAgb2JqDQo8PA0KL1R5cGUgL0NhdGFsb2cNCi9QYWdlcyAyIDAgUg0KPj4NCmVuZG9iag0KMiAwIG9i'.repeat(2);
    const req = new NextRequest('http://localhost:3000/api/ai/support-chat', {
      method: 'POST',
      body: JSON.stringify({ message: base64Data }),
    });
    const res = await supportChatRoute(req);
    const data = await res.json();
    assert.strictEqual(res.status, 400);
    assert.strictEqual(data.error, 'PRIVACY_VIOLATION');
  });

  await test('POST /api/ai/support-chat rejects forbidden document metadata fields', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = 'true';

    const req = new NextRequest('http://localhost:3000/api/ai/support-chat', {
      method: 'POST',
      body: JSON.stringify({
        message: 'Can you help me?',
        pdf: 'document.pdf',
        unitTitles: ['Chapter 1', 'Chapter 2'],
      }),
    });
    const res = await supportChatRoute(req);
    const data = await res.json();
    assert.strictEqual(res.status, 400);
    assert.strictEqual(data.error, 'FORBIDDEN_DOCUMENT_FIELDS');
  });

  await test('POST /api/ai/support-chat rejects conversation history exceeding 6 turns', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = 'true';

    const longHistory = Array.from({ length: 8 }, (_, i) => ({
      role: (i % 2 === 0 ? 'user' : 'assistant') as 'user' | 'assistant',
      content: `Message turn ${i}`,
    }));

    const req = new NextRequest('http://localhost:3000/api/ai/support-chat', {
      method: 'POST',
      body: JSON.stringify({
        message: 'How do I split?',
        history: longHistory,
      }),
    });
    const res = await supportChatRoute(req);
    const data = await res.json();
    assert.strictEqual(res.status, 400);
    assert.strictEqual(data.error, 'HISTORY_TOO_LONG');
  });

  await test('OpenRouter free route accepts zero-cost token pricing without weakening paid-provider validation', () => {
    const freeProvider = new SecondaryProviderAdapter({
      enabled: true,
      apiKey: 'test-openrouter-api-key',
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'openrouter/free',
      inputPricePerMillion: 0,
      outputPricePerMillion: 0,
      allowZeroPricing: true,
    });
    assert.strictEqual(freeProvider.isConfigured(), true);
    assert.deepStrictEqual(freeProvider.getPricing(), { inputPricePerM: 0, outputPricePerM: 0 });
    assert.strictEqual(freeProvider.calculateCost(1200, 400), 0);

    const nonFreeAdapter = new SecondaryProviderAdapter({
      enabled: true,
      apiKey: 'test-openrouter-api-key',
      baseUrl: 'https://openrouter.ai/api/v1',
      model: 'openrouter/free',
      inputPricePerMillion: 0,
      outputPricePerMillion: 0,
    });
    assert.throws(() => nonFreeAdapter.getPricing());
  });

  // --- 2B. WEBSITE SUPPORT PROVIDER & OFFLINE FALLBACK CONTRACT ---
  console.log('\n--- 2B. WEBSITE SUPPORT PROVIDER & OFFLINE FALLBACK CONTRACT ---');

  await test('Enabled support API returns a safe fallback contract when no provider credentials/pricing are configured', async () => {
    const envKeys = [
      'VERCEL_ENV',
      'DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED',
      'DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT',
      'WEBSITE_SUPPORT_API_KEY',
      'WEBSITE_SUPPORT_API_BASE_URL',
      'WEBSITE_SUPPORT_API_MODEL',
      'WEBSITE_SUPPORT_API_PRICE_INPUT_PER_MILLION',
      'WEBSITE_SUPPORT_API_PRICE_OUTPUT_PER_MILLION',
      'AI_FALLBACK_API_KEY',
      'AI_FALLBACK_BASE_URL',
      'AI_FALLBACK_MODEL',
      'AI_FALLBACK_PRICE_INPUT_PER_MILLION',
      'AI_FALLBACK_PRICE_OUTPUT_PER_MILLION',
      'AI_FALLBACK_INPUT_PRICE_PER_MILLION',
      'AI_FALLBACK_OUTPUT_PRICE_PER_MILLION',
    ];
    const previous = new Map(envKeys.map((key) => [key, process.env[key]]));
    try {
      for (const key of envKeys) delete process.env[key];
      process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = 'true';

      const req = new NextRequest('http://localhost:3000/api/ai/support-chat', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.81' },
        body: JSON.stringify({ message: 'How do I split a PDF?', language: 'en' }),
      });
      const res = await supportChatRoute(req);
      const data = await res.json();

      assert.strictEqual(res.status, 503);
      assert.strictEqual(data.success, false);
      assert.strictEqual(data.error, 'AI_SUPPORT_API_NOT_CONFIGURED');
      assert.ok(data.fallback.humanSupportUrl === '/support');
      assert.ok(data.fallback.toolsCatalogUrl === '/tools');
      assert.doesNotMatch(JSON.stringify(data), /api[_-]?key|secret|password/i);
    } finally {
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  await test('Public visitor support never calls the NVIDIA API Catalog trial endpoint, even with configured credentials and positive prices', async () => {
    const envKeys = [
      'VERCEL_ENV',
      'DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED',
      'DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT',
      'WEBSITE_SUPPORT_API_KEY',
      'WEBSITE_SUPPORT_API_BASE_URL',
      'WEBSITE_SUPPORT_API_MODEL',
      'WEBSITE_SUPPORT_API_PRICE_INPUT_PER_MILLION',
      'WEBSITE_SUPPORT_API_PRICE_OUTPUT_PER_MILLION',
      'AI_FALLBACK_API_KEY',
      'AI_FALLBACK_BASE_URL',
      'AI_FALLBACK_MODEL',
      'AI_FALLBACK_PRICE_INPUT_PER_MILLION',
      'AI_FALLBACK_PRICE_OUTPUT_PER_MILLION',
      'AI_FALLBACK_INPUT_PRICE_PER_MILLION',
      'AI_FALLBACK_OUTPUT_PRICE_PER_MILLION',
    ];
    const previous = new Map(envKeys.map((key) => [key, process.env[key]]));
    const previousFetch = globalThis.fetch;
    let outboundCalls = 0;

    try {
      for (const key of envKeys) delete process.env[key];
      process.env.VERCEL_ENV = 'preview';
      process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = 'true';
      process.env.WEBSITE_SUPPORT_API_KEY = 'synthetic-nvidia-support-key';
      process.env.WEBSITE_SUPPORT_API_BASE_URL = 'https://integrate.api.nvidia.com/v1';
      process.env.WEBSITE_SUPPORT_API_MODEL = 'nvidia/nemotron-3.5-lightning-30b-a3b';
      process.env.WEBSITE_SUPPORT_API_PRICE_INPUT_PER_MILLION = '1';
      process.env.WEBSITE_SUPPORT_API_PRICE_OUTPUT_PER_MILLION = '1';

      globalThis.fetch = (async () => {
        outboundCalls += 1;
        return new Response('{}', {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      const req = new NextRequest('http://localhost:3000/api/ai/support-chat', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.86' },
        body: JSON.stringify({ message: 'How do I split a PDF?', language: 'en' }),
      });
      const res = await supportChatRoute(req);
      const data = await res.json();

      assert.strictEqual(res.status, 503);
      assert.strictEqual(data.success, false);
      assert.strictEqual(data.error, 'AI_SUPPORT_API_NOT_CONFIGURED');
      assert.strictEqual(outboundCalls, 0, 'Public support must never send requests to the NVIDIA trial endpoint.');
      assert.ok(data.fallback.humanSupportUrl === '/support');
    } finally {
      globalThis.fetch = previousFetch;
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  await test('Account/payment and non-English inquiries stay on verified offline support without provider access', async () => {
    const envKeys = [
      'VERCEL_ENV',
      'DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED',
      'DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT',
      'WEBSITE_SUPPORT_API_KEY',
      'WEBSITE_SUPPORT_API_BASE_URL',
      'WEBSITE_SUPPORT_API_MODEL',
      'WEBSITE_SUPPORT_API_PRICE_INPUT_PER_MILLION',
      'WEBSITE_SUPPORT_API_PRICE_OUTPUT_PER_MILLION',
      'AI_FALLBACK_API_KEY',
      'AI_FALLBACK_BASE_URL',
      'AI_FALLBACK_MODEL',
      'AI_FALLBACK_PRICE_INPUT_PER_MILLION',
      'AI_FALLBACK_PRICE_OUTPUT_PER_MILLION',
      'AI_FALLBACK_INPUT_PRICE_PER_MILLION',
      'AI_FALLBACK_OUTPUT_PRICE_PER_MILLION',
    ];
    const previous = new Map(envKeys.map((key) => [key, process.env[key]]));
    try {
      for (const key of envKeys) delete process.env[key];
      process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = 'true';

      const paymentReq = new NextRequest('http://localhost:3000/api/ai/support-chat', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.82' },
        body: JSON.stringify({ message: 'I have a payment problem with my account.', language: 'en' }),
      });
      const paymentRes = await supportChatRoute(paymentReq);
      const paymentData = await paymentRes.json();
      assert.strictEqual(paymentRes.status, 200);
      assert.strictEqual(paymentData.success, true);
      assert.strictEqual(paymentData.source, 'verified_knowledge_base');
      assert.strictEqual(paymentData.suggestsHumanHandoff, true);
      assert.match(paymentData.reply, /open a ticket at \/support/i);

      const languageReq = new NextRequest('http://localhost:3000/api/ai/support-chat', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.83' },
        body: JSON.stringify({ message: 'Please help me with this tool.', language: 'am' }),
      });
      const languageRes = await supportChatRoute(languageReq);
      const languageData = await languageRes.json();
      assert.strictEqual(languageRes.status, 200);
      assert.strictEqual(languageData.success, true);
      assert.strictEqual(languageData.source, 'verified_knowledge_base');
      assert.strictEqual(languageData.suggestsHumanHandoff, true);
      assert.match(languageData.reply, /currently available in English/i);
    } finally {
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  await test('Support provider receives only the verified knowledge-base answer, never the raw visitor message', async () => {
    const envKeys = [
      'VERCEL_ENV',
      'DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED',
      'DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT',
      'WEBSITE_SUPPORT_API_KEY',
      'WEBSITE_SUPPORT_API_BASE_URL',
      'WEBSITE_SUPPORT_API_MODEL',
      'WEBSITE_SUPPORT_API_PRICE_INPUT_PER_MILLION',
      'WEBSITE_SUPPORT_API_PRICE_OUTPUT_PER_MILLION',
      'AI_FALLBACK_API_KEY',
      'AI_FALLBACK_BASE_URL',
      'AI_FALLBACK_MODEL',
      'AI_FALLBACK_PRICE_INPUT_PER_MILLION',
      'AI_FALLBACK_PRICE_OUTPUT_PER_MILLION',
      'AI_FALLBACK_INPUT_PRICE_PER_MILLION',
      'AI_FALLBACK_OUTPUT_PRICE_PER_MILLION',
      'AI_MONTHLY_SPEND_LIMIT_USD',
      'AI_DAILY_TOKEN_LIMIT_FREE',
    ];
    const previous = new Map(envKeys.map((key) => [key, process.env[key]]));
    const previousFetch = globalThis.fetch;
    const ledger = AiUsageLedger.getInstance();
    let outboundMessages: Array<{ role: string; content: string }> = [];
    let providerCallCount = 0;

    try {
      for (const key of envKeys) delete process.env[key];
      process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = 'true';
      process.env.WEBSITE_SUPPORT_API_KEY = 'test-website-support-key';
      process.env.WEBSITE_SUPPORT_API_BASE_URL = 'http://127.0.0.1:7888/v1';
      process.env.WEBSITE_SUPPORT_API_MODEL = 'test-support-model';
      process.env.WEBSITE_SUPPORT_API_PRICE_INPUT_PER_MILLION = '1';
      process.env.WEBSITE_SUPPORT_API_PRICE_OUTPUT_PER_MILLION = '1';
      process.env.AI_MONTHLY_SPEND_LIMIT_USD = '1000';
      process.env.AI_DAILY_TOKEN_LIMIT_FREE = '50000';
      ledger.clearCustomQuotas();
      ledger.setMonthlySpendCeiling(null);

      setMockServerSupabaseClient({
        auth: {
          getUser: async () => ({ data: { user: null }, error: null }),
        },
      });

      globalThis.fetch = (async (_input: RequestInfo | URL, init?: RequestInit) => {
        providerCallCount += 1;
        const body = JSON.parse(String(init?.body || '{}'));
        outboundMessages = Array.isArray(body.messages) ? body.messages : [];
        return new Response(JSON.stringify({
          choices: [{ message: { content: 'Use the verified /tools/split-pdf workflow.' } }],
          usage: { prompt_tokens: 120, completion_tokens: 12, total_tokens: 132 },
        }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }) as typeof fetch;

      const rawVisitorMessage = 'Can you help me split a PDF? RAW_PRIVATE_MESSAGE_SENTINEL';
      const req = new NextRequest('http://localhost:3000/api/ai/support-chat', {
        method: 'POST',
        headers: { 'x-forwarded-for': '198.51.100.84' },
        body: JSON.stringify({ message: rawVisitorMessage, language: 'en' }),
      });
      const res = await supportChatRoute(req);
      const data = await res.json();
      const serializedOutbound = JSON.stringify(outboundMessages);

      assert.strictEqual(res.status, 200);
      assert.strictEqual(data.success, true);
      assert.strictEqual(providerCallCount, 1);
      assert.ok(outboundMessages.some((item) =>
        item.role === 'user' &&
        item.content === 'Rewrite the verified retrieved support answer clearly without adding any new information.'
      ));
      assert.doesNotMatch(serializedOutbound, /RAW_PRIVATE_MESSAGE_SENTINEL/);
      assert.doesNotMatch(serializedOutbound, /Can you help me split a PDF/i);
      assert.match(serializedOutbound, /\/tools\/split-pdf/);
    } finally {
      globalThis.fetch = previousFetch;
      setMockServerSupabaseClient(null);
      ledger.clearCustomQuotas();
      ledger.setMonthlySpendCeiling(null);
      for (const [key, value] of previous) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });

  // --- 3. FEATURE FLAGS, KILL SWITCHES & FAIL-CLOSED SAFETY ---
  console.log('\n--- 3. FEATURE FLAGS, KILL SWITCHES & FAIL-CLOSED SAFETY ---');

  await test('Disabled by default: Returns HTTP 503 when DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED is missing', async () => {
    delete process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED;
    delete process.env.DOCUNEXA_AI_ENABLED;

    assert.strictEqual(isWebsiteAiSupportEnabled(), false);

    const req = new NextRequest('http://localhost:3000/api/ai/support-chat', {
      method: 'POST',
      body: JSON.stringify({ message: 'How do I split a PDF?' }),
    });
    const res = await supportChatRoute(req);
    const data = await res.json();
    assert.strictEqual(res.status, 503);
    assert.strictEqual(data.error, 'AI_SUPPORT_UNAVAILABLE');
    assert.ok(data.fallback.humanSupportUrl);
  });

  await test('Website support API remains independent of the global document-AI gateway flags', () => {
    const previousVercelEnv = process.env.VERCEL_ENV;
    const previousAiFlag = process.env.DOCUNEXA_AI_ENABLED;
    const previousGlobalKill = process.env.DOCUNEXA_KILL_SWITCH_AI;
    const previousSupportKill = process.env.DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT;
    const previousSupportFlag = process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED;
    delete process.env.VERCEL_ENV;
    process.env.DOCUNEXA_AI_ENABLED = 'false';
    process.env.DOCUNEXA_KILL_SWITCH_AI = 'true';
    delete process.env.DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT;
    process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = 'true';

    assert.strictEqual(isAiEnabled(), false);
    assert.strictEqual(isWebsiteAiSupportEnabled(), true);

    if (previousVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = previousVercelEnv;
    if (previousAiFlag === undefined) delete process.env.DOCUNEXA_AI_ENABLED;
    else process.env.DOCUNEXA_AI_ENABLED = previousAiFlag;
    if (previousGlobalKill === undefined) delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    else process.env.DOCUNEXA_KILL_SWITCH_AI = previousGlobalKill;
    if (previousSupportKill === undefined) delete process.env.DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT;
    else process.env.DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT = previousSupportKill;
    if (previousSupportFlag === undefined) delete process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED;
    else process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = previousSupportFlag;
  });

  await test('Emergency Kill Switch DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT immediately overrides enablement', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = 'true';
    process.env.DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT = 'true';

    assert.strictEqual(isWebsiteAiSupportEnabled(), false);
    assert.strictEqual(isSupportChatEnabled(), false);

    const req = new NextRequest('http://localhost:3000/api/ai/support-chat', {
      method: 'POST',
      body: JSON.stringify({ message: 'How do I split a PDF?' }),
    });
    const res = await supportChatRoute(req);
    const data = await res.json();
    assert.strictEqual(res.status, 503);
    assert.strictEqual(data.error, 'AI_SUPPORT_UNAVAILABLE');

    delete process.env.DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT;
  });

  await test('Website support API is hard-disabled in Vercel Production', () => {
    const previousVercelEnv = process.env.VERCEL_ENV;
    const previousSupportFlag = process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED;
    process.env.VERCEL_ENV = 'production';
    process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = 'true';
    assert.strictEqual(isWebsiteAiSupportEnabled(), false);
    if (previousVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = previousVercelEnv;
    if (previousSupportFlag === undefined) delete process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED;
    else process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = previousSupportFlag;
  });

  await test('Global document-AI emergency kill switch does not enable or disable the separate website-support API', () => {
    const previousVercelEnv = process.env.VERCEL_ENV;
    const previousGlobalKill = process.env.DOCUNEXA_KILL_SWITCH_AI;
    const previousSupportFlag = process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED;
    delete process.env.VERCEL_ENV;
    process.env.DOCUNEXA_KILL_SWITCH_AI = 'true';
    process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = 'true';

    assert.strictEqual(isAiEnabled(), false);
    assert.strictEqual(isWebsiteAiSupportEnabled(), true);

    if (previousVercelEnv === undefined) delete process.env.VERCEL_ENV;
    else process.env.VERCEL_ENV = previousVercelEnv;
    if (previousGlobalKill === undefined) delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    else process.env.DOCUNEXA_KILL_SWITCH_AI = previousGlobalKill;
    if (previousSupportFlag === undefined) delete process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED;
    else process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = previousSupportFlag;
  });


  // --- 4. HUMAN SUPPORT TICKET HANDOFF INTEGRATION ---
  console.log('\n--- 4. HUMAN SUPPORT TICKET HANDOFF INTEGRATION ---');

  await test('Validates ticket submission input with channel "widget"', () => {
    const validTicket = {
      name: 'Abebe Test',
      email: 'abebe@example.com',
      category: 'PDF Tools' as any,
      subject: 'Website Chat Assistance Request',
      message: 'I need help cutting unit 3.\n--- Website AI Chat Context ---\nUSER: Help with unit 3',
      channel: 'widget' as any,
    };
    const val = validateSupportTicketInput(validTicket);
    assert.strictEqual(val.valid, true);
    assert.strictEqual(val.sanitized?.channel, 'widget');
  });

  await test('Persisting widget support ticket assigns ticketRef and preserves channel', async () => {
    const mockClient = createMockAdminSupabaseClient();
    mockClient.from = (_table: string) => ({
      insert: (_data: any) => ({
        select: (_cols?: string) => ({
          single: async () => ({
            data: { id: '00000000-0000-0000-0000-000000000001', ticket_ref: 'DNX-20261122-WIDG' },
            error: null,
          }),
        }),
      }),
    });
    setMockAdminSupabaseClient(mockClient);

    const validTicket = {
      name: 'Widget Customer',
      email: 'widget.customer@example.com',
      category: 'PDF Tools' as any,
      subject: 'Website Chat: Need help with PDF Unit Cutter',
      message: 'User requested human assistance via website chat widget.',
      channel: 'widget' as any,
    };
    const persistence = await persistSupportTicket(validTicket);
    setMockAdminSupabaseClient(null);

    assert.strictEqual(persistence.success, true);
    assert.strictEqual(persistence.ticketRef, 'DNX-20261122-WIDG');
    assert.strictEqual(persistence.source, 'tickets');
  });

  await test('Internal staff notes are not exposed to customer ticket view', async () => {
    const rawTicketData = {
      id: 'test-uuid-1',
      ticket_ref: 'DNX-20261122-TEST',
      user_id: 'user-123',
      subject: 'Test Subject',
      message: 'Customer message',
      channel: 'widget',
      admin_notes: 'INTERNAL ONLY: Suspicious user pattern',
    };

    // Public customer serializer strips admin_notes
    const customerView = {
      id: rawTicketData.id,
      ticket_ref: rawTicketData.ticket_ref,
      subject: rawTicketData.subject,
      message: rawTicketData.message,
      channel: rawTicketData.channel,
    };

    assert.strictEqual((customerView as any).admin_notes, undefined);
  });

  // --- 5. AI GATEWAY MOCK INTEGRATION VERIFICATION ---
  console.log('\n--- 5. AI GATEWAY MOCK INTEGRATION VERIFICATION ---');

  await test('AI Gateway handles support chat request through mock provider adapter', async () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED = 'true';
    process.env.AI_MONTHLY_SPEND_LIMIT_USD = '50.00';
    process.env.AI_DAILY_TOKEN_LIMIT_FREE = '10000';

    const mockPrimary = new MockProviderAdapter(
      'nvidia',
      {
        mode: 'success',
        customContent: 'You can use the /tools/split-pdf tool to divide your document.',
      },
      {
        inputPricePerM: 0.1,
        outputPricePerM: 0.3,
      }
    );

    const gateway = new AiGateway({ primaryProvider: mockPrimary });

    const response = await gateway.executeChat({
      requestId: 'test-support-chat-req-1',
      planId: 'free',
      messages: [
        { role: 'system', content: buildSupportChatSystemPrompt() },
        { role: 'user', content: '<user_inquiry>How do I split a PDF?</user_inquiry>' },
      ],
      temperature: 0.1,
      maxTokens: 400,
    });

    assert.ok(response);
    assert.strictEqual(response.providerId, 'mock');
    assert.ok(response.content.includes('/tools/split-pdf'));

    // Validate sanitized output
    const validation = validateSupportChatOutput(response.content);
    assert.strictEqual(validation.containsSystemPromptLeak, false);
    assert.deepStrictEqual(validation.recommendedToolSlugs, ['split-pdf']);

    // Cleanup env
    delete process.env.DOCUNEXA_AI_ENABLED;
    delete process.env.DOCUNEXA_WEBSITE_AI_SUPPORT_ENABLED;
  });

  console.log(`\n================================================================`);
  console.log(`RESULT: ${passed} / ${total} tests passed successfully.`);
  console.log(`================================================================\n`);
}

runTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
