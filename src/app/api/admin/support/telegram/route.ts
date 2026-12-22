import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { requireAdminPermission } from '@/lib/admin/auth';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import {
  getTelegramBotStatus,
  getTelegramWebhookInfo,
  setTelegramWebhook,
  registerTelegramCommands,
  setTelegramChatMenuButton,
  sendTelegramMessage,
  listRecentTelegramTickets,
  retryFailedTelegramNotifications,
  getActiveMiniAppUrl,
} from '@/lib/telegram/bot';
import {
  validateConfiguredSiteOrigin,
  validateExplicitTelegramWebhookUrl,
} from '@/lib/telegram/constants';
import { logAdminAction } from '@/lib/admin/audit';

export const dynamic = 'force-dynamic';

function timingSafeSecretEquals(provided: string, expected: string): boolean {
  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');
  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }
  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-telegram-get',
    maxRequests: 60,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    await requireAdminPermission('support.telegram.manage');
    const status = getTelegramBotStatus();
    const webhookInfo = await getTelegramWebhookInfo();
    const recentTickets = await listRecentTelegramTickets(30);

    const metrics = {
      totalTickets: recentTickets.length,
      delivered: recentTickets.filter((t) => t.deliveryStatus === 'delivered').length,
      failed: recentTickets.filter((t) => t.deliveryStatus === 'failed').length,
      pending: recentTickets.filter((t) => t.deliveryStatus === 'pending').length,
      lastSuccessfulDelivery:
        recentTickets.find((t) => t.deliveryStatus === 'delivered')?.deliveredAt || null,
    };

    return secureJsonResponse(
      {
        status,
        webhookInfo,
        metrics,
        recentTickets: recentTickets.slice(0, 10),
      },
      undefined,
      requestId
    );
  } catch (err: any) {
    return secureJsonResponse(
      { error: err.message || 'Unauthorized or server error' },
      { status: err.statusCode || 500 },
      requestId
    );
  }
}

