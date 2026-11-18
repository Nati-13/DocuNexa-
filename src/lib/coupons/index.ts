import { DbCoupon, CouponDiscountType } from '@/lib/supabase/types';
import { parseExactUsdt, roundMicroUnitsTo4Decimals } from '@/lib/payments/bybit';
import { createAdminSupabaseClient } from '@/lib/supabase/server';
import { getPlan, PlanId } from '@/lib/planCatalog';
import {
  AD_FREE_BASE_PRICE_USD,
  AD_FREE_BASE_MICRO,
  ACTIVE_SUBSCRIPTION_COUPON_PLANS,
  ALL_ELIGIBLE_COUPON_PLANS,
  EligibleCouponPlan,
  COUPON_PLAN_LABELS,
  isValidCouponPlanId,
  validateApplicablePlanIds,
} from './plans';

export * from './plans';

export interface CouponDiscountCalculation {
  valid: boolean;
  error?: string;
  originalAmountUsd: string;
  discountAmountUsdt: string;
  finalAmountUsdt: string;
  discountType: CouponDiscountType;
  discountValue: string;
  formattedDiscount: string;
}

export interface CouponValidationResult {
  valid: boolean;
  error?: string;
  code?: string;
  coupon?: DbCoupon;
  calculation?: CouponDiscountCalculation;
}

/**
 * Normalizes a coupon code: trims whitespace and converts to uppercase.
 */
export function normalizeCouponCode(code: string): string {
  if (!code || typeof code !== 'string') return '';
  return code.trim().toUpperCase();
}

/**
 * Validates whether a coupon code matches the allowed character set:
 * A-Z, 0-9, dash (-), underscore (_), length between 2 and 30.
 * Spaces are disallowed.
 */
export function isValidCouponCodeFormat(code: string): boolean {
  if (!code || typeof code !== 'string') return false;
  const normalized = normalizeCouponCode(code);
  return /^[A-Z0-9_-]{2,30}$/.test(normalized);
}

/**
 * Formats a micro-unit integer to a standard 6-decimal string.
 */
export function formatMicroUnits(micro: bigint): string {
  const isNegative = micro < 0n;
  const absMicro = isNegative ? -micro : micro;
  const intPart = absMicro / 1000000n;
  const fracPart = (absMicro % 1000000n).toString().padStart(6, '0');
  return `${isNegative ? '-' : ''}${intPart}.${fracPart}`;
}

/**
 * Calculates discount and final payable amount using exact integer micro-units.
 * Strictly avoids IEEE-754 floating point arithmetic.
 *
 * Rules:
 * - Base price is 2.000000 USD (Ad-Free).
 * - Percentage discount: Allowed 0% - 99%. Final amount must remain > 0.
 * - Fixed USDT discount: Must be > 0 and < 2.00 USDT. Final amount must remain > 0.
 */
