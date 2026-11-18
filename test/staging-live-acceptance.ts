import { createClient } from '@supabase/supabase-js';
import fs from 'fs';

// Parse credentials strictly from .env.staging.local
const envPath = 'c:\\antigravity\\PDF Unit Cutter\\.env.staging.local';
const envContent = fs.readFileSync(envPath, 'utf8');

function getEnvVal(key: string): string {
  const match = envContent.match(new RegExp(`^${key}=(.*)$`, 'm'));
  if (!match) throw new Error(`Missing ${key} in .env.staging.local`);
  return match[1].trim().replace(/^["']|["']$/g, '');
}

const supabaseUrl = getEnvVal('NEXT_PUBLIC_SUPABASE_URL');
const serviceRoleKey = getEnvVal('SUPABASE_SERVICE_ROLE_KEY');

// Fail-closed environment assertion
if (!supabaseUrl.includes('geohojaknkovgecxgroa')) {
  console.error('[FATAL] Supabase URL does not point to staging project geohojaknkovgecxgroa');
  process.exit(1);
}
if (supabaseUrl.includes('sztdcptdaxsqbazfbvhh')) {
  console.error('[FATAL] Production project URL detected! Terminating immediately.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceRoleKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

interface TestResult {
  name: string;
  passed: boolean;
  details: string;
}

const results: TestResult[] = [];

function pass(name: string, details: string) {
  results.push({ name, passed: true, details });
  console.log(`✓ [PASS] ${name}\n   Details: ${details}\n`);
}

function fail(name: string, details: string) {
  results.push({ name, passed: false, details });
  console.error(`✗ [FAIL] ${name}\n   Details: ${details}\n`);
}

const TEST_PREFIX = 'e2e_stage_' + Date.now().toString(36) + '_';
const createdUserIds: string[] = [];
const createdCouponIds: string[] = [];
const createdOrderIds: string[] = [];
const touchedToolIds: string[] = [];
let adminUserId: string | null = null;

async function createTestUser(role: 'user' | 'admin' = 'user', isLifetime = false, plan = 'free') {
  const email = `${TEST_PREFIX}${Math.random().toString(36).slice(2, 8)}@docunexa-test.local`;
  const { data: authUser, error: authErr } = await supabase.auth.admin.createUser({
    email,
    password: 'TestPassword123!',
    email_confirm: true,
  });
  if (authErr || !authUser?.user) {
    throw new Error(`Failed to create test auth user: ${authErr?.message}`);
  }
  const userId = authUser.user.id;
  createdUserIds.push(userId);

  // Update profile
  const { error: profErr } = await supabase
    .from('profiles')
    .update({
      plan,
      is_lifetime_ad_free: isLifetime,
      subscription_expires_at: isLifetime ? null : new Date(Date.now() + 30 * 86400000).toISOString(),
    })
    .eq('id', userId);

  if (profErr) {
    throw new Error(`Failed to setup test profile: ${profErr.message}`);
  }

  if (role === 'admin') {
    const { error: adminErr } = await supabase.from('admin_users').insert({
      user_id: userId,
    });
    if (adminErr) throw new Error(`Failed to insert admin_user: ${adminErr.message}`);
    adminUserId = userId;
  }

  return { userId, email };
}

async function run() {
  console.log('================================================================');
  console.log('    DOCUNEXA — STAGING ENVIRONMENT LIVE ACCEPTANCE TEST SUITE   ');
  console.log(`    Target Database: ${supabaseUrl} (geohojaknkovgecxgroa)`);
  console.log('================================================================\n');

  try {
    // -------------------------------------------------------------------------
    // TEST 1: All six subscription plans creation and atomic checkout
    // -------------------------------------------------------------------------
    const plans = [
      { id: 'weekly', price: 1.0, duration: 7 },
      { id: 'weekly_pro', price: 2.0, duration: 7 },
      { id: 'monthly', price: 3.0, duration: 30 },
      { id: 'monthly_pro', price: 6.0, duration: 30 },
      { id: 'yearly', price: 24.0, duration: 365 },
      { id: 'yearly_pro', price: 54.0, duration: 365 },
    ];

    let allPlansOk = true;
    for (const p of plans) {
      const { userId } = await createTestUser();
      const orderId = `${TEST_PREFIX}ORD_${p.id}`;
      createdOrderIds.push(orderId);

      const expiresAt = new Date(Date.now() + 1200000).toISOString();
      const { data: createRes, error: createErr } = await supabase.rpc('create_payment_order_atomic', {
        p_user_id: userId,
        p_order_id: orderId,
        p_plan_id: p.id,
        p_duration_days: p.duration,
        p_base_amount_usd: p.price,
        p_original_amount_usd: p.price,
        p_discount_amount_usdt: 0,
        p_final_amount_usdt: p.price,
        p_coupon_id: null,
        p_coupon_code: null,
        p_discount_type: null,
        p_currency: 'USDT',
        p_network: 'Polygon',
        p_destination_address: '0xTestAddress1234567890abcdef1234567890abcdef',
        p_expires_at: expiresAt,
        p_preferred_amount: null,
      });

      if (createErr || !createRes?.success) {
        allPlansOk = false;
        fail(`Plan Checkout: ${p.id}`, `Failed to create order: ${createErr?.message || createRes?.error}`);
        break;
      }

      // Confirm payment atomically
      const { data: confRes, error: confErr } = await supabase.rpc('confirm_payment_order', {
        p_order_id: orderId,
        p_bybit_deposit_id: `${TEST_PREFIX}DEP_${p.id}`,
        p_tx_id: `0x${TEST_PREFIX}tx_${p.id}`,
        p_block_hash: '0x123',
        p_confirmations: 12,
        p_received_amount: p.price,
      });

      if (confErr || !confRes?.success) {
        allPlansOk = false;
        fail(`Plan Confirm: ${p.id}`, `Failed to confirm order: ${confErr?.message || confRes?.error}`);
        break;
      }

      // Check profile
      const { data: prof } = await supabase.from('profiles').select('plan, subscription_expires_at').eq('id', userId).single();
      if (prof?.plan !== p.id || !prof?.subscription_expires_at) {
        allPlansOk = false;
        fail(`Plan Entitlement: ${p.id}`, `Profile plan mismatch: expected ${p.id}, got ${prof?.plan}`);
        break;
      }
    }
    if (allPlansOk) {
      pass('All 6 Subscription Plans', 'Successfully created, checked out, confirmed, and verified entitlement for weekly, weekly_pro, monthly, monthly_pro, yearly, and yearly_pro.');
    }

    // -------------------------------------------------------------------------
    // TEST 2: Retired standalone $2 Ad-Free purchase strictly rejected
    // -------------------------------------------------------------------------
    const { userId: adFreeUser } = await createTestUser();
    const adFreeOrderId = `${TEST_PREFIX}ORD_ad_free_reject`;
    const { data: adFreeRes } = await supabase.rpc('create_payment_order_atomic', {
      p_user_id: adFreeUser,
      p_order_id: adFreeOrderId,
      p_plan_id: 'ad_free',
      p_duration_days: 0,
      p_base_amount_usd: 2.0,
      p_original_amount_usd: 2.0,
      p_discount_amount_usdt: 0,
      p_final_amount_usdt: 2.0,
      p_coupon_id: null,
      p_coupon_code: null,
      p_discount_type: null,
      p_currency: 'USDT',
      p_network: 'Polygon',
      p_destination_address: '0xTest',
      p_expires_at: new Date(Date.now() + 1200000).toISOString(),
    });

    if (adFreeRes?.code === 'PLAN_RETIRED' && !adFreeRes?.success) {
      pass('Retired $2 Ad-Free Purchase Rejection', 'Server procedure strictly rejected standalone ad_free plan with PLAN_RETIRED.');
    } else {
      fail('Retired $2 Ad-Free Purchase Rejection', `Expected PLAN_RETIRED error, got: ${JSON.stringify(adFreeRes)}`);
    }

    // -------------------------------------------------------------------------
    // TEST 3: One-Person Coupon Limit & Automatic Exhaustion
    // -------------------------------------------------------------------------
    const coupon1Code = `${TEST_PREFIX}1USER`.toUpperCase();
    const { data: c1, error: c1Err } = await supabase.from('coupons').insert({
      code: coupon1Code,
      discount_type: 'percent',
      discount_value: 50.0,
      active: true,
      max_unique_users: 1,
      max_redemptions_per_user: 1,
      applicable_plan_ids: ['yearly_pro'],
    }).select().single();

    if (c1Err || !c1) throw new Error(`Failed to create 1-user coupon: ${c1Err?.message}`);
    createdCouponIds.push(c1.id);

    // User A checks out & confirms
    const { userId: userA } = await createTestUser();
    const ordA = `${TEST_PREFIX}ORD_C1_A`;
    createdOrderIds.push(ordA);

    await supabase.rpc('create_payment_order_atomic', {
      p_user_id: userA,
      p_order_id: ordA,
      p_plan_id: 'yearly_pro',
      p_duration_days: 365,
      p_base_amount_usd: 54.0,
      p_original_amount_usd: 54.0,
      p_discount_amount_usdt: 27.0,
      p_final_amount_usdt: 27.0,
      p_coupon_id: c1.id,
      p_coupon_code: coupon1Code,
      p_discount_type: 'percent',
      p_currency: 'USDT',
      p_network: 'Polygon',
      p_destination_address: '0xTest',
      p_expires_at: new Date(Date.now() + 1200000).toISOString(),
    });

    await supabase.rpc('confirm_payment_order', {
      p_order_id: ordA,
      p_bybit_deposit_id: `${TEST_PREFIX}DEP_C1_A`,
      p_tx_id: `0x${TEST_PREFIX}tx_c1_a`,
      p_received_amount: 27.0,
    });

    // Check coupon state: must be active = false, expires_at remains NULL
    const { data: c1After } = await supabase.from('coupons').select('active, expires_at, redemption_count').eq('id', c1.id).single();
    const c1ExhaustedOk = c1After?.active === false && c1After?.expires_at === null && c1After?.redemption_count === 1;

    // User B attempts to checkout with exhausted coupon
    const { userId: userB } = await createTestUser();
    const ordB = `${TEST_PREFIX}ORD_C1_B`;
    const { data: ordBRes } = await supabase.rpc('create_payment_order_atomic', {
      p_user_id: userB,
      p_order_id: ordB,
      p_plan_id: 'yearly_pro',
      p_duration_days: 365,
      p_base_amount_usd: 54.0,
      p_original_amount_usd: 54.0,
      p_discount_amount_usdt: 27.0,
      p_final_amount_usdt: 27.0,
      p_coupon_id: c1.id,
      p_coupon_code: coupon1Code,
      p_discount_type: 'percent',
      p_currency: 'USDT',
      p_network: 'Polygon',
      p_destination_address: '0xTest',
      p_expires_at: new Date(Date.now() + 1200000).toISOString(),
    });

    if (c1ExhaustedOk && !ordBRes?.success && (ordBRes?.code === 'COUPON_INACTIVE' || ordBRes?.code === 'COUPON_CAPACITY_EXHAUSTED')) {
      pass('One-User Coupon Limit & Auto-Exhaustion', 'Coupon active toggled to false, expires_at left untouched, and 2nd unique user was rejected.');
    } else {
      fail('One-User Coupon Limit & Auto-Exhaustion', `c1ExhaustedOk=${c1ExhaustedOk}, ordBRes=${JSON.stringify(ordBRes)}`);
    }

    // -------------------------------------------------------------------------
    // TEST 4: Two-User Coupon Limit
    // -------------------------------------------------------------------------
    const coupon2Code = `${TEST_PREFIX}2USER`.toUpperCase();
    const { data: c2, error: c2Err } = await supabase.from('coupons').insert({
      code: coupon2Code,
      discount_type: 'percent',
      discount_value: 20.0,
      active: true,
      max_unique_users: 2,
      max_redemptions_per_user: 1,
      applicable_plan_ids: ['monthly_pro'],
    }).select().single();

    if (c2Err || !c2) throw new Error(`Failed to create 2-user coupon: ${c2Err?.message}`);
    createdCouponIds.push(c2.id);

    const { userId: u1 } = await createTestUser();
    const ord1 = `${TEST_PREFIX}ORD_C2_1`;
    createdOrderIds.push(ord1);
    await supabase.rpc('create_payment_order_atomic', {
      p_user_id: u1, p_order_id: ord1, p_plan_id: 'monthly_pro', p_duration_days: 30,
      p_base_amount_usd: 6.0, p_original_amount_usd: 6.0, p_discount_amount_usdt: 1.2, p_final_amount_usdt: 4.8,
      p_coupon_id: c2.id, p_coupon_code: coupon2Code, p_discount_type: 'percent',
      p_currency: 'USDT', p_network: 'Polygon', p_destination_address: '0xTest',
      p_expires_at: new Date(Date.now() + 1200000).toISOString(),
    });
    await supabase.rpc('confirm_payment_order', {
      p_order_id: ord1, p_bybit_deposit_id: `${TEST_PREFIX}DEP_C2_1`, p_tx_id: `0x${TEST_PREFIX}tx_c2_1`, p_received_amount: 4.8,
    });

    // Check after User 1: coupon must still be active
    const { data: c2Mid } = await supabase.from('coupons').select('active').eq('id', c2.id).single();

    // User 2 confirms
    const { userId: u2 } = await createTestUser();
    const ord2 = `${TEST_PREFIX}ORD_C2_2`;
    createdOrderIds.push(ord2);
    await supabase.rpc('create_payment_order_atomic', {
      p_user_id: u2, p_order_id: ord2, p_plan_id: 'monthly_pro', p_duration_days: 30,
      p_base_amount_usd: 6.0, p_original_amount_usd: 6.0, p_discount_amount_usdt: 1.2, p_final_amount_usdt: 4.8,
      p_coupon_id: c2.id, p_coupon_code: coupon2Code, p_discount_type: 'percent',
      p_currency: 'USDT', p_network: 'Polygon', p_destination_address: '0xTest',
      p_expires_at: new Date(Date.now() + 1200000).toISOString(),
    });
    await supabase.rpc('confirm_payment_order', {
      p_order_id: ord2, p_bybit_deposit_id: `${TEST_PREFIX}DEP_C2_2`, p_tx_id: `0x${TEST_PREFIX}tx_c2_2`, p_received_amount: 4.8,
    });

    // Check after User 2: coupon must now be deactivated
    const { data: c2Final } = await supabase.from('coupons').select('active, redemption_count').eq('id', c2.id).single();

    // User 3 rejected
    const { userId: u3 } = await createTestUser();
    const ord3 = `${TEST_PREFIX}ORD_C2_3`;
    const { data: ord3Res } = await supabase.rpc('create_payment_order_atomic', {
      p_user_id: u3, p_order_id: ord3, p_plan_id: 'monthly_pro', p_duration_days: 30,
      p_base_amount_usd: 6.0, p_original_amount_usd: 6.0, p_discount_amount_usdt: 1.2, p_final_amount_usdt: 4.8,
      p_coupon_id: c2.id, p_coupon_code: coupon2Code, p_discount_type: 'percent',
      p_currency: 'USDT', p_network: 'Polygon', p_destination_address: '0xTest',
      p_expires_at: new Date(Date.now() + 1200000).toISOString(),
    });

    if (c2Mid?.active === true && c2Final?.active === false && c2Final?.redemption_count === 2 && !ord3Res?.success) {
      pass('Two-User Coupon Limit', 'Coupon remained active after user 1, auto-exhausted after user 2, and rejected user 3.');
    } else {
      fail('Two-User Coupon Limit', `Mid active=${c2Mid?.active}, Final active=${c2Final?.active}, count=${c2Final?.redemption_count}`);
    }

    // -------------------------------------------------------------------------
    // TEST 5: Plan-Specific Coupon Restrictions
    // -------------------------------------------------------------------------
    const planCouponCode = `${TEST_PREFIX}PLAN_RESTRICT`.toUpperCase();
    const { data: cpPlan, error: cpErr } = await supabase.from('coupons').insert({
      code: planCouponCode,
      discount_type: 'percent',
      discount_value: 20.0,
      active: true,
      applicable_plan_ids: ['yearly_pro'],
    }).select().single();
    if (cpErr || !cpPlan) throw new Error(`Failed to create plan-restricted coupon: ${cpErr?.message}`);
    createdCouponIds.push(cpPlan.id);

    const { userId: uPlanTest } = await createTestUser();
    const wrongPlanRes = await supabase.rpc('create_payment_order_atomic', {
      p_user_id: uPlanTest,
      p_order_id: `${TEST_PREFIX}ORD_WRONG_PLAN`,
      p_plan_id: 'weekly',
      p_duration_days: 7,
      p_base_amount_usd: 1.0,
      p_original_amount_usd: 1.0,
      p_discount_amount_usdt: 0,
      p_final_amount_usdt: 1.0,
      p_coupon_id: cpPlan.id,
      p_coupon_code: planCouponCode,
      p_discount_type: 'percent',
      p_currency: 'USDT',
      p_network: 'Polygon',
      p_destination_address: '0xTest',
      p_expires_at: new Date(Date.now() + 1200000).toISOString(),
    });

    if (wrongPlanRes.data?.code === 'COUPON_NOT_VALID_FOR_PLAN') {
      pass('Plan-Specific Restrictions', 'Coupon restricted to yearly_pro strictly rejected checkout attempt for weekly plan.');
    } else {
      fail('Plan-Specific Restrictions', `Expected COUPON_NOT_VALID_FOR_PLAN, got: ${JSON.stringify(wrongPlanRes.data)}`);
    }

    // -------------------------------------------------------------------------
    // TEST 6: Tool Access Settings & Admin RPC
    // -------------------------------------------------------------------------
    const { userId: adminId } = await createTestUser('admin');
    const testToolId = 'pdf-unit-cutter';
    touchedToolIds.push(testToolId);

    // Update tool access to signup_required via admin atomic RPC
    const { data: toolUpdRes, error: toolUpdErr } = await supabase.rpc('admin_update_tool_access_atomic', {
      p_tool_id: testToolId,
      p_access_mode: 'signup_required',
      p_admin_user_id: adminId,
      p_description: 'Test mode for PDF Unit Cutter',
    });

    if (toolUpdErr || !toolUpdRes?.success) {
      fail('Tool Access Admin RPC', `Failed to update tool access: ${toolUpdErr?.message || toolUpdRes?.error}`);
    } else {
      // Verify row in table
      const { data: settingRow } = await supabase.from('tool_access_settings').select('*').eq('tool_id', testToolId).single();
      // Verify audit log
      const { data: auditRow } = await supabase.from('admin_audit_logs').select('*').eq('admin_user_id', adminId).order('created_at', { ascending: false }).limit(1).single();

      if (settingRow?.access_mode === 'signup_required' && auditRow?.action === 'tool_access_mode_updated') {
        pass('Tool Access Settings & Admin RPC', 'Tool access set to signup_required with admin authorization and logged in admin_audit_logs.');
      } else {
        fail('Tool Access Settings & Admin RPC', `Setting: ${JSON.stringify(settingRow)}, Audit: ${JSON.stringify(auditRow)}`);
      }
    }

    // Unauthorized caller rejection
    const { userId: nonAdminId } = await createTestUser('user');
    const { data: unauthRes } = await supabase.rpc('admin_update_tool_access_atomic', {
      p_tool_id: testToolId,
      p_access_mode: 'public',
      p_admin_user_id: nonAdminId,
    });
    if (unauthRes?.code === 'UNAUTHORIZED' && !unauthRes?.success) {
      pass('Tool Access Non-Admin Rejection', 'Non-admin caller strictly rejected from updating tool access settings.');
    } else {
      fail('Tool Access Non-Admin Rejection', `Expected UNAUTHORIZED, got: ${JSON.stringify(unauthRes)}`);
    }

    // -------------------------------------------------------------------------
    // TEST 7: Lifetime Ad-Free Account Compatibility
    // -------------------------------------------------------------------------
    const { userId: lifetimeUser } = await createTestUser('user', true, 'ad_free');
    const ltOrderId = `${TEST_PREFIX}ORD_LT_CHECKOUT`;
    const { data: ltRes } = await supabase.rpc('create_payment_order_atomic', {
      p_user_id: lifetimeUser,
      p_order_id: ltOrderId,
      p_plan_id: 'weekly',
      p_duration_days: 7,
      p_base_amount_usd: 1.0,
      p_original_amount_usd: 1.0,
      p_discount_amount_usdt: 0,
      p_final_amount_usdt: 1.0,
      p_coupon_id: null,
      p_coupon_code: null,
      p_discount_type: null,
      p_currency: 'USDT',
      p_network: 'Polygon',
      p_destination_address: '0xTest',
      p_expires_at: new Date(Date.now() + 1200000).toISOString(),
    });

    if (ltRes?.already_paid === true && ltRes?.success === true) {
      pass('Lifetime Ad-Free Protection', 'Lifetime customer checking out standard plan returned already_paid with permanent access preserved.');
    } else {
      fail('Lifetime Ad-Free Protection', `Expected already_paid=true, got: ${JSON.stringify(ltRes)}`);
    }

    // -------------------------------------------------------------------------
    // TEST 8: Payment Security: Replay & Conflicting Tx Rejection
    // -------------------------------------------------------------------------
    const { userId: replayUser } = await createTestUser();
    const replayOrdId = `${TEST_PREFIX}ORD_REPLAY`;
    createdOrderIds.push(replayOrdId);

    await supabase.rpc('create_payment_order_atomic', {
      p_user_id: replayUser,
      p_order_id: replayOrdId,
      p_plan_id: 'weekly_pro',
      p_duration_days: 7,
      p_base_amount_usd: 2.0,
      p_original_amount_usd: 2.0,
      p_discount_amount_usdt: 0,
      p_final_amount_usdt: 2.0,
      p_coupon_id: null,
      p_coupon_code: null,
      p_discount_type: null,
      p_currency: 'USDT',
      p_network: 'Polygon',
      p_destination_address: '0xTest',
      p_expires_at: new Date(Date.now() + 1200000).toISOString(),
    });

    const txIdOriginal = `0x${TEST_PREFIX}tx_replay_orig`;
    await supabase.rpc('confirm_payment_order', {
      p_order_id: replayOrdId,
      p_bybit_deposit_id: `${TEST_PREFIX}DEP_REPLAY`,
      p_tx_id: txIdOriginal,
      p_received_amount: 2.0,
    });

    // Idempotent retry with identical tx_id
    const { data: idemRes } = await supabase.rpc('confirm_payment_order', {
      p_order_id: replayOrdId,
      p_bybit_deposit_id: `${TEST_PREFIX}DEP_REPLAY`,
      p_tx_id: txIdOriginal,
      p_received_amount: 2.0,
    });

    // Conflicting retry with different tx_id
    const { data: conflictRes } = await supabase.rpc('confirm_payment_order', {
      p_order_id: replayOrdId,
      p_bybit_deposit_id: `${TEST_PREFIX}DEP_REPLAY`,
      p_tx_id: `0x${TEST_PREFIX}tx_conflicting_diff`,
      p_received_amount: 2.0,
    });

    if (idemRes?.already_confirmed === true && conflictRes?.code === 'CONFLICTING_TX_ID') {
      pass('Payment Replay & Conflict Security', 'Idempotent replay succeeded with already_confirmed:true; conflicting tx_id was rejected.');
    } else {
      fail('Payment Replay & Conflict Security', `idem=${JSON.stringify(idemRes)}, conflict=${JSON.stringify(conflictRes)}`);
    }

    // -------------------------------------------------------------------------
    // TEST 9: Coupon Capacity Exhaustion Handling & Payment Evidence Preservation
    // -------------------------------------------------------------------------
    const exCouponCode = `${TEST_PREFIX}EXHAUST_PAID`.toUpperCase();
    const { data: exCoupon } = await supabase.from('coupons').insert({
      code: exCouponCode,
      discount_type: 'percent',
      discount_value: 50.0,
      active: true,
      max_unique_users: 1,
      max_redemptions_per_user: 1,
      applicable_plan_ids: ['yearly_pro'],
    }).select().single();
    createdCouponIds.push(exCoupon!.id);

    // User X claims slot and confirms
    const { userId: userX } = await createTestUser();
    const ordX = `${TEST_PREFIX}ORD_EX_X`;
    createdOrderIds.push(ordX);
    await supabase.rpc('create_payment_order_atomic', {
      p_user_id: userX, p_order_id: ordX, p_plan_id: 'yearly_pro', p_duration_days: 365,
      p_base_amount_usd: 54.0, p_original_amount_usd: 54.0, p_discount_amount_usdt: 27.0, p_final_amount_usdt: 27.0,
      p_coupon_id: exCoupon!.id, p_coupon_code: exCouponCode, p_discount_type: 'percent',
      p_currency: 'USDT', p_network: 'Polygon', p_destination_address: '0xTest',
      p_expires_at: new Date(Date.now() + 1200000).toISOString(),
    });
    await supabase.rpc('confirm_payment_order', {
      p_order_id: ordX, p_bybit_deposit_id: `${TEST_PREFIX}DEP_X`, p_tx_id: `0x${TEST_PREFIX}tx_x`, p_received_amount: 27.0,
    });

    // User Y created order earlier before user X confirmed, but confirms after capacity exhausted
    const { userId: userY } = await createTestUser();
    const ordY = `${TEST_PREFIX}ORD_EX_Y`;
    createdOrderIds.push(ordY);
    // Directly insert pending order simulating concurrent creation
    const { data: orderYRow } = await supabase.from('payment_orders').insert({
      order_id: ordY,
      user_id: userY,
      product: 'yearly_pro',
      plan_id: 'yearly_pro',
      subscription_duration_days: 365,
      base_amount_usd: 54.0,
      original_amount_usd: 54.0,
      discount_amount_usdt: 27.0,
      final_amount_usdt: 27.0,
      payment_amount_usdt: 27.1234,
      coupon_id: exCoupon!.id,
      coupon_code: exCouponCode,
      currency: 'USDT',
      network: 'Polygon',
      destination_address: '0xTest',
      status: 'pending',
      expires_at: new Date(Date.now() + 1200000).toISOString(),
    }).select().single();

    // Confirm User Y: capacity is exhausted!
    const { data: confYRes } = await supabase.rpc('confirm_payment_order', {
      p_order_id: ordY,
      p_bybit_deposit_id: `${TEST_PREFIX}DEP_Y`,
      p_tx_id: `0x${TEST_PREFIX}tx_y`,
      p_received_amount: 27.1234,
    });

    // Check order Y in database: must be 'detected', with payment evidence preserved, and profile Y not upgraded
    const { data: dbOrdY } = await supabase.from('payment_orders').select('status, tx_id, bybit_deposit_id, failure_reason').eq('order_id', ordY).single();
    const { data: profY } = await supabase.from('profiles').select('plan').eq('id', userY).single();

    if (
      confYRes?.code === 'COUPON_CAPACITY_EXHAUSTED' &&
      confYRes?.success === false &&
      dbOrdY?.status === 'detected' &&
      dbOrdY?.tx_id === `0x${TEST_PREFIX}tx_y` &&
      profY?.plan === 'free'
    ) {
      pass('Over-Capacity Payment Evidence Preservation', 'Paid order routed to detected manual-review with tx_id preserved and zero entitlement granted.');
    } else {
      fail('Over-Capacity Payment Evidence Preservation', `confYRes=${JSON.stringify(confYRes)}, dbOrdY=${JSON.stringify(dbOrdY)}, profY=${JSON.stringify(profY)}`);
    }

    // -------------------------------------------------------------------------
    // TEST 10: Admin Approval Atomic Payment Fulfillment & Notes Enforcement
    // -------------------------------------------------------------------------
    const { userId: userAdminTest } = await createTestUser();
    const ordAdminTest = `${TEST_PREFIX}ORD_ADMIN_MISMATCH`;
    createdOrderIds.push(ordAdminTest);

    const { data: mismatchOrderRow } = await supabase.from('payment_orders').insert({
      order_id: ordAdminTest,
      user_id: userAdminTest,
      product: 'monthly_pro',
      plan_id: 'monthly_pro',
      subscription_duration_days: 30,
      base_amount_usd: 6.0,
      original_amount_usd: 6.0,
      discount_amount_usdt: 0,
      final_amount_usdt: 6.0,
      payment_amount_usdt: 6.1234,
      received_amount: 5.9900,
      tx_id: `0x${TEST_PREFIX}tx_mismatch`,
      bybit_deposit_id: `${TEST_PREFIX}DEP_MISMATCH`,
      currency: 'USDT',
      network: 'Polygon',
      destination_address: '0xTest',
      status: 'amount_mismatch',
      failure_reason: 'Underpaid: received 5.99 USDT instead of 6.1234 USDT',
      expires_at: new Date(Date.now() + 1200000).toISOString(),
    }).select().single();

    // Admin approves the mismatch order with short justification (<10 chars) -> must fail
    const { data: appNotesFail } = await supabase.rpc('admin_approve_payment_atomic', {
      p_payment_id: mismatchOrderRow.id,
      p_admin_user_id: adminId,
      p_tx_id: `0x${TEST_PREFIX}tx_mismatch`,
      p_bybit_deposit_id: `${TEST_PREFIX}DEP_MISMATCH`,
      p_review_notes: 'short', // < 10 chars
    });

    // Now with detailed notes >= 10 chars
    const { data: appOkRes } = await supabase.rpc('admin_approve_payment_atomic', {
      p_payment_id: mismatchOrderRow.id,
      p_admin_user_id: adminId,
      p_tx_id: `0x${TEST_PREFIX}tx_mismatch`,
      p_bybit_deposit_id: `${TEST_PREFIX}DEP_MISMATCH`,
      p_review_notes: 'Customer underpaid by 0.01 USDT; approved after manual discrepancy review',
    });

    const { data: profAfterAdmin } = await supabase.from('profiles').select('plan, subscription_expires_at').eq('id', userAdminTest).single();

    if (
      appNotesFail?.code === 'INSUFFICIENT_JUSTIFICATION' &&
      appOkRes?.success === true &&
      profAfterAdmin?.plan === 'monthly_pro'
    ) {
      pass('Admin Atomic Payment Review & Justification', 'Short justification rejected with INSUFFICIENT_JUSTIFICATION; detailed justification fulfilled order and upgraded plan.');
    } else {
      fail('Admin Atomic Payment Review & Justification', `notesFail=${JSON.stringify(appNotesFail)}, appOk=${JSON.stringify(appOkRes)}, prof=${JSON.stringify(profAfterAdmin)}`);
    }

  } finally {
    // -------------------------------------------------------------------------
    // CLEANUP: Clean up only test records created by these tests
    // -------------------------------------------------------------------------
    console.log('\n--- CLEANING UP TEST DATA ON STAGING ---');

    // 1. Delete payment orders
    if (createdOrderIds.length > 0) {
      const { error: delOrdErr } = await supabase.from('payment_orders').delete().in('order_id', createdOrderIds);
      console.log(`- Deleted test payment orders (${createdOrderIds.length}): ${delOrdErr ? delOrdErr.message : 'OK'}`);
    }

    // 2. Delete coupon redemptions for test coupons
    if (createdCouponIds.length > 0) {
      const { error: delRedErr } = await supabase.from('coupon_redemptions').delete().in('coupon_id', createdCouponIds);
      console.log(`- Deleted test coupon redemptions: ${delRedErr ? delRedErr.message : 'OK'}`);
      const { error: delCpnErr } = await supabase.from('coupons').delete().in('id', createdCouponIds);
      console.log(`- Deleted test coupons (${createdCouponIds.length}): ${delCpnErr ? delCpnErr.message : 'OK'}`);
    }

    // 3. Reset touched tool access settings
    if (touchedToolIds.length > 0) {
      const { error: delToolErr } = await supabase.from('tool_access_settings').delete().in('tool_id', touchedToolIds);
      console.log(`- Cleaned up touched tool access settings (${touchedToolIds.length}): ${delToolErr ? delToolErr.message : 'OK'}`);
    }

    // 4. Delete admin users & audit logs for test admins
    if (adminUserId) {
      await supabase.from('admin_audit_logs').delete().eq('admin_user_id', adminUserId);
      await supabase.from('admin_users').delete().eq('user_id', adminUserId);
      console.log('- Cleaned up test admin record and audit logs: OK');
    }

    // 5. Delete test auth users & profiles
    for (const uid of createdUserIds) {
      try {
        await supabase.from('profiles').delete().eq('id', uid);
        await supabase.auth.admin.deleteUser(uid);
      } catch (e: any) {
        console.error(`- Error deleting user ${uid}: ${e.message}`);
      }
    }
    console.log(`- Deleted test auth users and profiles (${createdUserIds.length}): OK`);
    console.log('--- CLEANUP COMPLETE ---\n');
  }

  // Summary
  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.filter((r) => !r.passed).length;
  console.log('================================================================');
  console.log(`STAGING ACCEPTANCE RESULTS: ${passedCount} / ${results.length} PASSED (${failedCount} FAILED)`);
  console.log('================================================================');

  if (failedCount > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('[FATAL EXCEPTION]', err);
  process.exit(1);
});

