import { NextRequest, NextResponse } from 'next/server';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { getCurrentProfile } from '@/lib/supabase/server';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
import { validateSupportTicketInput, persistSupportTicket, getCustomerTickets } from '@/lib/support';
import { notifyOwnerOfWebsiteTicket } from '@/lib/telegram/bot';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'support-ticket-list',
    maxRequests: 30,
    windowSeconds: 60,
  });

  if (errorResponse) {
    return errorResponse;
  }

  try {
    const profile = await getCurrentProfile().catch(() => null);
    if (!profile?.id) {
      return secureJsonResponse(
        { error: 'Authentication required to view support tickets.' },
        { status: 401 },
        requestId
      );
    }

    const tickets = await getCustomerTickets(profile.id);

    return secureJsonResponse(
      {
        success: true,
        tickets,
      },
      { status: 200 },
      requestId
    );
  } catch {
    await recordSystemError({
      source: 'api',
      severity: 'error',
      code: 'SUPPORT_TICKET_LIST_FAILED',
      message: 'Customer support ticket list query failed.',
      route: '/api/support',
      requestId,
    });
    return secureJsonResponse(
      { error: 'Unable to load support tickets. Please try again.' },
      { status: 503 },
      requestId
    );
  }
}

export async function POST(req: NextRequest) {
  // 1. Guard against abuse & rate limit: max 5 requests per 5 minutes per IP
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 32 * 1024,
    rateLimitAction: 'support-ticket-submit',
    maxRequests: 5,
    windowSeconds: 300,
  });

  if (errorResponse) {
    return errorResponse;
  }

  try {
    const payload = await req.json().catch(() => ({}));
    const body: Record<string, unknown> =
      payload && typeof payload === 'object' && !Array.isArray(payload)
        ? { ...payload }
        : {};

    // 2. Derive ticket ownership exclusively from the verified server session.
    // Guests may submit tickets, but cannot attach an arbitrary account ID.
    const profile = await getCurrentProfile().catch(() => null);
    body.userId = profile?.id ?? null;
    if (profile?.id && profile.email) {
      body.email = profile.email;
    }

    // 3. Strict validation & sanitization
    const validation = validateSupportTicketInput(body);
    if (!validation.valid || !validation.sanitized) {
      return secureJsonResponse(
        { error: validation.error || 'Invalid support submission.' },
        { status: 400 },
        requestId
      );
    }

    // 4. Persist in database
    const persistence = await persistSupportTicket(validation.sanitized);

    if (!persistence.success) {
      return secureJsonResponse(
        { error: persistence.error || 'Failed to save support request. Please try again later.' },
        { status: 500 },
        requestId
      );
    }

    // 5. Notify owner via Telegram if configured (non-blocking, never fails the ticket)
    if (persistence.ticketId) {
      notifyOwnerOfWebsiteTicket({
        ticketId: persistence.ticketId,
        name: validation.sanitized.name,
        email: validation.sanitized.email,
        category: validation.sanitized.category,
        subject: validation.sanitized.subject,
        message: validation.sanitized.message,
      }).catch(() => {
        console.error('[support-tg-notify] Non-blocking notification failure.');
        void recordSystemError({
          source: 'api',
          severity: 'warning',
          code: 'SUPPORT_TELEGRAM_NOTIFICATION_FAILED',
          message: 'The customer ticket was saved, but Telegram owner notification failed.',
          route: '/api/support',
          requestId,
          userId: profile?.id || null,
        });
      });
    }

    return secureJsonResponse(
      {
        success: true,
        ticketId: persistence.ticketId,
        ticketRef: persistence.ticketRef,
        message: 'Your support ticket has been recorded. Our team will review your request and get back to you shortly.',
      },
      { status: 200 },
      requestId
    );
  } catch {
    await recordSystemError({
      source: 'api',
      severity: 'error',
      code: 'SUPPORT_TICKET_SUBMISSION_UNEXPECTED_FAILURE',
      message: 'An unexpected error interrupted customer support ticket submission.',
      route: '/api/support',
      requestId,
    });
    return secureJsonResponse(
      { error: 'Unable to process your support request. Please try again.' },
      { status: 500 },
      requestId
    );
  }
}