export function calculateCouponDiscount(
  discountType: CouponDiscountType,
  discountValue: string | number,
  baseAmountUsd: string | number = AD_FREE_BASE_PRICE_USD
): CouponDiscountCalculation {
  const baseParsed = parseExactUsdt(baseAmountUsd);
  if (!baseParsed.valid || baseParsed.microUnits <= 0n) {
    return {
      valid: false,
      error: 'Invalid base price for discount calculation.',
      originalAmountUsd: '2.000000',
      discountAmountUsdt: '0.000000',
      finalAmountUsdt: '2.000000',
      discountType,
      discountValue: String(discountValue),
      formattedDiscount: '0',
    };
  }

  let baseMicro = baseParsed.microUnits;
  if (baseMicro % 100n !== 0n) {
    baseMicro = roundMicroUnitsTo4Decimals(baseMicro);
  }
  let discountMicro = 0n;
  let formattedDiscount = '';

  if (discountType === 'percent') {
    const parsedPercent = parseExactUsdt(discountValue);
    if (!parsedPercent.valid) {
      return {
        valid: false,
        error: 'Invalid percentage discount value.',
        originalAmountUsd: formatMicroUnits(baseMicro),
        discountAmountUsdt: '0.000000',
        finalAmountUsdt: formatMicroUnits(baseMicro),
        discountType,
        discountValue: String(discountValue),
        formattedDiscount: '0%',
      };
    }

    // Percent bounds check: must be > 0 and <= 100%
    // In micro-units: 1% = 1_000_000n, 100% = 100_000_000n
    if (parsedPercent.microUnits <= 0n || parsedPercent.microUnits > 100000000n) {
      return {
        valid: false,
        error: 'Percentage discount must be between 1% and 100%.',
        originalAmountUsd: formatMicroUnits(baseMicro),
        discountAmountUsdt: '0.000000',
        finalAmountUsdt: formatMicroUnits(baseMicro),
        discountType,
        discountValue: String(discountValue),
        formattedDiscount: '0%',
      };
    }

    // Exact arithmetic: discountMicro = (baseMicro * percentMicro) / 100_000_000n
    discountMicro = (baseMicro * parsedPercent.microUnits) / 100000000n;
    // Deterministic round-half-up if discount produces > 4 decimal places
    if (discountMicro % 100n !== 0n) {
      discountMicro = roundMicroUnitsTo4Decimals(discountMicro);
    }
    formattedDiscount = `${(Number(parsedPercent.microUnits) / 1000000).toFixed(0)}% off`;
  } else if (discountType === 'fixed_usdt') {
    const parsedFixed = parseExactUsdt(discountValue);
    if (!parsedFixed.valid) {
      return {
        valid: false,
        error: 'Invalid fixed USDT discount value.',
        originalAmountUsd: formatMicroUnits(baseMicro),
        discountAmountUsdt: '0.000000',
        finalAmountUsdt: formatMicroUnits(baseMicro),
        discountType,
        discountValue: String(discountValue),
        formattedDiscount: '0 USDT',
      };
    }

    // Fixed bounds check: must be > 0 and < baseMicro
    if (parsedFixed.microUnits <= 0n || parsedFixed.microUnits >= baseMicro) {
      return {
        valid: false,
        error: `Fixed discount must be greater than 0 and less than ${formatMicroUnits(baseMicro)} USD.`,
        originalAmountUsd: formatMicroUnits(baseMicro),
        discountAmountUsdt: '0.000000',
        finalAmountUsdt: formatMicroUnits(baseMicro),
        discountType,
        discountValue: String(discountValue),
        formattedDiscount: '0 USDT',
      };
    }

    discountMicro = parsedFixed.microUnits;
    if (discountMicro % 100n !== 0n) {
      discountMicro = roundMicroUnitsTo4Decimals(discountMicro);
    }
    formattedDiscount = `${formatMicroUnits(discountMicro)} USDT off`;
  } else {
    return {
      valid: false,
      error: 'Unsupported coupon discount type.',
      originalAmountUsd: formatMicroUnits(baseMicro),
      discountAmountUsdt: '0.000000',
      finalAmountUsdt: formatMicroUnits(baseMicro),
      discountType,
      discountValue: String(discountValue),
      formattedDiscount: '0',
    };
  }

  const finalMicro = baseMicro - discountMicro;

  // Final amount must never be negative (can be exactly 0 for 100% complimentary discounts)
  if (finalMicro < 0n) {
    return {
      valid: false,
      error: 'The discount cannot exceed the base price.',
      originalAmountUsd: formatMicroUnits(baseMicro),
      discountAmountUsdt: '0.000000',
      finalAmountUsdt: formatMicroUnits(baseMicro),
      discountType,
      discountValue: String(discountValue),
      formattedDiscount,
    };
  }

  return {
    valid: true,
    originalAmountUsd: formatMicroUnits(baseMicro),
    discountAmountUsdt: formatMicroUnits(discountMicro),
    finalAmountUsdt: formatMicroUnits(finalMicro),
    discountType,
    discountValue: String(discountValue),
    formattedDiscount,
  };
}

/**
 * Server-side evaluation of coupon validity against business rules, dates, redemption limits,
 * and plan applicability restrictions.
 */
