import { NextRequest, NextResponse } from 'next/server';
import { isTelegramEnabled, isAiEnabled } from '@/lib/security/killSwitches';
import {
  getTelegramBotStatus,
  getTelegramWebhookInfo,
  handleTelegramWebhookUpdate,
  getActiveTelegramBotHandle,
  getActiveTelegramBotUrl,
} from '@/lib/telegram/bot';
import { guardApiRequest, readBoundedJson, secureJsonResponse } from '@/lib/security/apiGuard';

export const dynamic = 'force-dynamic';

export async function GET() {
  const status = getTelegramBotStatus();
  const handle = getActiveTelegramBotHandle();
  const url = getActiveTelegramBotUrl();
  let liveWebhook = null;

  if (status.configured) {
    liveWebhook = await getTelegramWebhookInfo();
  }

  const isAiConfigured = Boolean(
    process.env.NVIDIA_API_KEY && process.env.NVIDIA_API_KEY.trim().length > 10
  );

  return NextResponse.json({
    status: status.configured ? 'ready' : 'awaiting_token',
    handle,
    url,
    configured: status.configured,
    ownerConfigured: status.ownerConfigured,
    webhookSecretConfigured: status.webhookSecretConfigured,
    aiAssistantActive: isAiConfigured && isAiEnabled(),
    liveWebhook: liveWebhook ? {
      hasTelegramWebhook: liveWebhook.configured,
      pendingUpdates: liveWebhook.info?.pendingUpdateCount || 0,
      lastError: liveWebhook.info?.lastErrorMessage || null,
      errorDate: liveWebhook.info?.lastErrorDate || null,
    } : null,
    message: status.message,
  });
}

export async function POST(req: NextRequest) {
  // 1. Guard against method violations, oversized body (64 KB limit), and rate abuse
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 64 * 1024,
    rateLimitAction: 'telegram-webhook',
    maxRequests: 120,
    windowSeconds: 60,
  });

  if (errorResponse) {
    return errorResponse;
  }

  // 2. Kill switch check
  if (!isTelegramEnabled()) {
    return secureJsonResponse(
      {
        error: 'Telegram webhook processing is paused by operational kill switch.',
        paused: true,
      },
      { status: 503 },
      requestId
    );
  }

  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) {
    return secureJsonResponse(
      {
        error: 'Telegram bot processing is dormant. TELEGRAM_BOT_TOKEN is not configured on the server.',
        handle: getActiveTelegramBotHandle(),
        url: getActiveTelegramBotUrl(),
      },
      { status: 503 },
      requestId
    );
  }

  // 3. Read bounded JSON body with strict 64 KB limit
  const { data: update, errorResponse: jsonError } = await readBoundedJson<any>(
    req,
    64 * 1024,
    requestId
  );

  if (jsonError) {
    return jsonError;
  }

  const secretToken = req.headers.get('x-telegram-bot-api-secret-token');

  try {
    const result = await handleTelegramWebhookUpdate(update || {}, secretToken);

    if (!result.ok) {
      if (result.handled === 'rejected') {
        return secureJsonResponse(
          { error: result.error || 'Forbidden: invalid secret token' },
          { status: 403 },
          requestId
        );
      }
      return secureJsonResponse(
        { error: result.error || 'Error processing Telegram update' },
        { status: 500 },
        requestId
      );
    }

    return secureJsonResponse({ ok: true, handled: result.handled }, { status: 200 }, requestId);
  } catch (err: any) {
    return secureJsonResponse(
      { error: err.message || 'Server error processing webhook update' },
      { status: 500 },
      requestId
    );
  }
}
