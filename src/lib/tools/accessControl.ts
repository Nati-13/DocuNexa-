import { createAdminSupabaseClient, createServerSupabaseClient, getCurrentProfile } from '@/lib/supabase/server';
import { isUserAdmin } from '@/lib/admin/auth';
import { ToolAccessMode, DbToolAccessSetting } from '@/lib/supabase/types';
import { ALL_TOOLS } from '@/config/tools';
import { resolveToolAccessMode } from './toolAccessPolicy';
import { hasProTestAccess, requiresProTestAccess } from './featureEntitlements';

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
 * This map is for admin display; execution routes use getToolAccessMode below.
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
    // Keep the admin display fallback; execution authorization is fail-closed below.
  }

  return map;
}

/**
 * Returns the effective access mode ('public' | 'signup_required') for a given
 * tool ID or slug. An absent row means the tool uses the documented public
 * default. A database error or invalid stored value fails closed.
 */
export async function getToolAccessMode(toolIdOrSlug: string): Promise<ToolAccessMode> {
  const normalized = (toolIdOrSlug || '').toLowerCase().trim();
  if (!normalized) return 'signup_required';

  try {
    const admin = createAdminSupabaseClient();
    const { data, error } = await admin
      .from('tool_access_settings')
      .select('access_mode')
      .eq('tool_id', normalized)
      .maybeSingle();

    return resolveToolAccessMode({ data, error });
  } catch {
    // Do not convert service/configuration failures into public guest access.
    return 'signup_required';
  }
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
  requiresPro?: boolean;
  error?: string;
  code?: string;
}> {
  const normalized = (toolIdOrSlug || '').toLowerCase().trim();
  const tool = ALL_TOOLS.find(
    (candidate) =>
      candidate.id.toLowerCase().trim() === normalized ||
      candidate.slug.toLowerCase().trim() === normalized
  );

  if (!tool || tool.isHidden || tool.status === 'hidden') {
    return {
      allowed: false,
      toolId: normalized,
      accessMode: 'signup_required',
      requiresPro: false,
      error: 'This PDF tool is not available.',
      code: 'UNKNOWN_TOOL',
    };
  }

  const requiresPro = requiresProTestAccess(tool.category);
  const accessMode = await getToolAccessMode(normalized);

  // Public tools may run as a guest, but a verified signed-in user must
  // still be identified so their subscription-specific daily allowance applies.
  try {
    const supabase = await createServerSupabaseClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (accessMode === 'signup_required' && (error || !user)) {
      return {
        allowed: false,
        toolId: normalized,
        accessMode: 'signup_required',
        requiresPro,
        error: 'Sign in or create an account to use this tool.',
        code: 'SIGNUP_REQUIRED',
      };
    }

    if (requiresPro) {
      if (error || !user) {
        return {
          allowed: false,
          toolId: normalized,
          accessMode,
          requiresPro: true,
          error: 'Sign in with an account that has an active Pro subscription to use PDF Intelligence during testing.',
          code: 'SIGNUP_REQUIRED',
        };
      }

      const profile = await getCurrentProfile();
      if (!profile || profile.id !== user.id) {
        return {
          allowed: false,
          toolId: normalized,
          accessMode,
          userId: user.id,
          requiresPro: true,
          error: 'We could not verify your subscription. PDF Intelligence access is blocked until your account can be verified.',
          code: 'PRO_ACCESS_VERIFICATION_FAILED',
        };
      }

      const isAdmin = await isUserAdmin(profile.id);
      if (!hasProTestAccess(profile, isAdmin)) {
        return {
          allowed: false,
          toolId: normalized,
          accessMode,
          userId: user.id,
          requiresPro: true,
          error: 'PDF Intelligence is currently restricted to active Pro subscribers and administrators while these tools are being tested.',
          code: 'PRO_REQUIRED',
        };
      }
    }

    return {
      allowed: accessMode === 'public' || Boolean(user && !error),
      toolId: normalized,
      accessMode,
      userId: !error && user ? user.id : null,
      requiresPro,
    };
  } catch {
    // Pro-test tools always fail closed if auth or entitlement verification fails.
    if (requiresPro) {
      return {
        allowed: false,
        toolId: normalized,
        accessMode: 'signup_required',
        requiresPro: true,
        error: 'Unable to verify your Pro/Admin entitlement. PDF Intelligence access is temporarily blocked.',
        code: 'PRO_ACCESS_VERIFICATION_FAILED',
      };
    }

    if (accessMode === 'public') {
      return {
        allowed: true,
        toolId: normalized,
        accessMode: 'public',
        userId: null,
        requiresPro: false,
      };
    }
    return {
      allowed: false,
      toolId: normalized,
      accessMode: 'signup_required',
      requiresPro: false,
      error: 'Unable to verify authentication. Please sign in.',
      code: 'AUTH_VERIFICATION_FAILED',
    };
  }
}
