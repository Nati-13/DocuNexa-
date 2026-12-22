import { NextRequest, NextResponse } from 'next/server';
import { verifyServerToolAccess } from '@/lib/tools/accessControl';
import { getToolDailyQuotaSnapshot } from '@/lib/tools/toolUsageQuota';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const access = await verifyServerToolAccess(slug);

    if (access.code === 'UNKNOWN_TOOL') {
      return NextResponse.json(
        { success: false, allowed: false, error: access.error, code: access.code },
        { status: 404, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const dailyQuota = await getToolDailyQuotaSnapshot(req, slug);
    if (!dailyQuota) {
      return NextResponse.json(
        { success: false, error: 'No daily usage policy is configured for this tool.', code: 'TOOL_QUOTA_NOT_CONFIGURED' },
        { status: 404, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const isAuthenticated = Boolean(access.userId);
    const requiresAuth = !isAuthenticated && (
      access.accessMode === 'signup_required' ||
      access.requiresPro === true
    );

    return NextResponse.json(
      {
        success: true,
        toolId: access.toolId,
        accessMode: access.accessMode,
        requiresAuth,
        requiresPro: access.requiresPro === true,
        isAuthenticated,
        allowed: access.allowed,
        userId: access.userId || null,
        code: access.code || null,
        error: access.error || null,
        dailyQuota,
      },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || 'Error checking tool access', code: 'TOOL_ACCESS_LOOKUP_FAILED' },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
}
