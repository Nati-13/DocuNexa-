import { NextRequest, NextResponse } from 'next/server';
import { guardApiRequest, readBoundedJson, secureJsonResponse } from '@/lib/security/apiGuard';
import { isWebsiteAiSupportEnabled } from '@/lib/security/killSwitches';
import { getCurrentProfile } from '@/lib/supabase/server';
import { AiGateway } from '@/lib/ai/gateway';
import { AiGatewayError } from '@/lib/ai/types';
import { SUPPORT_CHAT_RATE_LIMITS } from '@/lib/support/aiChatRateLimits';
import {
  buildSupportChatSystemPrompt,
  validateSupportChatOutput,
} from '@/lib/knowledge/supportKnowledge';

export const dynamic = 'force-dynamic';


interface HistoryMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface SupportChatPayload {
  message?: string;
  history?: HistoryMessage[];
  language?: string;
  pageContext?: string;
  [key: string]: any;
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

export async function POST(req: NextRequest) {
  // 1. Guard against abuse: 10 requests per minute per IP
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 16 * 1024, // 16 KB max payload
    rateLimitAction: 'ai-support-chat',
    maxRequests: SUPPORT_CHAT_RATE_LIMITS.perMinute,
    windowSeconds: 60,
    failClosedOnUnavailable: SUPPORT_CHAT_RATE_LIMITS.failClosedOnUnavailable,
  });

  if (errorResponse) {
    return errorResponse;
  }

  // A separate persistent daily allowance protects anonymous visitors as well
  // as authenticated users. The rate-limit key hashes the trusted client IP;
  // raw IP addresses are not stored in the rate_limits key.
  const { errorResponse: dailyRateLimitError } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 16 * 1024,
    rateLimitAction: 'ai-support-chat-daily',
    maxRequests: SUPPORT_CHAT_RATE_LIMITS.perDay,
    windowSeconds: 24 * 60 * 60,
    failClosedOnUnavailable: SUPPORT_CHAT_RATE_LIMITS.failClosedOnUnavailable,
  });

  if (dailyRateLimitError) {
    return dailyRateLimitError;
  }

  // 2. Operational Feature Flag & Kill Switch Check (Fail-closed)
  if (!isWebsiteAiSupportEnabled()) {
    return secureJsonResponse(
      {
        success: false,
        error: 'AI_SUPPORT_UNAVAILABLE',
        message: 'The DocuNexa AI support assistant is currently offline for scheduled maintenance. Please browse our tool catalog or submit a ticket to our human support team.',
        fallback: {
          humanSupportUrl: '/support',
          telegramSupportUrl: 'https://t.me/docunexa_bot',
          toolsCatalogUrl: '/tools',
        },
      },
      { status: 503 },
      requestId
    );
  }

  // 3. Read and audit request payload with byte-bounded streaming
  const { data: payload, errorResponse: bodyError } = await readBoundedJson<SupportChatPayload>(
    req,
    16 * 1024,
    requestId
  );

  if (bodyError) {
    return bodyError;
  }

  // 4. Validate message input
  const message = payload?.message?.trim();
  if (!message) {
    return secureJsonResponse(
      {
        success: false,
        error: 'EMPTY_MESSAGE',
        message: 'Chat message cannot be empty.',
      },
      { status: 400 },
      requestId
    );
  }

  // 5. Message length bounds (prevent prompt stuffing / denial-of-wallet)
  if (message.length > 500) {
    return secureJsonResponse(
      {
        success: false,
        error: 'MESSAGE_TOO_LONG',
        message: 'Message exceeds maximum allowed length of 500 characters.',
      },
      { status: 400 },
      requestId
    );
  }

  // 6. Privacy & Document Ingestion Guards (Reject binary PDF signatures and base64 documents)
  if (message.includes('%PDF-') || /^[A-Za-z0-9+/]{200,}={0,2}$/.test(message)) {
    return secureJsonResponse(
      {
        success: false,
        error: 'PRIVACY_VIOLATION',
        message: 'Document files or binary data cannot be submitted to the support chat. DocuNexa core PDF tools process files client-side only.',
      },
      { status: 400 },
      requestId
    );
  }

  // 7. Reject forbidden document-content metadata keys
  for (const forbiddenKey of FORBIDDEN_KEYS) {
    if (payload && payload[forbiddenKey] !== undefined) {
      return secureJsonResponse(
        {
          success: false,
          error: 'FORBIDDEN_DOCUMENT_FIELDS',
          message: `The field '${forbiddenKey}' is not permitted in support chat inquiries. Documents are never uploaded to DocuNexa servers.`,
        },
        { status: 400 },
        requestId
      );
    }
  }

  // 8. Validate and bound conversation history (max 4 turns / 2 rounds)
  const history: HistoryMessage[] = [];
  if (Array.isArray(payload?.history)) {
    if (payload.history.length > 6) {
      return secureJsonResponse(
        {
          success: false,
          error: 'HISTORY_TOO_LONG',
          message: 'Conversation history exceeds allowed context limit.',
        },
        { status: 400 },
        requestId
      );
    }

    for (const item of payload.history.slice(-4)) {
      if (
        (item.role === 'user' || item.role === 'assistant') &&
        typeof item.content === 'string' &&
        item.content.trim().length > 0 &&
        item.content.length <= 500
      ) {
        history.push({
          role: item.role,
          content: item.content.trim(),
        });
      }
    }
  }

  // 9. Resolve requester identity and subscription tier
  const profile = await getCurrentProfile().catch(() => null);
  const userId = profile?.id;
  const planId = profile?.plan || 'free';

  // 10. Construct grounded prompt with strict delimiter boundaries
  const systemPrompt = buildSupportChatSystemPrompt({ language: payload?.language });
  const messages: Array<{ role: 'system' | 'user' | 'assistant'; content: string }> = [
    { role: 'system', content: systemPrompt },
    ...history,
    { role: 'user', content: `<user_inquiry>${message}</user_inquiry>` },
  ];

  // 11. Dispatch strictly through the unified AI Gateway
  try {
    const gateway = AiGateway.getInstance();
    const chatResponse = await gateway.executeChat({
      requestId,
      userId,
      planId,
      messages,
      temperature: 0.1, // Near-deterministic factual grounding
      maxTokens: 400,
    });

    // 12. Validate output before delivering to user
    const validation = validateSupportChatOutput(chatResponse.content);

    return secureJsonResponse(
      {
        success: true,
        reply: validation.sanitizedContent,
        recommendedTools: validation.recommendedToolSlugs,
        suggestsHumanHandoff: validation.suggestsHumanHandoff,
        source: 'verified_knowledge_base',
        latencyMs: chatResponse.latencyMs,
      },
      { status: 200 },
      requestId
    );
  } catch (err: any) {
    if (err instanceof AiGatewayError) {
      // Map Gateway-level safety errors to appropriate HTTP status codes
      const statusCode = err.statusCode || 500;
      return secureJsonResponse(
        {
          success: false,
          error: err.code,
          message: err.message,
          fallback: {
            humanSupportUrl: '/support',
            toolsCatalogUrl: '/tools',
          },
        },
        { status: statusCode },
        requestId
      );
    }

    return secureJsonResponse(
      {
        success: false,
        error: 'SUPPORT_CHAT_ERROR',
        message: 'An error occurred while generating a response. You can connect with our human support team.',
        fallback: {
          humanSupportUrl: '/support',
        },
      },
      { status: 500 },
      requestId
    );
  }
}
