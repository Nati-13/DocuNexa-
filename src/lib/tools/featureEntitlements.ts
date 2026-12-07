import { isUserPro } from '@/lib/planCatalog';
import type { Profile } from '@/lib/supabase/types';

/**
 * PDF Intelligence is intentionally a Pro/Admin-only test area.
 * Keep this category constant so the page layer and execution API share one rule.
 */
export const PRO_TEST_TOOL_CATEGORY = 'intelligence' as const;

export type ProTestProfile = Pick<Profile, 'plan' | 'subscription_expires_at'> | null | undefined;

export function requiresProTestAccess(category: string | null | undefined): boolean {
  return (category || '').toLowerCase().trim() === PRO_TEST_TOOL_CATEGORY;
}

/**
 * Admins may test the tools regardless of subscription.
 * Other users need an active Pro plan; expired and lifetime-ad-free-only plans
 * do not satisfy Pro entitlement.
 */
export function hasProTestAccess(profile: ProTestProfile, isAdmin: boolean): boolean {
  if (!profile) return false;
  return isAdmin || isUserPro(profile);
}
