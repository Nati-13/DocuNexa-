import { NextRequest, NextResponse } from 'next/server';
import { getToolAccessMode } from '@/lib/tools/accessControl';
import { createServerSupabaseClient } from '@/lib/supabase/server';
import { getToolDailyQuotaSnapshot } from '@/lib/tools/toolUsageQuota';

export const dynamic = 'force-dynamic';

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await params;
    const accessMode = await getToolAccessMode(slug);

    let isAuthenticated = false;
    let userId: string | null = null;
    try {
      const supabase = await createServerSupabaseClient();
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        isAuthenticated = true;
        userId = user.id;
      }
    } catch {
      // Public tools remain usable for guests; quota service applies the guest/IP allowance.
    }

    const dailyQuota = await getToolDailyQuotaSnapshot(req, slug);
    if (!dailyQuota) {
      return NextResponse.json(
        { success: false, error: 'No daily usage policy is configured for this tool.', code: 'TOOL_QUOTA_NOT_CONFIGURED' },
        { status: 404, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const requiresAuth = accessMode === 'signup_required';
    const allowed = !requiresAuth || isAuthenticated;

    return NextResponse.json(
      {
        success: true,
        toolId: slug,
        accessMode,
        requiresAuth,
        isAuthenticated,
        allowed,
        userId,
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
