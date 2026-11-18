import { NextRequest, NextResponse } from 'next/server';
import { getToolAccessMode } from '@/lib/tools/accessControl';
import { createServerSupabaseClient } from '@/lib/supabase/server';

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
      const {
        data: { user },
      } = await supabase.auth.getUser();
      if (user) {
        isAuthenticated = true;
        userId = user.id;
      }
    } catch {
      // Unauthenticated visitor
    }

    const requiresAuth = accessMode === 'signup_required';
    const allowed = !requiresAuth || isAuthenticated;

    return NextResponse.json({
      success: true,
      toolId: slug,
      accessMode,
      requiresAuth,
      isAuthenticated,
      allowed,
      userId,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || 'Error checking tool access' },
      { status: 500 }
    );
  }
}

