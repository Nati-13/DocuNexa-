import { NextRequest, NextResponse } from 'next/server';
import { verifyServerToolAccess } from '@/lib/tools/accessControl';
import { consumeToolDailyQuota } from '@/lib/tools/toolUsageQuota';

export const dynamic = 'force-dynamic';

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const access = await verifyServerToolAccess(slug);

    if (!access.allowed) {
      return NextResponse.json(
        {
          error: access.error || 'Authentication required for this tool.',
          code: access.code || 'SIGNUP_REQUIRED',
          toolId: slug,
          accessMode: access.accessMode,
          requiresPro: access.requiresPro === true,
        },
        {
          status:
            access.code === 'PRO_REQUIRED' ? 403 :
            access.code === 'PRO_ACCESS_VERIFICATION_FAILED' ? 503 :
            access.code === 'UNKNOWN_TOOL' ? 404 : 401,
          headers: { 'Cache-Control': 'no-store, max-age=0' },
        }
      );
    }

    const usage = await consumeToolDailyQuota(req, access.toolId, new Date());
    if (!usage.allowed) {
      const status = usage.code === 'TOOL_DAILY_LIMIT_REACHED' ? 429 : usage.code === 'TOOL_QUOTA_NOT_CONFIGURED' ? 404 : 503;
      return NextResponse.json(
        {
          success: false,
          allowed: false,
          toolId: access.toolId,
          accessMode: access.accessMode,
          code: usage.code || 'TOOL_QUOTA_UNAVAILABLE',
          error: usage.error || 'Daily tool usage could not be verified. Processing was not started.',
          dailyQuota: usage.quota,
        },
        {
          status,
          headers: {
            'Cache-Control': 'no-store, max-age=0',
            ...(status === 429 ? { 'Retry-After': String(Math.max(1, Math.ceil((new Date(usage.quota.resetAt).getTime() - Date.now()) / 1000))) } : {}),
          },
        }
      );
    }

    return NextResponse.json(
      {
        success: true,
        allowed: true,
        toolId: access.toolId,
        accessMode: access.accessMode,
        requiresPro: access.requiresPro === true,
        userId: access.userId || null,
        dailyQuota: usage.quota,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || 'Error verifying tool access', code: 'TOOL_ACCESS_VERIFICATION_FAILED' },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
}
