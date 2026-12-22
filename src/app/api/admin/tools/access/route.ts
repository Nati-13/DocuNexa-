import { NextRequest, NextResponse } from 'next/server';
import { requireAdminPermission } from '@/lib/admin/auth';
import { logAdminAction } from '@/lib/admin/audit';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { ALL_TOOLS } from '@/config/tools';
import { ToolAccessMode } from '@/lib/supabase/types';
import { guardApiRequest } from '@/lib/security/apiGuard';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export const dynamic = 'force-dynamic';

async function toolAccessUnavailable(input: {
  requestId: string;
  code: string;
  message: string;
  databaseCode?: string;
}): Promise<NextResponse> {
  await recordSystemError({
    source: 'database',
    severity: 'error',
    code: input.code,
    message: input.message,
    route: '/api/admin/tools/access',
    requestId: input.requestId,
    details: input.databaseCode ? { databaseCode: input.databaseCode } : undefined,
  });
  return NextResponse.json(
    { error: 'Tool access settings are temporarily unavailable. Please retry.' },
    { status: 503 },
  );
}

export async function GET(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['GET'],
    rateLimitAction: 'admin-tool-access-read',
    maxRequests: 60,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    await requireAdminPermission('tools.view');
    const admin = createAdminSupabaseClient();

    const { data: dbSettings, error } = await admin
      .from('tool_access_settings')
      .select('*');

    if (error) {
      return toolAccessUnavailable({
        requestId,
        code: 'ADMIN_TOOL_ACCESS_SETTINGS_READ_FAILED',
        message: 'The Admin tool-access settings query failed.',
        databaseCode: error.code || 'TOOL_ACCESS_SETTINGS_READ_FAILED',
      });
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
    const status = err?.statusCode === 401 || err?.statusCode === 403 ? err.statusCode : 500;
    if (status === 500) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_TOOL_ACCESS_SETTINGS_READ_EXCEPTION',
        message: 'The Admin tool-access settings endpoint failed unexpectedly.',
        route: '/api/admin/tools/access',
        requestId,
        details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
      });
    }
    return NextResponse.json(
      { error: status === 500 ? 'Unable to load tool access settings.' : (err.message || 'Access denied.') },
      { status }
    );
  }
}

export async function PATCH(req: NextRequest) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['PATCH'],
    maxBodyBytes: 16 * 1024,
    rateLimitAction: 'admin-tool-access-update',
    maxRequests: 20,
    windowSeconds: 60,
  });
  if (errorResponse) return errorResponse;

  try {
    const { profile: adminProfile, adminUserId } = await requireAdminPermission('tools.manage');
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
    if (rawAccessMode !== 'public' && rawAccessMode !== 'signup_required') {
      return NextResponse.json(
        { error: 'Access mode must be exactly "public" or "signup_required".', code: 'INVALID_ACCESS_MODE' },
        { status: 400 }
      );
    }
    const accessMode = rawAccessMode as ToolAccessMode;

    if (body?.description !== undefined &&
      body.description !== null &&
      (typeof body.description !== 'string' || body.description.length > 500)) {
      return NextResponse.json(
        { error: 'Description must be text no longer than 500 characters.', code: 'INVALID_DESCRIPTION' },
        { status: 400 }
      );
    }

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

    // Read the exact prior setting. A database failure must not be treated
    // as an absent row, otherwise the audit log would record a fabricated mode.
    const { data: existing, error: existingError } = await admin
      .from('tool_access_settings')
      .select('access_mode')
      .eq('tool_id', toolId)
      .maybeSingle();

    if (existingError) {
      return toolAccessUnavailable({
        requestId,
        code: 'ADMIN_TOOL_ACCESS_PREVIOUS_MODE_LOOKUP_FAILED',
        message: 'The previous tool-access mode could not be read before updating.',
        databaseCode: existingError.code || 'PREVIOUS_ACCESS_MODE_LOOKUP_FAILED',
      });
    }

    const previousMode: string = existing?.access_mode || 'public';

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

    if (upsertErr || !updated) {
      return toolAccessUnavailable({
        requestId,
        code: 'ADMIN_TOOL_ACCESS_UPSERT_FAILED',
        message: 'The Admin tool-access setting could not be persisted.',
        databaseCode: upsertErr?.code || 'TOOL_ACCESS_UPSERT_FAILED',
      });
    }

    // Write audit log
    await logAdminAction({
      adminUserId,
      action: 'tool_access_mode_updated',
      metadata: {
        toolId,
        previousAccessMode: previousMode,
        newAccessMode: accessMode,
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
    const status = err?.statusCode === 401 || err?.statusCode === 403 ? err.statusCode : 500;
    if (status === 500) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'ADMIN_TOOL_ACCESS_UPDATE_EXCEPTION',
        message: 'The Admin tool-access update endpoint failed unexpectedly.',
        route: '/api/admin/tools/access',
        requestId,
        details: { errorType: err instanceof Error ? err.name : 'UNKNOWN' },
      });
    }
    return NextResponse.json(
      { error: status === 500 ? 'Unable to update tool access settings.' : (err.message || 'Access denied.') },
      { status }
    );
  }
}

