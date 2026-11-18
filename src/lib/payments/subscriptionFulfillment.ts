/**
 * DocuNexa — Subscription & Plan Fulfillment Helper
 * Safely elevates user profiles upon confirmed payment, computing exact
 * expiration timestamps and preserving grandfathered Lifetime Ad-Free accounts.
 */

import { PlanId, getPlan, calculateSubscriptionExpiration } from '@/lib/planCatalog';

export async function fulfillPaymentOrder(
  adminSupabase: any,
  userId: string,
  productOrPlan: string,
  nowIso = new Date().toISOString()
): Promise<{ plan: string; expiresAt: string | null; isLifetime?: boolean }> {
  let currentPlan = 'free';
  let currentExpires: string | null = null;
  let isLifetime = false;

  try {
    const { data: currentProfile } = await adminSupabase
      .from('profiles')
      .select('plan, subscription_expires_at, is_lifetime_ad_free')
      .eq('id', userId)
      .single();

    if (currentProfile) {
      currentPlan = currentProfile.plan || 'free';
      currentExpires = currentProfile.subscription_expires_at || null;
      isLifetime = Boolean(currentProfile.is_lifetime_ad_free || currentPlan === 'ad_free');
    }
  } catch {
    // ignore
  }

  const planId = (productOrPlan as PlanId) || 'ad_free';
  const planDef = getPlan(planId);
  if (planDef.id === 'ad_free') {
    isLifetime = true;
  }

  const nowMs = new Date(nowIso).getTime();
  const currentExpiresMs = currentExpires ? new Date(currentExpires).getTime() : 0;
  const isCurrentlyActive = currentExpiresMs > nowMs;
  const isCurrentPro = isCurrentlyActive && (currentPlan === 'weekly_pro' || currentPlan === 'monthly_pro' || currentPlan === 'yearly_pro');

  let finalPlan = planDef.id;
  let finalExpires: string | null = null;

  // 1. Pro downgrade protection: Never downgrade an active Pro plan when customer purchases standard
  if (isCurrentPro && !planDef.isPro) {
    finalPlan = currentPlan as PlanId;
  }

  // 2. Lifetime preservation: If user has lifetime ad-free and purchases standard, maintain ad_free / permanent access
  if (isLifetime && !planDef.isPro && !isCurrentPro) {
    finalPlan = 'ad_free';
    finalExpires = null;
  } else if (planDef.durationDays > 0) {
    // 3. Expiry calculation: extend if active, otherwise restart from now
    const baseMs = isCurrentlyActive ? currentExpiresMs : nowMs;
    finalExpires = new Date(baseMs + planDef.durationDays * 24 * 60 * 60 * 1000).toISOString();
  }

  const updatePayload: Record<string, any> = {
    plan: finalPlan,
    updated_at: nowIso,
  };

  if (isLifetime) {
    updatePayload.is_lifetime_ad_free = true;
  }

  if (finalExpires !== undefined) {
    updatePayload.subscription_expires_at = finalExpires;
  }
  updatePayload.subscription_started_at = isCurrentlyActive ? undefined : nowIso;

  try {
    await adminSupabase
      .from('profiles')
      .update(updatePayload)
      .eq('id', userId);
  } catch {
    // Fallback if schema columns missing
    await adminSupabase
      .from('profiles')
      .update({ plan: finalPlan, updated_at: nowIso })
      .eq('id', userId);
  }

  return { plan: finalPlan, expiresAt: finalExpires, isLifetime };
}

