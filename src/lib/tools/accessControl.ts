import { createAdminSupabaseClient, createServerSupabaseClient } from '@/lib/supabase/server';
import { ToolAccessMode, DbToolAccessSetting } from '@/lib/supabase/types';
import { ALL_TOOLS } from '@/config/tools';

export interface ToolAccessInfo {
  toolId: string;
  name: string;
  slug: string;
  category: string;
  description: string;
  accessMode: ToolAccessMode;
  updatedAt?: string;
  updatedBy?: string | null;
}

/**
 * Retrieves access mode map for all tools from database.
 * Default access mode is 'public' for any unconfigured tool.
 */
export async function getAllToolAccessSettings(): Promise<Map<string, ToolAccessMode>> {
  const map = new Map<string, ToolAccessMode>();
  // Default all known tools to 'public'
  for (const t of ALL_TOOLS) {
    map.set(t.id, 'public');
    map.set(t.slug, 'public');
  }

  try {
    const admin = createAdminSupabaseClient();
    const { data, error } = await admin
      .from('tool_access_settings')
      .select('tool_id, access_mode');

    if (!error && data) {
      for (const row of data as { tool_id: string; access_mode: ToolAccessMode }[]) {
        map.set(row.tool_id.toLowerCase().trim(), row.access_mode);
      }
    }
  } catch {
    // Fall back to default 'public' on database read error
  }

  return map;
}

/**
 * Returns the effective access mode ('public' | 'signup_required') for a given tool ID or slug.
 * Existing tools remain public by default.
 */
export async function getToolAccessMode(toolIdOrSlug: string): Promise<ToolAccessMode> {
  const normalized = (toolIdOrSlug || '').toLowerCase().trim();
  if (!normalized) return 'public';

  try {
    const admin = createAdminSupabaseClient();
    const { data, error } = await admin
      .from('tool_access_settings')
      .select('access_mode')
      .eq('tool_id', normalized)
      .single();

    if (!error && data?.access_mode) {
      return data.access_mode as ToolAccessMode;
    }
  } catch {
    // Default to 'public' on any lookup failure
  }

  return 'public';
}

/**
 * Server-side verification of tool access using verified Supabase authentication.
 * Protects associated API routes and operations.
 */
export async function verifyServerToolAccess(toolIdOrSlug: string): Promise<{
  allowed: boolean;
  toolId: string;
  accessMode: ToolAccessMode;
  userId?: string | null;
  error?: string;
  code?: string;
}> {
  const normalized = (toolIdOrSlug || '').toLowerCase().trim();
  const accessMode = await getToolAccessMode(normalized);

  if (accessMode === 'public') {
    return {
      allowed: true,
      toolId: normalized,
      accessMode: 'public',
    };
  }

  // signup_required: enforce verified Supabase authentication
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      return {
        allowed: false,
        toolId: normalized,
        accessMode: 'signup_required',
        error: 'Sign in or create an account to use this tool.',
        code: 'SIGNUP_REQUIRED',
      };
    }

    return {
      allowed: true,
      toolId: normalized,
      accessMode: 'signup_required',
      userId: user.id,
    };
  } catch {
    return {
      allowed: false,
      toolId: normalized,
      accessMode: 'signup_required',
      error: 'Unable to verify authentication. Please sign in.',
      code: 'AUTH_VERIFICATION_FAILED',
    };
  }
}

