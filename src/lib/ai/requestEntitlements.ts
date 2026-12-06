import { createServerSupabaseClient } from '@/lib/supabase/server';
import { getClientIp, hashClientIdentifier } from '@/lib/security/rateLimit';
import { isMissingSupabaseSessionError, resolveQuotaTier } from '@/lib/tools/toolUsagePolicy';

export type AiSubscriptionTier = 'free' | 'standard' | 'pro' | 'lifetime';

export interface AiRequesterEntitlement {
  userId: string;
  planId: AiSubscriptionTier;
  authenticated: boolean;
}

/**
 * Resolve AI accounting identity and subscription tier exclusively from the
 * server-verified Supabase session/profile. Never trust x-user-id/x-plan-id.
 * Public anonymous AI usage is assigned a hashed IP actor key and Free tier.
 */
export async function getAiRequesterEntitlement(req: Request): Promise<AiRequesterEntitlement> {
  const supabase = await createServerSupabaseClient();
  const { data: { user }, error: authError } = await supabase.auth.getUser();

  if (authError && !isMissingSupabaseSessionError(authError)) {
    throw new Error('AI account verification is temporarily unavailable.');
  }

  if (!user) {
    return {
      userId: 'anonymous:' + hashClientIdentifier(getClientIp(req), 'docunexa-ai-token-actor'),
      planId: 'free',
      authenticated: false,
    };
  }

  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('plan, subscription_expires_at, is_lifetime_ad_free')
    .eq('id', user.id)
    .maybeSingle();

  if (profileError || !profile) {
    throw new Error('AI subscription could not be verified. Please retry when account services are available.');
  }

  return {
    userId: user.id,
    planId: resolveQuotaTier(profile),
    authenticated: true,
  };
}
