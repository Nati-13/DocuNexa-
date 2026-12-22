import crypto from 'crypto';
import { NextRequest } from 'next/server';
import { requireAdminPermission } from '@/lib/admin/auth';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { logAdminAction } from '@/lib/admin/audit';

export const dynamic = 'force-dynamic';

/**
 * GET /api/admin/telegram/challenge
 * Lists enrolled Telegram identities and recent enrollment challenges for authorized admins.
 */
export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-telegram-challenge-get',
    maxRequests: 60,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const { profile: adminProfile } = await requireAdminPermission('support.telegram.manage');
    const admin = createAdminSupabaseClient();

    // Query active/revoked identities
    const { data: identities, error: idErr } = await admin
      .from('admin_telegram_identities')
      .select('id, admin_user_id, telegram_user_id, telegram_username, status, enrolled_by, enrolled_at, created_at, updated_at, revoked_by, revoked_at, revocation_reason')
      .order('enrolled_at', { ascending: false });

    if (idErr) {
      return secureJsonResponse({ error: idErr.message }, { status: 500 }, requestId);
    }

    // Query recent challenges (never expose challenge_token_hash)
    const { data: challenges, error: chErr } = await admin
      .from('admin_telegram_enrollment_challenges')
      .select('id, admin_user_id, created_by, expires_at, claimed_at, claimed_by_telegram_user_id, status, created_at')
      .order('created_at', { ascending: false })
      .limit(30);

    if (chErr) {
      return secureJsonResponse({ error: chErr.message }, { status: 500 }, requestId);
    }

    return secureJsonResponse(
      {
        success: true,
        callerAdminId: adminProfile.id,
        identities: identities || [],
        recentChallenges: challenges || [],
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

/**
 * POST /api/admin/telegram/challenge
 * Generates a cryptographically random, short-lived enrollment token for an administrator.
 * The raw token is displayed once to the admin; only its SHA-256 hash is persisted in the database.
 */
export async function POST(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    rateLimitAction: 'admin-telegram-challenge-post',
    maxRequests: 20,
    windowSeconds: 60,
    maxBodyBytes: 16 * 1024,
  });
  if (errorResponse) return errorResponse;

  try {
    const { profile: adminProfile } = await requireAdminPermission('support.telegram.manage');
    const body = await req.json().catch(() => ({}));

    // Target admin defaults to caller if self-enrolling
    const rawTargetAdminId = typeof body?.targetAdminId === 'string' ? body.targetAdminId.trim() : '';
    const targetAdminId = rawTargetAdminId.length > 0 ? rawTargetAdminId : adminProfile.id;

    // Validate expiration (default 15 minutes, clamped between 5 and 60 minutes)
    const rawExpires = typeof body?.expiresInMinutes === 'number' ? body.expiresInMinutes : 15;
    const expiresInMinutes = Math.min(Math.max(Math.round(rawExpires), 5), 60);

    // Generate cryptographically random enrollment token
    const randomSegment = crypto.randomBytes(24).toString('base64url');
    const plaintextToken = `DNX-ENROLL-${randomSegment}`;
    const tokenHash = crypto.createHash('sha256').update(plaintextToken).digest('hex');

    const admin = createAdminSupabaseClient();
    const { data: rpcRes, error: rpcErr } = await admin.rpc(
      'create_admin_telegram_enrollment_challenge',
      {
        p_creator_admin_id: adminProfile.id,
        p_target_admin_id: targetAdminId,
        p_challenge_token_hash: tokenHash,
        p_expires_in_minutes: expiresInMinutes,
      }
    );

    if (rpcErr || !rpcRes) {
      return secureJsonResponse(
        { error: rpcErr?.message || 'Database error creating enrollment challenge.' },
        { status: 500 },
        requestId
      );
    }

    const resObj = rpcRes as Record<string, any>;
    if (!resObj.success) {
      return secureJsonResponse(
        { error: resObj.error || 'Enrollment challenge creation rejected.', code: resObj.code },
        { status: 400 },
        requestId
      );
    }

    // Record audit event
    await logAdminAction({
      adminUserId: adminProfile.id,
      action: 'telegram_enrollment_challenge_created' as any,
      targetUserId: targetAdminId,
      metadata: {
        challengeId: resObj.challenge_id,
        targetAdminId,
        expiresInMinutes,
        expiresAt: resObj.expires_at,
      },
      reason: `Administrator created Telegram enrollment challenge for user ${targetAdminId}`,
    });

    return secureJsonResponse(
      {
        success: true,
        token: plaintextToken, // Single plaintext exposure
        challengeId: resObj.challenge_id,
        expiresAt: resObj.expires_at,
        expiresInMinutes,
        targetAdminId,
        instructions:
          'Send /enroll <token> in private chat directly to the DocuNexa Telegram Support Bot before expiration.',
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

