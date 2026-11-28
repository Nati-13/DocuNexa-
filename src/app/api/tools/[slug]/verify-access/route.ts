import { NextRequest, NextResponse } from 'next/server';
import { verifyServerToolAccess } from '@/lib/tools/accessControl';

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
        },
        { status: 401 }
      );
    }

    return NextResponse.json({
      success: true,
      allowed: true,
      toolId: access.toolId,
      accessMode: access.accessMode,
      userId: access.userId || null,
    });
  } catch (err: any) {
    return NextResponse.json(
      { error: err.message || 'Error verifying tool access' },
      { status: 500 }
    );
  }
}