export async function POST(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    rateLimitAction: 'admin-telegram-post',
    maxRequests: 60,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const headerKey = req.headers.get('x-admin-setup-key');
    const configuredSetupKey = process.env.ADMIN_SETUP_KEY;
    const isSetupKeyValid = Boolean(
      configuredSetupKey &&
      headerKey &&
      timingSafeSecretEquals(headerKey, configuredSetupKey)
    );

    let adminUserId: string | null = null;
    let adminEmail = 'setup-key-admin';

    if (!isSetupKeyValid) {
      const { profile: adminProfile } = await requireAdminPermission('support.telegram.manage');
      adminUserId = adminProfile.id;
      adminEmail = adminProfile.email;

      const secFetchSite = req.headers.get('sec-fetch-site');
      if (
        secFetchSite &&
        secFetchSite !== 'same-origin' &&
        secFetchSite !== 'same-site' &&
        secFetchSite !== 'none'
      ) {
        return secureJsonResponse(
          { error: 'Forbidden: cross-site administrative request blocked.' },
          { status: 403 },
          requestId
        );
      }

      const requestOriginHeader = req.headers.get('origin');
      if (requestOriginHeader) {
        const expectedSiteCheck = validateConfiguredSiteOrigin(process.env.NEXT_PUBLIC_SITE_URL);
        const expectedOrigin =
          expectedSiteCheck.valid && expectedSiteCheck.origin
            ? expectedSiteCheck.origin
            : req.nextUrl.origin;

        let parsedRequestOrigin: string | null = null;
        try {
          parsedRequestOrigin = new URL(requestOriginHeader).origin;
        } catch {
          parsedRequestOrigin = null;
        }

        if (!parsedRequestOrigin || parsedRequestOrigin !== expectedOrigin) {
          return secureJsonResponse(
            { error: 'Forbidden: invalid request origin.' },
            { status: 403 },
            requestId
          );
        }
      }
    }

    const body = await req.json().catch(() => ({}));
    const action = typeof body?.action === 'string' ? body.action.trim() : '';

    if (!action) {
      return secureJsonResponse(
        { error: 'Explicit action is required.' },
        { status: 400 },
        requestId
      );
    }

    // 1. SYNC WEBHOOK ACTION
    if (action === 'sync_webhook') {
      const urlCheck = validateExplicitTelegramWebhookUrl(
        body?.url,
        process.env.NEXT_PUBLIC_SITE_URL
      );
      if (!urlCheck.valid || !urlCheck.url) {
        return secureJsonResponse(
          { error: urlCheck.error || 'Invalid webhook URL.' },
          { status: 400 },
          requestId
        );
      }

      const targetUrl = urlCheck.url;
      const secretToken = process.env.TELEGRAM_WEBHOOK_SECRET;
      const result = await setTelegramWebhook(targetUrl, secretToken);

      await logAdminAction({
        adminUserId: adminUserId || '17d2c680-fc22-4a1d-863d-63d46b1905b9',
        action: 'telegram_webhook_configured' as any,
        metadata: {
          targetUrl,
          adminEmail,
          resultOk: result.ok,
          description: result.description,
        },
        reason: `Admin registered live Telegram webhook to ${targetUrl}`,
      });

      if (!result.ok) {
        return secureJsonResponse(
          { error: result.description || 'Failed to register webhook with Telegram.' },
          { status: 500 },
          requestId
        );
      }

      const refreshedInfo = await getTelegramWebhookInfo();
      return secureJsonResponse(
        {
          success: true,
          message: result.description || 'Telegram webhook configured successfully.',
          webhookInfo: refreshedInfo,
        },
        undefined,
        requestId
      );
    }

    // 2. SYNC COMMANDS & MINI APP CHAT MENU BUTTON ACTION
    if (action === 'sync_commands') {
      const commandsRes = await registerTelegramCommands();
      const menuBtnRes = await setTelegramChatMenuButton(getActiveMiniAppUrl());

      await logAdminAction({
        adminUserId: adminUserId || '17d2c680-fc22-4a1d-863d-63d46b1905b9',
        action: 'telegram_commands_synced' as any,
        metadata: {
          adminEmail,
          commandsOk: commandsRes.ok,
          menuButtonOk: menuBtnRes.ok,
        },
        reason: `Admin synced Telegram commands and Mini App menu button`,
      });

      const allOk = commandsRes.ok && menuBtnRes.ok;
      return secureJsonResponse(
        {
          success: allOk,
          message: allOk
            ? 'Commands and Mini App button registered successfully with Telegram.'
            : `Commands: ${commandsRes.description || 'ok'}, Menu Button: ${menuBtnRes.description || 'ok'}`,
          details: {
            commands: commandsRes,
            menuButton: menuBtnRes,
          },
        },
        undefined,
        requestId
      );
    }

    // 3. SEND TEST NOTIFICATION TO OWNER ACTION
    if (action === 'test_notification') {
      const ownerChatId = process.env.TELEGRAM_OWNER_CHAT_ID?.trim();
      if (!ownerChatId) {
        return secureJsonResponse(
          { error: 'TELEGRAM_OWNER_CHAT_ID is not configured on the server.' },
          { status: 400 },
          requestId
        );
      }

      const nowStr = new Date().toISOString();
      const testMsg = `🔔 <b>DocuNexa Owner Notification Test</b>\nThis is a real diagnostic notification initiated from the DocuNexa Administrator Console.\n\n• Triggered by: <code>${adminEmail}</code>\n• Server Time: <code>${nowStr}</code>\n• Status: <b>Operational</b>`;

      const testRes = await sendTelegramMessage(ownerChatId, testMsg, { parse_mode: 'HTML' });

      await logAdminAction({
        adminUserId: adminUserId || '17d2c680-fc22-4a1d-863d-63d46b1905b9',
        action: 'telegram_test_notification' as any,
        metadata: {
          adminEmail,
          ownerChatId,
          resultOk: testRes.ok,
          errorCode: testRes.errorCode,
          description: testRes.description,
        },
        reason: `Admin sent diagnostic test notification to owner chat ${ownerChatId}`,
      });

      if (!testRes.ok) {
        return secureJsonResponse(
          {
            error:
              testRes.description ||
              'Telegram rejected test notification. Ensure the owner has started a chat with the bot.',
          },
          { status: 500 },
          requestId
        );
      }

      return secureJsonResponse(
        {
          success: true,
          message: `Diagnostic message successfully accepted by Telegram (Message ID: ${testRes.messageId}).`,
        },
        undefined,
        requestId
      );
    }

    // 4. RETRY FAILED NOTIFICATIONS ACTION
    if (action === 'retry_failed') {
      const retryResult = await retryFailedTelegramNotifications();

      await logAdminAction({
        adminUserId: adminUserId || '17d2c680-fc22-4a1d-863d-63d46b1905b9',
        action: 'telegram_retry_failed' as any,
        metadata: {
          adminEmail,
          attempted: retryResult.attempted,
          succeeded: retryResult.succeeded,
          failed: retryResult.failed,
        },
        reason: `Admin triggered retry for ${retryResult.attempted} pending/failed notifications`,
      });

      return secureJsonResponse(
        {
          success: true,
          message: `Processed ${retryResult.attempted} notifications: ${retryResult.succeeded} delivered, ${retryResult.failed} failed.`,
          retryResult,
        },
        undefined,
        requestId
      );
    }

    return secureJsonResponse({ error: `Unknown action: ${action}` }, { status: 400 }, requestId);
  } catch (err: any) {
    return secureJsonResponse(
      { error: err.message || 'Error processing Telegram admin action' },
      { status: err.statusCode || 500 },
      requestId
    );
  }
}
