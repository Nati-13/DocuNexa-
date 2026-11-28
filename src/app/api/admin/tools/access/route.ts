import { NextRequest, NextResponse } from 'next/server';
import { requireAdmin } from '@/lib/admin/auth';
import { logAdminAction } from '@/lib/admin/audit';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { ALL_TOOLS } from '@/config/tools';
import { ToolAccessMode } from '@/lib/supabase/types';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    await requireAdmin();
    const admin = createAdminSupabaseClient();

    const { data: dbSettings, error } = await admin
      .from('tool_access_settings')
      .select('*');

    if (error) {
      console.error('[AdminToolAccess] Error loading settings:', error);
    }

    const settingsMap = new Map<string, { access_mode: ToolAccessMode; updated_at?: string }>();
    for (const s of dbSettings || []) {
      settingsMap.set((s.tool_id || '').toLowerCase().trim(), s);
    }

    // Merge static tool catalog with persistent database access modes
    const tools = ALL_TOOLS.map((t) => {
      const dbRecord = settingsMap.get(t.id.toLowerCase().trim()) || settingsMap.get(t.slug.toLowerCase().trim());
      const accessMode: ToolAccessMode = dbRecord?.access_mode || 'public';

      return {
        id: t.id,
        name: t.name,
        slug: t.slug,
        category: t.category,
        description: t.description,
        badge: t.badge,
        isFlagship: Boolean(t.isFlagship),
        accessMode,
        updatedAt: dbRecord?.updated_at || null,
      };
    });

    return NextResponse.json({
      success: true,
      tools,
      totalCount: tools.length,
      publicCount: tools.filter((t) => t.accessMode === 'public').length,
      signupRequiredCount: tools.filter((t) => t.accessMode === 'signup_required').length,
    });
  } catch (err: any) {
    const status = err.statusCode || 500;
    return NextResponse.json(
      { error: err.message || 'Unauthorized or error loading tool settings' },
      { status }
    );
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const { profile: adminProfile, adminUserId } = await requireAdmin();
    const body = await req.json().catch(() => ({}));

    const rawToolId = body?.toolId || body?.tool_id;
    const rawAccessMode = body?.accessMode || body?.access_mode;
    const description = body?.description || null;

    if (!rawToolId || typeof rawToolId !== 'string') {
      return NextResponse.json(
        { error: 'Valid tool identifier is required.', code: 'INVALID_TOOL_ID' },
        { status: 400 }
      );
    }

    const toolId = rawToolId.toLowerCase().trim();
    const accessMode: ToolAccessMode = rawAccessMode === 'signup_required' ? 'signup_required' : 'public';

    // Verify tool exists in catalog
    const toolExists = ALL_TOOLS.some(
      (t) => t.id.toLowerCase() === toolId || t.slug.toLowerCase() === toolId
    );

    if (!toolExists) {
      return NextResponse.json(
        { error: `Tool "${toolId}" is not recognized in the system catalog.`, code: 'UNKNOWN_TOOL' },
        { status: 400 }
      );
    }

    const admin = createAdminSupabaseClient();
    const nowIso = new Date().toISOString();

    // Execute atomic stored procedure or atomic upsert
    let previousMode: string = 'public';
    try {
      const { data: existing } = await admin
        .from('tool_access_settings')
        .select('access_mode')
        .eq('tool_id', toolId)
        .single();
      if (existing?.access_mode) {
        previousMode = existing.access_mode;
      }
    } catch {
      // Ignored
    }

    // Upsert tool access setting
    const { data: updated, error: upsertErr } = await admin
      .from('tool_access_settings')
      .upsert({
        tool_id: toolId,
        access_mode: accessMode,
        description: description,
        updated_by: adminUserId,
        updated_at: nowIso,
      }, { onConflict: 'tool_id' })
      .select('*')
      .single();

    if (upsertErr) {
      console.error('[AdminToolAccess] Upsert error:', upsertErr);
      return NextResponse.json(
        { error: upsertErr.message || 'Failed to update tool access setting.' },
        { status: 500 }
      );
    }

    // Write audit log
    await logAdminAction({
      adminUserId,
      action: 'tool_access_mode_updated',
      metadata: {
        toolId,
        previousAccessMode: previousMode,
        newAccessMode: accessMode,
        updatedBy: adminProfile.email,
      },
    });

    return NextResponse.json({
      success: true,
      toolId,
      accessMode,
      updatedAt: nowIso,
      message: `Tool "${toolId}" access mode updated to "${accessMode}".`,
    });
  } catch (err: any) {
    const status = err.statusCode || 500;
    return NextResponse.json(
      { error: err.message || 'Unauthorized or error updating tool access setting' },
      { status }
    );
  }
}

