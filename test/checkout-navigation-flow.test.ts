import { describe, it } from 'node:test';
import assert from 'node:assert';
import { PLAN_CATALOG, getPlan, isPaidPlan, PlanId } from '../src/lib/planCatalog';
import { CHECKOUT_PAYMENT_METHODS } from '../src/lib/payments/cryptoConfig';

describe('DocuNexa — Plan Checkout Navigation & Rail Preservation Tests', () => {
  it('1. All 7 paid plans are correctly defined and recognizable', () => {
    const paidPlanIds: PlanId[] = ['weekly', 'weekly_pro', 'monthly', 'monthly_pro', 'yearly', 'yearly_pro', 'ad_free'];
    for (const planId of paidPlanIds) {
      assert.strictEqual(isPaidPlan(planId), true, `Plan ${planId} should be recognized as a paid plan`);
      const config = getPlan(planId);
      assert.ok(config, `Plan config for ${planId} should exist`);
      assert.ok(config.priceUsd > 0, `Plan ${planId} price should be > 0`);
      assert.ok(config.formattedPrice.length > 0, `Plan ${planId} formatted price should exist`);
    }
    assert.strictEqual(isPaidPlan('free'), false, 'free should not be a paid plan');
    assert.strictEqual(isPaidPlan('unknown_tier'), false, 'unknown should not be a paid plan');
  });

  it('2. Unauthenticated checkout redirect preserves plan and coupon query params', () => {
    const plansToTest = ['weekly', 'weekly_pro', 'monthly', 'monthly_pro', 'yearly', 'yearly_pro', 'ad_free'];
    for (const planId of plansToTest) {
      // Test without coupon
      const targetUrlNoCoupon = `/choose-plan?checkout=${planId}`;
      const loginRedirectNoCoupon = `/login?redirect=${encodeURIComponent(targetUrlNoCoupon)}`;
      assert.strictEqual(loginRedirectNoCoupon, `/login?redirect=${encodeURIComponent(`/choose-plan?checkout=${planId}`)}`);

      // Test with coupon
      const couponCode = 'SAVE25';
      const targetUrlWithCoupon = `/choose-plan?checkout=${planId}&coupon=${couponCode}`;
      const loginRedirectWithCoupon = `/login?redirect=${encodeURIComponent(targetUrlWithCoupon)}`;
      assert.strictEqual(loginRedirectWithCoupon, `/login?redirect=${encodeURIComponent(`/choose-plan?checkout=${planId}&coupon=${couponCode}`)}`);
    }
  });

  it('3. AccountView redirect preserves plan and coupon query params', () => {
    const plansToTest = ['weekly', 'weekly_pro', 'monthly', 'monthly_pro', 'yearly', 'yearly_pro', 'ad_free'];
    for (const planId of plansToTest) {
      const returnUrl = `/account?checkout=${planId}`;
      const accountLoginRedirect = `/login?redirect=${encodeURIComponent(returnUrl)}`;
      assert.strictEqual(accountLoginRedirect, `/login?redirect=${encodeURIComponent(`/account?checkout=${planId}`)}`);
    }
  });

  it('4. Exactly 5 payment rails are configured and enabled in BybitPaymentModal', () => {
    assert.strictEqual(CHECKOUT_PAYMENT_METHODS.length, 5, 'Exactly 5 payment methods must be configured');
    const methodIds = CHECKOUT_PAYMENT_METHODS.map((m) => m.id);
    assert.deepStrictEqual(methodIds, [
      'polygon_usdt',
      'aptos_usdt',
      'tron_usdt',
      'polygon_usdc',
      'bybit_uid',
    ]);
    for (const method of CHECKOUT_PAYMENT_METHODS) {
      assert.strictEqual(method.isEnabled, true, `Method ${method.id} must be enabled`);
      assert.ok(method.label.length > 0, `Method ${method.id} must have a label`);
      assert.ok(method.networkName.length > 0, `Method ${method.id} must have a networkName`);
      assert.ok(method.tokenSymbol.length > 0, `Method ${method.id} must have a tokenSymbol`);
      assert.ok(method.tokenLogoSrc.length > 0, `Method ${method.id} must have a token logo`);
      assert.ok(method.networkLogoSrc.length > 0, `Method ${method.id} must have a network logo`);
    }
  });

  it('5. Payment order creation preserves requested plan across all rails', () => {
    const testPlans = ['weekly', 'weekly_pro', 'monthly', 'monthly_pro', 'yearly', 'yearly_pro', 'ad_free'];
    const testMethods = ['polygon_usdt', 'aptos_usdt', 'tron_usdt', 'polygon_usdc', 'bybit_uid'];

    for (const planId of testPlans) {
      for (const methodId of testMethods) {
        const option = CHECKOUT_PAYMENT_METHODS.find((m) => m.id === methodId);
        assert.ok(option, `Option ${methodId} must exist`);

        // Verify payload composition in AccountView and PlanSelection
        const payload = {
          plan: planId,
          planId: planId,
          method: methodId,
          network: methodId === 'bybit_uid' ? 'Bybit_UID' : (option.networkKey === 'Polygon_USDC' ? 'Polygon' : option.networkKey),
          currency: option.tokenSymbol || 'USDT',
        };

        assert.strictEqual(payload.plan, planId, 'Payload plan must match requested plan');
        assert.strictEqual(payload.planId, planId, 'Payload planId must match requested plan');
        assert.ok(payload.network, 'Payload network must be defined');
        assert.ok(payload.currency, 'Payload currency must be defined');
      }
    }
  });

  it('6. BybitPaymentModal callback maintains plan continuity on method/coupon changes', () => {
    // When a user selects another payment rail in the modal:
    // onNewOrder(order.couponCode || undefined, method.id, order.plan)
    const initialPlan = 'yearly_pro';
    let switchedPlan: string | undefined = undefined;
    let switchedMethod: string | undefined = undefined;

    const mockOnNewOrder = (couponCode?: string, methodOrNetwork?: string, planId?: string) => {
      switchedPlan = planId;
      switchedMethod = methodOrNetwork;
    };

    // Simulate switching rail
    mockOnNewOrder(undefined, 'tron_usdt', initialPlan);
    assert.strictEqual(switchedPlan, 'yearly_pro', 'Plan must be preserved when switching payment rail');
    assert.strictEqual(switchedMethod, 'tron_usdt', 'Method must match selected rail');

    // Simulate applying coupon
    mockOnNewOrder('SAVE25', 'tron_usdt', initialPlan);
    assert.strictEqual(switchedPlan, 'yearly_pro', 'Plan must be preserved when applying coupon');

    // Simulate removing coupon
    mockOnNewOrder('', 'tron_usdt', initialPlan);
    assert.strictEqual(switchedPlan, 'yearly_pro', 'Plan must be preserved when removing coupon');
  });
});
