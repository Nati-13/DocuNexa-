import { NextRequest } from 'next/server';
import { guardApiRequest, readBoundedJson, secureJsonResponse } from '@/lib/security/apiGuard';
import { isWebsiteAiSupportEnabled } from '@/lib/security/killSwitches';
import { getAiRequesterEntitlement } from '@/lib/ai/requestEntitlements';
import { AiUsageLedger } from '@/lib/ai/usageLedger';
import { SUPPORT_CHAT_RATE_LIMITS } from '@/lib/support/aiChatRateLimits';
import { SecondaryProviderAdapter } from '@/lib/ai/providers/secondaryAdapter';
import { AiGatewayError, AiUsageSettlementError } from '@/lib/ai/types';
import {
  buildOfflineSupportAnswer,
  buildSupportChatSystemPrompt,
  validateSupportChatOutput,
} from '@/lib/knowledge/supportKnowledge';

export const dynamic = 'force-dynamic';

interface SupportChatPayload {
  message?: string;
  language?: string;
  [key: string]: unknown;
  history?: unknown;
}

const FORBIDDEN_KEYS = [
  'unitTitles',
  'chapterTitles',
  'text',
  'pdf',
  'bytes',
  'data',
  'images',
  'content',
  'fileName',
  'filename',
];

function getWebsiteSupportProvider(): SecondaryProviderAdapter | null {
  const apiKey =
    process.env.WEBSITE_SUPPORT_API_KEY?.trim() ||
    process.env.AI_FALLBACK_API_KEY?.trim();
  const baseUrl =
    process.env.WEBSITE_SUPPORT_API_BASE_URL?.trim() ||
    process.env.AI_FALLBACK_BASE_URL?.trim();
  const model =
    process.env.WEBSITE_SUPPORT_API_MODEL?.trim() ||
    process.env.AI_FALLBACK_MODEL?.trim();
  const inputPrice =
    process.env.WEBSITE_SUPPORT_API_PRICE_INPUT_PER_MILLION?.trim() ||
    process.env.AI_FALLBACK_PRICE_INPUT_PER_MILLION?.trim() ||
    process.env.AI_FALLBACK_INPUT_PRICE_PER_MILLION?.trim();
  const outputPrice =
    process.env.WEBSITE_SUPPORT_API_PRICE_OUTPUT_PER_MILLION?.trim() ||
    process.env.AI_FALLBACK_PRICE_OUTPUT_PER_MILLION?.trim() ||
    process.env.AI_FALLBACK_OUTPUT_PRICE_PER_MILLION?.trim();

  if (!apiKey || !baseUrl || !model || !inputPrice || !outputPrice) return null;

  // Remote API endpoints must use HTTPS; localhost HTTP is permitted only in isolated tests.
  let parsed: URL;
  try {
    parsed = new URL(baseUrl);
    const localTestEndpoint =
      process.env.DOCUNEXA_TEST_ENV === 'true' &&
      parsed.protocol === 'http:' &&
      ['localhost', '127.0.0.1'].includes(parsed.hostname);
    if (parsed.protocol !== 'https:' && !localTestEndpoint) return null;
  } catch {
    return null;
  }

  // NVIDIA's API Catalog trial endpoint is restricted to internal testing/evaluation.
  // It must never be reachable from public visitor chat, even if a future
  // configuration accidentally supplies non-zero token prices. The separate
  // Owner-only synthetic evaluation route is the only approved trial path.
  const isNvidiaApiCatalogTrial =
    parsed.hostname.toLowerCase() === 'integrate.api.nvidia.com' ||
    parsed.hostname.toLowerCase().endsWith('.integrate.api.nvidia.com');
  if (isNvidiaApiCatalogTrial) return null;

  // OpenRouter's openrouter/free route serves only free models. Zero pricing is
  // allowed only for that exact HTTPS host and free model route/variant.
  const isOpenRouterFreeModel =
    parsed.origin === 'https://openrouter.ai' &&
    parsed.pathname.replace(/\/+$/, '') === '/api/v1' &&
    (model === 'openrouter/free' || model.endsWith(':free'));
  if ((Number(inputPrice) === 0 || Number(outputPrice) === 0) && !isOpenRouterFreeModel) {
    return null;
  }

  return new SecondaryProviderAdapter({
    enabled: true,
    apiKey,
    baseUrl,
    model,
    inputPricePerMillion: inputPrice,
    outputPricePerMillion: outputPrice,
    allowZeroPricing: isOpenRouterFreeModel,
    timeoutMs: 15000,
  });
}