export async function validateCouponForUser(
  rawCode: string,
  userId: string,
  options?: {
    planId?: string | null;
    baseAmountUsd?: string | number | null;
  }
): Promise<CouponValidationResult> {
  const code = normalizeCouponCode(rawCode);
  if (!code || !isValidCouponCodeFormat(code)) {
    return {
      valid: false,
      error: 'This coupon code is invalid or unavailable.',
    };
  }

  const admin = createAdminSupabaseClient();

  // Query coupon record from database
  const { data: coupon, error: couponError } = await admin
    .from('coupons')
    .select('*')
    .eq('code', code)
    .single();

  if (couponError || !coupon) {
    return {
      valid: false,
      error: 'This coupon code is invalid or does not exist.',
    };
  }

  const activeCoupon = coupon;

  // 1. Verify Active Status
  if (!activeCoupon.active) {
    return {
      valid: false,
      error: 'This coupon code is invalid or unavailable.',
    };
  }

  const nowMs = Date.now();

  // 2. Verify Start Date
  if (activeCoupon.starts_at) {
    const startsAtMs = new Date(activeCoupon.starts_at).getTime();
    if (nowMs < startsAtMs) {
      return {
        valid: false,
        error: 'This coupon code is not yet active.',
      };
    }
  }

  // 3. Verify Expiration Date
  if (activeCoupon.expires_at) {
    const expiresAtMs = new Date(activeCoupon.expires_at).getTime();
    if (nowMs >= expiresAtMs) {
      return {
        valid: false,
        error: 'This coupon has expired.',
      };
    }
  }

  // 4. Verify Global Redemption Limit
  if (activeCoupon.max_redemptions !== null && activeCoupon.max_redemptions !== undefined) {
    if (activeCoupon.redemption_count >= activeCoupon.max_redemptions) {
      return {
        valid: false,
        error: 'This coupon code has reached its maximum redemptions limit.',
      };
    }
  }

  // 5. Verify Per-User Redemption Limit across coupon_redemptions and confirmed orders
  const { count: userRedemptionsCount } = await admin
    .from('coupon_redemptions')
    .select('*', { count: 'exact', head: true })
    .eq('coupon_id', activeCoupon.id)
    .eq('user_id', userId);

  const { count: orderRedemptionsCount } = await admin
    .from('payment_orders')
    .select('*', { count: 'exact', head: true })
    .eq('coupon_code', activeCoupon.code)
    .eq('user_id', userId)
    .eq('status', 'confirmed');

  const totalUsedByUser = Math.max(userRedemptionsCount || 0, orderRedemptionsCount || 0);
  const perUserLimit = activeCoupon.max_redemptions_per_user || 1;
  if (totalUsedByUser >= perUserLimit) {
    return {
      valid: false,
      error: 'This coupon has already been used on your account.',
    };
  }

  // 5.B. Verify Maximum Unique Users Limit (Capacity Check)
  if (activeCoupon.max_unique_users !== null && activeCoupon.max_unique_users !== undefined) {
    const userAlreadyRedeemed = (userRedemptionsCount || 0) > 0 || (orderRedemptionsCount || 0) > 0;

    if (!userAlreadyRedeemed) {
      const { data: redemptions } = await admin
        .from('coupon_redemptions')
        .select('user_id')
        .eq('coupon_id', activeCoupon.id);

      const uniqueUsersSet = new Set((redemptions || []).map((r: any) => r.user_id));

      const { data: activeOrders } = await admin
        .from('payment_orders')
        .select('user_id')
        .eq('coupon_id', activeCoupon.id)
        .in('status', ['pending', 'detected'])
        .gt('expires_at', new Date().toISOString());

      for (const po of activeOrders || []) {
        uniqueUsersSet.add((po as any).user_id);
      }

      if (!uniqueUsersSet.has(userId) && uniqueUsersSet.size >= activeCoupon.max_unique_users) {
        return {
          valid: false,
          error: 'This coupon code has reached its maximum unique user capacity.',
          code: 'COUPON_CAPACITY_EXHAUSTED',
        };
      }
    }
  }

  // 6. Verify Plan Applicability
  // NULL or empty applicable_plan_ids preserves unrestricted access across all plans
  if (
    activeCoupon.applicable_plan_ids &&
    Array.isArray(activeCoupon.applicable_plan_ids) &&
    activeCoupon.applicable_plan_ids.length > 0
  ) {
    if (options?.planId) {
      const cleanPlanId = options.planId.toLowerCase().trim();
      if (!activeCoupon.applicable_plan_ids.includes(cleanPlanId)) {
        const planLabel = COUPON_PLAN_LABELS[cleanPlanId as EligibleCouponPlan] || cleanPlanId;
        return {
          valid: false,
          error: `This coupon code is not valid for the selected plan (${planLabel}).`,
          code: 'COUPON_NOT_VALID_FOR_PLAN',
        };
      }
    }
  }

  // 7. Determine Base Price for Discount Calculation
  let basePriceToUse = AD_FREE_BASE_PRICE_USD;
  if (options?.baseAmountUsd !== undefined && options?.baseAmountUsd !== null) {
    basePriceToUse = String(options.baseAmountUsd);
  } else if (options?.planId) {
    const pDef = getPlan(options.planId);
    if (pDef && pDef.priceUsd > 0) {
      basePriceToUse = pDef.priceUsd.toFixed(6);
    }
  }

  // 8. Calculate Discount and Final Price
  const calculation = calculateCouponDiscount(
    activeCoupon.discount_type,
    activeCoupon.discount_value,
    basePriceToUse
  );

  if (!calculation.valid) {
    return {
      valid: false,
      error: calculation.error || 'Failed to calculate coupon discount.',
    };
  }

  return {
    valid: true,
    coupon: activeCoupon,
    calculation,
  };
}

/**
 * Generates a cryptographically secure random coupon code with prefix DOCU-
 * Uses unambiguous characters (excluding 0, 1, I, O) to prevent transcription confusion.
 */
export function generateSecureCouponCode(prefix = 'DOCU'): string {
  const chars = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  const array = new Uint8Array(6);
  if (typeof globalThis !== 'undefined' && globalThis.crypto?.getRandomValues) {
    globalThis.crypto.getRandomValues(array);
  } else {
    try {
      const nodeCrypto = require('crypto');
      const bytes = nodeCrypto.randomBytes(6);
      for (let i = 0; i < 6; i++) array[i] = bytes[i];
    } catch {
      // Fallback
      for (let i = 0; i < 6; i++) array[i] = Math.floor(Math.random() * 256);
    }
  }
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[array[i] % chars.length];
  }
  return `${prefix}-${code}`;
}

