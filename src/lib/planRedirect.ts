import { sanitizeReturnTo } from '@/lib/security/redirect';

export interface PlanUpgradeRedirectContext {
  required?: string | null;
  feature?: string | null;
  redirect?: string | null;
}

const PRO_PLAN_IDS = new Set(['weekly_pro', 'monthly_pro', 'yearly_pro']);
const SAFE_TOOL_ROUTE = /^\/tools\/[a-z0-9-]+$/;

/**
 * Only the explicit PDF Intelligence upgrade flow may preserve a tool return
 * path. The target is sanitized and restricted to a concrete tool route.
 */
export function getPdfIntelligenceReturnPath(
  context: PlanUpgradeRedirectContext
): string | null {
  if (context.required !== 'pro' || context.feature !== 'pdf-intelligence') {
    return null;
  }

  const target = sanitizeReturnTo(context.redirect, '/account');
  return SAFE_TOOL_ROUTE.test(target) ? target : null;
}

export function isPdfIntelligenceUpgradeContext(
  context: PlanUpgradeRedirectContext
): boolean {
  return getPdfIntelligenceReturnPath(context) !== null;
}

/**
 * Preserve the requesting tool while a visitor signs in or accepts terms
 * before checkout. URLSearchParams encodes each value exactly once.
 */
export function buildPlanSelectionReturnTarget(
  planId: string,
  couponCode: string | undefined,
  context: PlanUpgradeRedirectContext
): string {
  const query = new URLSearchParams();
  query.set('checkout', planId);

  if (couponCode?.trim()) {
    query.set('coupon', couponCode.trim());
  }

  const returnPath = getPdfIntelligenceReturnPath(context);
  if (returnPath) {
    query.set('required', 'pro');
    query.set('feature', 'pdf-intelligence');
    query.set('redirect', returnPath);
  }

  return `/choose-plan?${query.toString()}`;
}

/**
 * Return to the original feature only after a Pro plan was actually selected.
 * Standard, Free, unknown, or invalid upgrade contexts return to the account.
 */
export function resolvePlanCompletionDestination(
  context: PlanUpgradeRedirectContext,
  planId: string | null | undefined
): string {
  const normalizedPlan = (planId || '').toLowerCase().trim();
  if (!PRO_PLAN_IDS.has(normalizedPlan)) {
    return '/account';
  }

  return getPdfIntelligenceReturnPath(context) || '/account';
}