export async function POST(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 16 * 1024,
    rateLimitAction: 'ai-support-chat',
    maxRequests: SUPPORT_CHAT_RATE_LIMITS.perMinute,
    windowSeconds: 60,
    failClosedOnUnavailable: SUPPORT_CHAT_RATE_LIMITS.failClosedOnUnavailable,
  });
  if (errorResponse) return errorResponse;

  // Dedicated support flag. The global AI gateway/document AI remains separate.
  if (!isWebsiteAiSupportEnabled()) {
    return secureJsonResponse(
      {
        success: false,
        error: 'AI_SUPPORT_UNAVAILABLE',
        message: 'The DocuNexa support assistant is currently offline. Please submit a human support ticket.',
        fallback: { humanSupportUrl: '/support', toolsCatalogUrl: '/tools' },
      },
      { status: 503 },
      requestId,
    );
  }

  const { data: payload, errorResponse: bodyError } = await readBoundedJson<SupportChatPayload>(
    req,
    16 * 1024,
    requestId,
  );
  if (bodyError) return bodyError;

  // Optional UI history is bounded at ingress, but deliberately never forwarded to any model provider.
  if (payload?.history !== undefined) {
    if (!Array.isArray(payload.history)) {
      return secureJsonResponse(
        { success: false, error: 'INVALID_HISTORY', message: 'Conversation history must be an array of recent messages.' },
        { status: 400 },
        requestId,
      );
    }
    if (payload.history.length > 6) {
      return secureJsonResponse(
        { success: false, error: 'HISTORY_TOO_LONG', message: 'Conversation history cannot contain more than 6 recent messages.' },
        { status: 400 },
        requestId,
      );
    }
    const invalidHistoryEntry = payload.history.some((entry: unknown) => {
      if (!entry || typeof entry !== 'object' || Array.isArray(entry)) return true;
      const item = entry as Record<string, unknown>;
      return (
        (item.role !== 'user' && item.role !== 'assistant') ||
        typeof item.content !== 'string' ||
        item.content.length > 500
      );
    });
    if (invalidHistoryEntry) {
      return secureJsonResponse(
        { success: false, error: 'INVALID_HISTORY', message: 'Each history entry must contain a user/assistant role and a text message of at most 500 characters.' },
        { status: 400 },
        requestId,
      );
    }
  }

  const message = typeof payload?.message === 'string' ? payload.message.trim() : '';
  if (!message) {
    return secureJsonResponse(
      { success: false, error: 'EMPTY_MESSAGE', message: 'Chat message cannot be empty.' },
      { status: 400 },
      requestId,
    );
  }
  if (message.length > 500) {
    return secureJsonResponse(
      { success: false, error: 'MESSAGE_TOO_LONG', message: 'Message exceeds maximum allowed length of 500 characters.' },
      { status: 400 },
      requestId,
    );
  }
  if (message.includes('%PDF-') || /^[A-Za-z0-9+/]{200,}={0,2}$/.test(message)) {
    return secureJsonResponse(
      {
        success: false,
        error: 'PRIVACY_VIOLATION',
        message: 'Document files or binary data cannot be submitted to support chat. Do not paste private document contents.',
      },
      { status: 400 },
      requestId,
    );
  }

  for (const forbiddenKey of FORBIDDEN_KEYS) {
    if (payload && Object.prototype.hasOwnProperty.call(payload, forbiddenKey)) {
      return secureJsonResponse(
        {
          success: false,
          error: 'FORBIDDEN_DOCUMENT_FIELDS',
          message: `The field '${forbiddenKey}' is not permitted in support chat inquiries.`,
        },
        { status: 400 },
        requestId,
      );
    }
  }

  const language = typeof payload?.language === 'string' ? payload.language : 'en';
  const verifiedAnswer = buildOfflineSupportAnswer(message, language);

  // Account/payment/bug reports and unvalidated languages stay out of the
  // external model API; the verified answer still offers human handoff.
  if (language !== 'en' || verifiedAnswer.suggestsHumanHandoff) {
    return secureJsonResponse(
      {
        success: true,
        reply: verifiedAnswer.reply,
        recommendedTools: verifiedAnswer.recommendedTools.map((tool) => tool.slug),
        suggestsHumanHandoff: verifiedAnswer.suggestsHumanHandoff,
        source: 'verified_knowledge_base',
        latencyMs: 0,
      },
      { status: 200 },
      requestId,
    );
  }

  const provider = getWebsiteSupportProvider();
  if (!provider || !provider.isConfigured()) {
    return secureJsonResponse(
      {
        success: false,
        error: 'AI_SUPPORT_API_NOT_CONFIGURED',
        message: 'The support API is not configured. The verified offline guide remains available.',
        fallback: { humanSupportUrl: '/support', toolsCatalogUrl: '/tools' },
      },
      { status: 503 },
      requestId,
    );
  }

  const systemPrompt =
    buildSupportChatSystemPrompt({ language: 'en' }) +
    '\n\nVERIFIED RETRIEVED ANSWER (the only answer source for this turn):\n' +
    verifiedAnswer.reply +
    '\n\nThe original visitor message is not sent to this provider. Rewrite only the verified answer in simple language. Do not add facts, procedures, URLs, prices, guarantees, or capabilities. If the verified answer does not answer the question, direct the visitor to human support at /support.';
  const messages = [
    { role: 'system' as const, content: systemPrompt },
    { role: 'user' as const, content: 'Rewrite the verified retrieved support answer clearly without adding any new information.' },
  ];

  let requester;
  try {
    requester = await getAiRequesterEntitlement(req);
  } catch {
    return secureJsonResponse(
      {
        success: false,
        error: 'AI_ENTITLEMENT_UNAVAILABLE',
        message: 'Your account and support allowance could not be verified. No API request was sent.',
      },
      { status: 503 },
      requestId,
    );
  }

  const ledger = AiUsageLedger.getInstance();
  const model = provider.defaultModel;
  const inputTokens = Math.max(1, Math.ceil(messages.reduce((sum, item) => sum + item.content.length, 0) / 4));
  const outputTokens = 400;
  const estimatedTokens = inputTokens + outputTokens;
  let reservationId: string | undefined;
  let providerResponded = false;

  try {
    const estimatedCostUsd = provider.calculateCost(inputTokens, outputTokens, model);
    const reservation = await ledger.reserve({
      userId: requester.userId,
      requestId,
      tier: requester.planId,
      estimatedTokens,
      estimatedCostUsd,
      provider: provider.id,
      model,
    });
    reservationId = reservation.reservationId;

    // Count only requests that have passed the token/spend reservation and are
    // about to call the configured external provider.
    const { errorResponse: dailyRateLimitError } = await guardApiRequest(req, {
      allowedMethods: ['POST'],
      maxBodyBytes: 16 * 1024,
      rateLimitAction: 'ai-support-chat-daily',
      maxRequests: SUPPORT_CHAT_RATE_LIMITS.perDay,
      windowSeconds: 24 * 60 * 60,
      failClosedOnUnavailable: SUPPORT_CHAT_RATE_LIMITS.failClosedOnUnavailable,
    });
    if (dailyRateLimitError) {
      try {
        await ledger.cancel(reservationId);
      } catch {
        // Keep the daily-limit response; reconciliation handles failed cancellation.
      }
      return dailyRateLimitError;
    }

    const chatResponse = await provider.executeChat({
      requestId,
      userId: requester.userId,
      planId: requester.planId,
      messages,
      model,
      temperature: 0.1,
      maxTokens: outputTokens,
      metadata: { task: 'website_support' },
    });
    providerResponded = true;

    try {
      await ledger.settle(reservationId, chatResponse.usage, provider.id, chatResponse.model);
    } catch {
      throw new AiUsageSettlementError(
        'The support API returned an answer, but its token usage could not be saved. The reservation is retained for reconciliation.',
      );
    }

    const validation = validateSupportChatOutput(chatResponse.content);
    const rejectedOutput =
      !validation.sanitizedContent ||
      validation.sanitizedContent.length > 1600 ||
      validation.containsSystemPromptLeak ||
      validation.containsDisallowedPriceClaim;
    const reply = rejectedOutput ? verifiedAnswer.reply : validation.sanitizedContent;
    const recommendedTools = rejectedOutput
      ? verifiedAnswer.recommendedTools.map((tool) => tool.slug)
      : validation.recommendedToolSlugs;

    return secureJsonResponse(
      {
        success: true,
        reply,
        recommendedTools,
        suggestsHumanHandoff: rejectedOutput
          ? verifiedAnswer.suggestsHumanHandoff
          : validation.suggestsHumanHandoff,
        source: 'verified_knowledge_base',
        latencyMs: chatResponse.latencyMs,
      },
      { status: 200 },
      requestId,
    );
  } catch (error: unknown) {
    if (reservationId && !providerResponded) {
      try {
        await ledger.cancel(reservationId);
      } catch {
        // Preserve original error; usage reconciliation handles ledger failures.
      }
    }

    if (error instanceof AiGatewayError) {
      return secureJsonResponse(
        {
          success: false,
          error: error.code,
          message: 'The support API could not complete this request. Please retry or contact human support.',
          fallback: { humanSupportUrl: '/support', toolsCatalogUrl: '/tools' },
        },
        { status: error.statusCode || 503 },
        requestId,
      );
    }

    return secureJsonResponse(
      {
        success: false,
        error: 'SUPPORT_CHAT_ERROR',
        message: 'The support API is temporarily unavailable. Please use the verified guide or contact human support.',
        fallback: { humanSupportUrl: '/support' },
      },
      { status: 503 },
      requestId,
    );
  }
}
