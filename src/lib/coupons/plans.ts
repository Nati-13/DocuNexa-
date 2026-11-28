export const AD_FREE_BASE_PRICE_USD = '2.000000';
export const AD_FREE_BASE_MICRO = 2000000n; // 2.00 USDT in micro-units

export const ACTIVE_SUBSCRIPTION_COUPON_PLANS = [
  'weekly',
  'weekly_pro',
  'monthly',
  'monthly_pro',
  'yearly',
  'yearly_pro',
] as const;

export const ALL_ELIGIBLE_COUPON_PLANS = [
  'weekly',
  'weekly_pro',
  'monthly',
  'monthly_pro',
  'yearly',
  'yearly_pro',
  'ad_free',
] as const;

export type EligibleCouponPlan = (typeof ALL_ELIGIBLE_COUPON_PLANS)[number];

export const COUPON_PLAN_LABELS: Record<EligibleCouponPlan, string> = {
  weekly: 'Weekly',
  weekly_pro: 'Weekly Pro',
  monthly: 'Monthly',
  monthly_pro: 'Monthly Pro',
  yearly: 'Yearly',
  yearly_pro: 'Yearly Pro',
  ad_free: 'Ad-Free (Grandfathered)',
};

/**
 * Validates whether a plan ID is an eligible coupon plan.
 */
export function isValidCouponPlanId(planId: unknown): planId is EligibleCouponPlan {
  if (typeof planId !== 'string') return false;
  return (ALL_ELIGIBLE_COUPON_PLANS as readonly string[]).includes(planId.toLowerCase().trim());
}

/**
 * Validates and deduplicates an array of applicable plan IDs submitted by an admin.
 */
export function validateApplicablePlanIds(
  planIds: unknown
): { valid: boolean; error?: string; plans?: EligibleCouponPlan[] } {
  if (!Array.isArray(planIds) || planIds.length === 0) {
    return { valid: false, error: 'At least one applicable plan must be selected.' };
  }
  const cleanPlans: EligibleCouponPlan[] = [];
  for (const item of planIds) {
    if (!isValidCouponPlanId(item)) {
      return { valid: false, error: `Invalid plan identifier: ${String(item)}` };
    }
    const normalized = item.toLowerCase().trim() as EligibleCouponPlan;
    if (!cleanPlans.includes(normalized)) {
      cleanPlans.push(normalized);
    }
  }
  return { valid: true, plans: cleanPlans };
}

