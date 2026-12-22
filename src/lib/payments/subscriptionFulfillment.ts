/**
 * DocuNexa — Subscription & Plan Fulfillment Helper
 * Safely computes entitlement expiry and confirms the profile mutation actually persisted.
 */

import { PlanId, getPlan } from '@/lib/planCatalog';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export async function fulfillPaymentOrder(
  adminSupabase: any,
  userId: string,
  productOrPlan: string,
  nowIso = new Date().toISOString()
): Promise<{ plan: string; expiresAt: string | null; isLifetime?: boolean }> {
  if (!userId || typeof userId !== 'string') {
    throw new Error('SUBSCRIPTION_PROFILE_ID_REQUIRED');
  }

  const { data: currentProfile, error: profileReadError } = await adminSupabase
    .from('profiles')
    .select('plan, subscription_expires_at, is_lifetime_ad_free')
    .eq('id', userId)
    .maybeSingle();

  if (profileReadError || !currentProfile) {
    await recordSystemError({
      source: 'database',
      severity: 'critical',
      code: 'SUBSCRIPTION_FULFILLMENT_PROFILE_READ_FAILED',
      message: 'The subscription fulfillment profile could not be read.',
      route: '/internal/subscription-fulfillment',
      userId,
      details: {
        databaseCode: typeof profileReadError?.code === 'string'
          ? profileReadError.code
          : (currentProfile ? 'PROFILE_READ_FAILED' : 'PROFILE_ROW_MISSING'),
      },
    });
    throw new Error(profileReadError ? 'SUBSCRIPTION_PROFILE_READ_FAILED' : 'SUBSCRIPTION_PROFILE_NOT_FOUND');
  }

  const currentPlan = currentProfile.plan || 'free';
  const currentExpires: string | null = currentProfile.subscription_expires_at || null;
  let isLifetime = Boolean(currentProfile.is_lifetime_ad_free || currentPlan === 'ad_free');

  const planId = (productOrPlan as PlanId) || 'ad_free';
  const planDef = getPlan(planId);
  if (planDef.id === 'ad_free') {
    isLifetime = true;
  }

  const nowMs = new Date(nowIso).getTime();
  const currentExpiresMs = currentExpires ? new Date(currentExpires).getTime() : 0;
  const isCurrentlyActive = currentExpiresMs > nowMs;
  const isCurrentPro = isCurrentlyActive && (
    currentPlan === 'weekly_pro' ||
    currentPlan === 'monthly_pro' ||
    currentPlan === 'yearly_pro'
  );

  let finalPlan = planDef.id;
  let finalExpires: string | null = null;

  // Never downgrade an active Pro subscription after purchasing a standard plan.
  if (isCurrentPro && !planDef.isPro) {
    finalPlan = currentPlan as PlanId;
  }

  // Preserve lifetime ad-free access when the customer purchases another standard plan.
  if (isLifetime && !planDef.isPro && !isCurrentPro) {
    finalPlan = 'ad_free';
    finalExpires = null;
  } else if (planDef.durationDays > 0) {
    const baseMs = isCurrentlyActive ? currentExpiresMs : nowMs;
    finalExpires = new Date(baseMs + planDef.durationDays * 24 * 60 * 60 * 1000).toISOString();
  }

  const updatePayload: Record<string, any> = {
    plan: finalPlan,
    updated_at: nowIso,
    subscription_started_at: isCurrentlyActive ? undefined : nowIso,
  };

  if (isLifetime) {
    updatePayload.is_lifetime_ad_free = true;
  }
  updatePayload.subscription_expires_at = finalExpires;

  const { data: updatedProfile, error: updateError } = await adminSupabase
    .from('profiles')
    .update(updatePayload)
    .eq('id', userId)
    .select('id')
    .maybeSingle();

  if (updateError || !updatedProfile?.id) {
    await recordSystemError({
      source: 'database',
      severity: 'critical',
      code: 'SUBSCRIPTION_FULFILLMENT_PROFILE_UPDATE_FAILED',
      message: 'The subscription entitlement update did not persist to the profile row.',
      route: '/internal/subscription-fulfillment',
      userId,
      details: {
        databaseCode: typeof updateError?.code === 'string'
          ? updateError.code
          : (updatedProfile?.id ? 'PROFILE_UPDATE_FAILED' : 'PROFILE_UPDATE_AFFECTED_ZERO_ROWS'),
      },
    });
    throw new Error(updateError ? 'SUBSCRIPTION_PROFILE_UPDATE_FAILED' : 'SUBSCRIPTION_PROFILE_UPDATE_NOT_PERSISTED');
  }

  return { plan: finalPlan, expiresAt: finalExpires, isLifetime };
}
