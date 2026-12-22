import { NextResponse } from 'next/server';
import { getCurrentProfile, createAdminSupabaseClient, hasUserAcceptedCurrentTerms } from '@/lib/supabase/server';
import { generateUniquePaymentAmount, getBybitConfig, normalizeAmount, formatPaymentAmount } from '@/lib/payments/bybit';
import { getAptosConfig, isValidAptosAddress } from '@/lib/payments/aptos';
import { getTronConfig, isValidTronAddress } from '@/lib/payments/tron';
import { getPolygonUsdcConfig, isValidEvmAddress } from '@/lib/payments/polygonUsdc';
import { validateCouponForUser, normalizeCouponCode } from '@/lib/coupons';
import { CouponDiscountType, PaymentNetwork, PaymentCurrency } from '@/lib/supabase/types';
import { guardApiRequest, secureJsonResponse } from '@/lib/security/apiGuard';
import { getPlan, isPurchaseablePlan } from '@/lib/planCatalog';
import { fulfillPaymentOrder } from '@/lib/payments/subscriptionFulfillment';
import { recordSystemError } from '@/lib/monitoring/errorTracker';
import { isPaymentCheckoutAllowed } from '@/lib/payments/cryptoConfig';

export async function POST(req: Request) {
  const { errorResponse, requestId } = await guardApiRequest(req, {
    allowedMethods: ['POST'],
    maxBodyBytes: 16 * 1024,
    rateLimitAction: 'payment-create',
    maxRequests: 10,
    windowSeconds: 60,
  });

  if (errorResponse) {
    return errorResponse;
  }

  // Preview uses the isolated Staging database. Never accept real payments
  // or create payment orders on any Preview deployment.
  if (!isPaymentCheckoutAllowed()) {
    return secureJsonResponse(
      {
        success: false,
        code: 'CHECKOUT_DISABLED_IN_PREVIEW',
        error: 'Paid checkout is disabled in Preview/Beta. Do not send cryptocurrency to a test environment.',
      },
      { status: 503 },
      requestId,
    );
  }

  try {
    const profile = await getCurrentProfile();
    if (!profile) {
      return secureJsonResponse(
        { error: 'Please log in to upgrade to Ad-Free.' },
        { status: 401 },
        requestId
      );
    }

    const hasConsent = await hasUserAcceptedCurrentTerms(profile.id);
    if (!hasConsent) {
      return secureJsonResponse(
        {
          error: 'Please review and accept the current Terms of Service and Privacy Policy to proceed with checkout.',
          code: 'CONSENT_REQUIRED',
          redirect: '/accept-terms',
        },
        { status: 403 },
        requestId
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawCouponCode = body?.couponCode || body?.code;
    const rawProduct = (body?.product || '').toString().toLowerCase().trim();
    const requestedPlanId = (body?.plan || body?.planId || rawProduct || 'monthly').toString().toLowerCase().trim();

    // Reject standalone ad_free purchases even if directly called via API
    if (requestedPlanId === 'ad_free' || rawProduct === 'ad_free') {
      return secureJsonResponse(
        {
          error: 'The standalone $2 Ad-Free upgrade is no longer available for purchase. Please select an active subscription plan.',
          code: 'PLAN_RETIRED',
        },
        { status: 400 },
        requestId
      );
    }

    if (!isPurchaseablePlan(requestedPlanId)) {
      return secureJsonResponse(
        {
          error: 'Invalid or retired subscription plan selected. Please choose from Weekly, Monthly, or Yearly plans.',
          code: 'INVALID_PLAN',
        },
        { status: 400 },
        requestId
      );
    }

    const planDef = getPlan(requestedPlanId);

    if (profile.plan === 'ad_free' && !planDef.isPro) {
      return secureJsonResponse({
        success: true,
        alreadyPaid: true,
        message: 'Your account is already grandfathered with permanent Lifetime Ad-Free access.',
        redirect: '/account',
      }, { status: 200 }, requestId);
    }

    // Parse requested method, network, and currency
    const rawMethod = (body?.method || body?.paymentMethod || '').toString().toLowerCase().trim();
    const rawNetwork = (body?.network || '').toString().trim();
    const rawCurrency = (body?.currency || '').toString().toUpperCase().trim();

    let methodId: 'polygon_usdt' | 'aptos_usdt' | 'tron_usdt' | 'polygon_usdc' | 'bybit_uid';

    if (
      rawMethod === 'bybit_uid' ||
      rawMethod === 'bybit' ||
      rawMethod === 'uid' ||
      rawNetwork === 'Bybit_UID' ||
      rawNetwork === 'Bybit'
    ) {
      methodId = 'bybit_uid';
    } else if (
      rawMethod === 'tron_usdt' ||
      rawMethod === 'tron' ||
      rawMethod === 'trc20' ||
      rawNetwork === 'TRON'
    ) {
      methodId = 'tron_usdt';
    } else if (
      rawMethod === 'polygon_usdc' ||
      rawMethod === 'usdc' ||
      rawMethod === 'usdc_polygon' ||
      rawNetwork === 'Polygon_USDC' ||
      (rawNetwork === 'Polygon' && rawCurrency === 'USDC')
    ) {
      methodId = 'polygon_usdc';
    } else if (
      rawMethod === 'aptos_usdt' ||
      rawMethod === 'aptos' ||
      rawNetwork === 'Aptos'
    ) {
      methodId = 'aptos_usdt';
    } else if (
      rawMethod === 'polygon_usdt' ||
      rawNetwork === 'Polygon' ||
      !rawMethod
    ) {
      methodId = 'polygon_usdt';
    } else {
      return NextResponse.json(
        {
          error: `Unsupported payment method "${rawMethod || rawNetwork}". Active methods are USDT (Polygon), USDT (Aptos), USDT (TRON), USDC (Polygon), and Bybit UID (USDT).`,
          code: 'UNSUPPORTED_NETWORK',
        },
        { status: 400 }
      );
    }

    let requestedNetwork: PaymentNetwork;
    let requestedCurrency: PaymentCurrency;
    let destinationAddress: string;

    if (methodId === 'bybit_uid') {
      requestedNetwork = 'Bybit_UID';
      requestedCurrency = 'USDT';
      const { uid } = getBybitConfig();
      if (!uid || uid.trim().length === 0) {
        return NextResponse.json(
          {
            error: 'Bybit UID payments are temporarily unavailable. Please select another available payment method.',
            code: 'METHOD_UNAVAILABLE',
          },
          { status: 503 }
        );
      }
      destinationAddress = uid.trim();
    } else if (methodId === 'tron_usdt') {
      requestedNetwork = 'TRON';
      requestedCurrency = 'USDT';
      const tronConfig = getTronConfig();
      if (!tronConfig.isEnabled || !tronConfig.receivingAddress || !isValidTronAddress(tronConfig.receivingAddress)) {
        return NextResponse.json(
          {
            error: 'TRON TRC20 payments are temporarily unavailable. Missing configuration: USDT_TRC20_ADDRESS.',
            code: 'METHOD_UNAVAILABLE',
          },
          { status: 503 }
        );
      }
      destinationAddress = tronConfig.receivingAddress;
    } else if (methodId === 'polygon_usdc') {
      requestedNetwork = 'Polygon';
      requestedCurrency = 'USDC';
      const usdcConfig = getPolygonUsdcConfig();
      if (!usdcConfig.isEnabled || !usdcConfig.receivingAddress || !isValidEvmAddress(usdcConfig.receivingAddress)) {
        return NextResponse.json(
          {
            error: 'Polygon Native USDC payments are temporarily unavailable. Missing configuration: USDC_POLYGON_ADDRESS.',
            code: 'METHOD_UNAVAILABLE',
          },
          { status: 503 }
        );
      }
      destinationAddress = usdcConfig.receivingAddress;
    } else if (methodId === 'aptos_usdt') {
      requestedNetwork = 'Aptos';
      requestedCurrency = 'USDT';
      const aptosConfig = getAptosConfig();
      if (!aptosConfig.receivingAddress || !isValidAptosAddress(aptosConfig.receivingAddress)) {
        return NextResponse.json(
          {
            error: 'Aptos payments are temporarily unavailable. Missing configuration: APTOS_USDT_ADDRESS.',
            code: 'METHOD_UNAVAILABLE',
          },
          { status: 503 }
        );
      }
      destinationAddress = aptosConfig.receivingAddress;
    } else {
      requestedNetwork = 'Polygon';
      requestedCurrency = 'USDT';
      const { depositAddress } = getBybitConfig();
      if (!depositAddress || !isValidEvmAddress(depositAddress)) {
        return NextResponse.json(
          {
            error: 'Polygon USDT payments are temporarily unavailable. Please select another available payment method.',
            code: 'METHOD_UNAVAILABLE',
          },
          { status: 503 }
        );
      }
      destinationAddress = depositAddress;
    }

    let couponId: string | null = null;
    let couponCode: string | null = null;
    let discountType: CouponDiscountType | null = null;
    let discountAmountUsdt = '0.0000';
    let originalAmountUsd = planDef.priceUsd.toFixed(4);
    let finalAmountUsdt = planDef.priceUsd.toFixed(4);
    let formattedDiscount: string | null = null;

    // Strict server-side revalidation of coupon code
    if (rawCouponCode && typeof rawCouponCode === 'string' && rawCouponCode.trim().length > 0) {
      const normalizedCode = normalizeCouponCode(rawCouponCode);
      const validation = await validateCouponForUser(normalizedCode, profile.id, {
        planId: planDef.id,
        baseAmountUsd: planDef.priceUsd,
      });

      if (!validation.valid || !validation.coupon || !validation.calculation) {
        return NextResponse.json(
          {
            error: validation.error || 'This coupon code is invalid or unavailable.',
            code: validation.code || 'COUPON_INVALID',
          },
          { status: 400 }
        );
      }

      couponId = validation.coupon.id;
      couponCode = validation.coupon.code;
      discountType = validation.calculation.discountType;
      discountAmountUsdt = formatPaymentAmount(validation.calculation.discountAmountUsdt);
      originalAmountUsd = formatPaymentAmount(validation.calculation.originalAmountUsd);
      finalAmountUsdt = formatPaymentAmount(validation.calculation.finalAmountUsdt);
      formattedDiscount = validation.calculation.formattedDiscount;
    }

    const admin = createAdminSupabaseClient();
    const nowIso = new Date().toISOString();

    // -------------------------------------------------------------------------
    // Safe Complimentary Zero-Cost Order Flow (100% Discount)
    // -------------------------------------------------------------------------
    if (finalAmountUsdt === '0.0000' && couponCode && couponId) {
      if ((profile.plan as string) === 'ad_free' && planDef.id === 'ad_free') {
        return secureJsonResponse({
          success: true,
          alreadyPaid: true,
          message: 'Your account is already grandfathered with permanent Lifetime Ad-Free access.',
          redirect: '/account',
        }, { status: 200 }, requestId);
      }

      const orderId = `DNX-FREE-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;

      // Atomic PostgreSQL procedure (row-locked, ACID transaction)
      const { data: rpcRes, error: rpcErr } = await admin.rpc('redeem_zero_cost_coupon_atomic', {
        p_user_id: profile.id,
        p_coupon_id: couponId,
        p_order_id: orderId,
        p_plan_id: planDef.id,
      });

      if (rpcErr) {
        await recordSystemError({
          source: 'database',
          severity: 'critical',
          code: 'ZERO_COST_COUPON_REDEMPTION_FAILED',
          message: 'The atomic complimentary coupon redemption procedure failed.',
          route: '/api/payments/create-order',
          requestId,
          userId: profile.id,
          details: { databaseCode: rpcErr.code || 'ZERO_COST_REDEMPTION_RPC_FAILED' },
        });
        return secureJsonResponse(
          { error: 'Unable to activate the complimentary plan right now. Please try again.' },
          { status: 503 },
          requestId
        );
      }

      const rpcResult = rpcRes as any;
      if (rpcResult?.already_paid) {
        return secureJsonResponse({
          success: true,
          alreadyPaid: true,
          message: rpcResult.message || 'Your account already has this entitlement.',
          redirect: '/account',
        }, { status: 200 }, requestId);
      }

      if (rpcResult?.success) {
        const planName = planDef.name || rpcResult.plan || 'Ad-Free';
        return NextResponse.json({
          success: true,
          zeroCost: true,
          activated: true,
          alreadyPaid: false,
          orderId,
          amount: '0.0000',
          originalPriceUsd: originalAmountUsd,
          discountAmountUsdt,
          couponCode,
          formattedDiscount: '100% off',
          plan: rpcResult.plan || planDef.id,
          subscriptionExpiresAt: rpcResult.subscription_expires_at,
          message: `100% coupon applied! ${planName} plan is now active.`,
          redirect: '/account',
        });
      }

      return NextResponse.json(
        {
          error: rpcResult?.error || 'Coupon redemption rejected by database constraints.',
          code: rpcResult?.code || 'COUPON_REJECTED',
        },
        { status: 400 }
      );
    }

    const orderId = `DNX-${Date.now()}-${Math.random().toString(36).slice(2, 7).toUpperCase()}`;
    const expiresAt = new Date(Date.now() + 20 * 60 * 1000).toISOString();

    // -------------------------------------------------------------------------
    // 1. Atomic PostgreSQL Procedure (Cross-instance serialization & row locks)
    // -------------------------------------------------------------------------
    try {
      const { data: rpcRes, error: rpcErr } = await admin.rpc('create_payment_order_atomic', {
        p_user_id: profile.id,
        p_order_id: orderId,
        p_plan_id: planDef.id,
        p_duration_days: planDef.durationDays,
        p_base_amount_usd: planDef.priceUsd,
        p_original_amount_usd: parseFloat(originalAmountUsd),
        p_discount_amount_usdt: parseFloat(discountAmountUsdt),
        p_final_amount_usdt: parseFloat(finalAmountUsdt),
        p_coupon_id: couponId,
        p_coupon_code: couponCode,
        p_discount_type: discountType,
        p_currency: requestedCurrency,
        p_network: requestedNetwork,
        p_destination_address: destinationAddress,
        p_expires_at: expiresAt,
      });

      if (rpcErr) {
        await recordSystemError({
          source: 'database',
          severity: 'critical',
          code: 'PAYMENT_ORDER_ATOMIC_CREATE_FAILED',
          message: 'The atomic payment-order creation procedure failed.',
          route: '/api/payments/create-order',
          requestId,
          userId: profile.id,
          details: { databaseCode: rpcErr.code || 'PAYMENT_ORDER_CREATE_RPC_FAILED' },
        });
        // Fail-closed: Never fall back to an uncoordinated application sequence without cross-instance locks.
        return secureJsonResponse(
          {
            error: 'Payment checkout system is temporarily unavailable during database synchronization. Please try again shortly.',
            code: 'CHECKOUT_SERVICE_UNAVAILABLE',
          },
          { status: 503 },
          requestId
        );
      }

      if (rpcRes) {
        const rpcResult = rpcRes as any;

        if (rpcResult.already_paid) {
          return secureJsonResponse({
            success: true,
            alreadyPaid: true,
            message: rpcResult.message || 'Your account is already grandfathered with permanent Lifetime Ad-Free access.',
            redirect: '/account',
          }, { status: 200 }, requestId);
        }

        if (
          rpcResult.conflict ||
          rpcResult.code === 'ORDER_PAYMENT_DETECTED' ||
          rpcResult.code === 'ORDER_PAYMENT_PENDING_REVIEW'
        ) {
          return NextResponse.json(
            {
              error:
                rpcResult.error ||
                'A payment has already been detected for this order and is being verified. Please wait for confirmation.',
              code: rpcResult.code || 'ORDER_PAYMENT_DETECTED',
              ...(rpcResult.order_id ? { orderId: rpcResult.order_id } : {}),
            },
            { status: 409 }
          );
        }

        if (rpcResult.success) {
          const matchedPlan = getPlan(rpcResult.plan || planDef.id);
          return NextResponse.json({
            success: true,
            orderId: rpcResult.order_id,
            amount: formatPaymentAmount(rpcResult.payment_amount_usdt),
            basePriceUsd: formatPaymentAmount(rpcResult.original_amount_usd || matchedPlan.priceUsd),
            originalPriceUsd: formatPaymentAmount(rpcResult.original_amount_usd || matchedPlan.priceUsd),
            finalPriceUsdt: formatPaymentAmount(rpcResult.final_amount_usdt || rpcResult.payment_amount_usdt),
            plan: matchedPlan.id,
            planName: matchedPlan.name,
            formattedPrice: matchedPlan.formattedPrice,
            durationDays: rpcResult.duration_days || matchedPlan.durationDays,
            billingInterval: matchedPlan.billingInterval,
            renewalInstructions: 'Subscriptions are renewed manually using Polygon or Aptos USDT payments.',
            discountAmountUsdt: formatPaymentAmount(rpcResult.discount_amount_usdt || '0.0000'),
            couponCode: rpcResult.coupon_code || null,
            formattedDiscount,
            currency: rpcResult.currency || requestedCurrency,
            network: rpcResult.network || requestedNetwork,
            destinationAddress: rpcResult.destination_address || destinationAddress,
            expiresAt: rpcResult.expires_at,
            expiresInSeconds: rpcResult.expires_in_seconds ?? 1200,
            reused: !!rpcResult.reused,
          });
        }

        if (rpcResult.error) {
          const isExhausted = rpcResult.code === 'AMOUNTS_EXHAUSTED';
          return NextResponse.json(
            { error: rpcResult.error, code: rpcResult.code },
            { status: isExhausted ? 409 : (rpcResult.code === 'CANCELLATION_FAILED' ? 500 : 400) }
          );
        }
      }

      return NextResponse.json(
        {
          error: 'Payment order could not be generated. Please retry shortly.',
          code: 'ORDER_CREATION_FAILED',
        },
        { status: 500 }
      );
    } catch {
      await recordSystemError({
        source: 'database',
        severity: 'critical',
        code: 'PAYMENT_ORDER_ATOMIC_CREATE_EXCEPTION',
        message: 'An exception interrupted the atomic payment-order creation procedure.',
        route: '/api/payments/create-order',
        requestId,
        userId: profile.id,
      });
      return secureJsonResponse(
        {
          error: 'Payment checkout system is temporarily unavailable. Please try again shortly.',
          code: 'CHECKOUT_SERVICE_UNAVAILABLE',
        },
        { status: 503 },
        requestId
      );
    }
  } catch (err: any) {
    const isExhausted = err?.message?.includes('All unique payment amounts');
    if (!isExhausted && err?.statusCode !== 401 && err?.statusCode !== 403) {
      await recordSystemError({
        source: 'api',
        severity: 'error',
        code: 'PAYMENT_ORDER_CREATE_UNEXPECTED_FAILURE',
        message: 'The payment-order request failed unexpectedly.',
        route: '/api/payments/create-order',
        requestId,
      });
    }
    return secureJsonResponse(
      { error: isExhausted ? 'Payment amounts are temporarily exhausted. Please try again shortly.' : 'Unable to create a payment order right now.' },
      { status: isExhausted ? 409 : (err?.statusCode || 500) },
      requestId
    );
  }
}
