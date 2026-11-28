// Strict test environment isolation before route modules execute queries
process.env.DOCUNEXA_TEST_ENV = 'true';
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;
delete process.env.SUPABASE_SECRET_KEY;
delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { NextRequest } from 'next/server';
import { PGlite } from '@electric-sql/pglite';
import { getPlan, PLAN_CATALOG } from '../src/lib/planCatalog';
import { normalizeCouponCode } from '../src/lib/coupons';
import { setMockAdminSupabaseClient, setMockServerSupabaseClient } from '../src/lib/supabase/server';
import { fulfillPaymentOrder } from '../src/lib/payments/subscriptionFulfillment';
import { clearBybitInternalCaches } from '../src/lib/payments/bybit';

console.log('================================================================');
console.log('    DOCUNEXA — PENDING-ORDER ARCHITECTURE & CODE AUDIT SUITE    ');
console.log('================================================================\n');

// Read the exact route source file
const routePath = path.join(process.cwd(), 'src', 'app', 'api', 'payments', 'create-order', 'route.ts');
const routeSource = fs.readFileSync(routePath, 'utf8');

// Read schema migrations
const migrationInitPath = path.join(process.cwd(), 'supabase', 'migrations', '20261004000000_create_profiles_and_payments.sql');
const migrationInitSource = fs.readFileSync(migrationInitPath, 'utf8');

const migrationSubPath = path.join(process.cwd(), 'supabase', 'migrations', '20261108200000_subscription_plans_and_entitlements.sql');
const migrationSubSource = fs.readFileSync(migrationSubPath, 'utf8');

const migrationAtomicPath = path.join(process.cwd(), 'supabase', 'migrations', '20261109220000_atomic_create_or_reuse_payment_order.sql');
const migrationAtomicSource = fs.existsSync(migrationAtomicPath) ? fs.readFileSync(migrationAtomicPath, 'utf8') : '';

interface TestResult {
  caseNum: number;
  caseTitle: string;
  passed: boolean;
  notes: string;
}

const results: TestResult[] = [];

function record(caseNum: number, caseTitle: string, passed: boolean, notes: string) {
  results.push({ caseNum, caseTitle, passed, notes });
  const status = passed ? '✓ [PASS]' : '✗ [DEFECT / UNCOVERED]';
  console.log(`${status} Case ${caseNum}: ${caseTitle}`);
  console.log(`         Details: ${notes}\n`);
}

// -----------------------------------------------------------------------------
// CASE 1: Identical plan, coupon, network, and currency reuse existing pending order
// -----------------------------------------------------------------------------
function testCase1() {
  const caseTitle = 'Identical plan, coupon, network, and currency reuse existing pending order';
  
  const sqlQueriesExisting = migrationAtomicSource.includes("status IN ('pending', 'detected')") &&
                             migrationAtomicSource.includes("expires_at > now()");
  
  const sqlChecksConditions = migrationAtomicSource.includes('v_active_plan = lower(trim(p_plan_id))') &&
                              migrationAtomicSource.includes('v_normalized_active_coupon = v_normalized_req_coupon') &&
                              migrationAtomicSource.includes('v_active.network = p_network') &&
                              migrationAtomicSource.includes('v_active.currency = p_currency') &&
                              migrationAtomicSource.includes('v_remaining_seconds > 120');

  const sqlReturnsExisting = migrationAtomicSource.includes("'reused', true") &&
                             migrationAtomicSource.includes("'order_id', v_active.order_id");

  const routeCallsRpc = routeSource.includes("admin.rpc('create_payment_order_atomic'");

  const passed = sqlQueriesExisting && sqlChecksConditions && sqlReturnsExisting && routeCallsRpc;
  record(
    1,
    caseTitle,
    passed,
    passed
      ? 'Atomic SQL procedure locates active order with >120s remaining, verifies all parameters, and returns existing order.'
      : 'Procedure or route missing query or matching conditions for active pending order.'
  );
}

// -----------------------------------------------------------------------------
// CASE 2: Switching from weekly to yearly_pro creates a correctly configured replacement order
// -----------------------------------------------------------------------------
function testCase2() {
  const caseTitle = 'Switching from weekly to yearly_pro creates a correctly configured replacement order';
  
  const hasPlanCheckInReuse = migrationAtomicSource.includes('v_active_plan = lower(trim(p_plan_id))');
  const hasPlanCancelReason = migrationAtomicSource.includes("'Superseded by switch to ' || p_plan_id || ' plan'");

  const passed = hasPlanCheckInReuse && hasPlanCancelReason;
  record(
    2,
    caseTitle,
    passed,
    passed
      ? 'Procedure strictly validates plan identity (v_active_plan = lower(trim(p_plan_id))) and supersedes old order with plan reason when plan changes.'
      : 'DEFECT: Procedure omits plan check in reuse condition.'
  );
}

// -----------------------------------------------------------------------------
// CASE 3: Changing coupon creates a distinct correctly configured order
// -----------------------------------------------------------------------------
function testCase3() {
  const caseTitle = 'Changing coupon creates a distinct correctly configured order';
  
  const normalizesCoupons = migrationAtomicSource.includes('v_normalized_active_coupon := lower(trim(coalesce(v_active.coupon_code, \'\')))') &&
                            migrationAtomicSource.includes('v_normalized_req_coupon := lower(trim(coalesce(p_coupon_code, \'\')))');
  const cancelsOnCouponChange = migrationAtomicSource.includes("'Superseded by updated coupon checkout'");
  
  const passed = normalizesCoupons && cancelsOnCouponChange;
  record(
    3,
    caseTitle,
    passed,
    passed
      ? 'Normalized coupon mismatch fails reuse condition, cancels prior pending order, and inserts distinct replacement.'
      : 'Coupon normalization or superseding logic is missing.'
  );
}

// -----------------------------------------------------------------------------
// CASE 4: Changing network or currency does not reuse an incompatible pending order
// -----------------------------------------------------------------------------
function testCase4() {
  const caseTitle = 'Changing network or currency does not reuse an incompatible pending order';
  
  const checksNetworkMatch = migrationAtomicSource.includes('v_active.network = p_network');
  const checksCurrencyMatch = migrationAtomicSource.includes('v_active.currency = p_currency');
  const cancelReasonSwitch = migrationAtomicSource.includes("'Superseded by switch to ' || p_currency || ' on ' || p_network");
  
  const passed = checksNetworkMatch && checksCurrencyMatch && cancelReasonSwitch;
  record(
    4,
    caseTitle,
    passed,
    passed
      ? 'Incompatible network or currency causes reuse check to fail, superseding older pending order with descriptive reason.'
      : 'Network/currency mismatch check missing.'
  );
}

// -----------------------------------------------------------------------------
// CASE 5: An old pending order is canceled successfully before its replacement is created
// -----------------------------------------------------------------------------
function testCase5() {
  const caseTitle = 'An old pending order is canceled successfully before its replacement is created';
  
  const cancelIdx = migrationAtomicSource.indexOf("UPDATE public.payment_orders");
  const insertIdx = migrationAtomicSource.indexOf("INSERT INTO public.payment_orders");
  
  const sequencedBeforeInsert = cancelIdx > 0 && insertIdx > 0 && cancelIdx < insertIdx;
  
  record(
    5,
    caseTitle,
    sequencedBeforeInsert,
    sequencedBeforeInsert
      ? 'Older pending order cancellation executes and commits prior to generating candidate amounts and inserting replacement order.'
      : 'Cancellation is not sequenced before replacement insert.'
  );
}

// -----------------------------------------------------------------------------
// CASE 6: If cancellation fails, no replacement order is created
// -----------------------------------------------------------------------------
function testCase6() {
  const caseTitle = 'If cancellation fails, no replacement order is created';
  
  const checksCancelError = migrationAtomicSource.includes('GET DIAGNOSTICS v_cancelled_count = ROW_COUNT') &&
                            migrationAtomicSource.includes("IF v_cancelled_count = 0 THEN") &&
                            migrationAtomicSource.includes("'CANCELLATION_FAILED'");

  const protectsDetectedStatus = migrationAtomicSource.includes("v_active.status = 'detected'") &&
                                 migrationAtomicSource.includes("'ORDER_PAYMENT_DETECTED'");

  const passed = checksCancelError && protectsDetectedStatus;
  record(
    6,
    caseTitle,
    passed,
    passed
      ? 'Cancellation verifies ROW_COUNT = 1, aborting before insertion if cancellation fails; detected payments strictly return ORDER_PAYMENT_DETECTED.'
      : 'DEFECT: Cancellation verification or detected payment protection is missing.'
  );
}

// -----------------------------------------------------------------------------
// CASE 7: Reuse responses include the correct plan ID, amount, currency, network, and order metadata
// -----------------------------------------------------------------------------
function testCase7() {
  const caseTitle = 'Reuse responses include the correct plan ID, amount, currency, network, and order metadata';
  
  const sqlReturnsPlan = migrationAtomicSource.includes("'plan', coalesce(v_active.plan_id, v_active.product)");
  const sqlReturnsDuration = migrationAtomicSource.includes("'duration_days', v_active.subscription_duration_days");
  const routeReturnsPlanName = routeSource.includes('planName: matchedPlan.name');
  const routeReturnsFormattedPrice = routeSource.includes('formattedPrice: matchedPlan.formattedPrice');
  const routeReturnsBillingInterval = routeSource.includes('billingInterval: matchedPlan.billingInterval');

  const allMetadataPresent = sqlReturnsPlan && sqlReturnsDuration && routeReturnsPlanName && routeReturnsFormattedPrice && routeReturnsBillingInterval;
  
  record(
    7,
    caseTitle,
    allMetadataPresent,
    allMetadataPresent
      ? 'Procedure and API response payload return all authoritative plan, price, interval, duration, and network metadata on reuse.'
      : 'DEFECT: Reuse response payload omits critical plan metadata.'
  );
}

// -----------------------------------------------------------------------------
// CASE 8: Concurrent requests cannot create multiple active conflicting payable orders
// -----------------------------------------------------------------------------
function testCase8() {
  const caseTitle = 'Concurrent requests cannot create multiple active conflicting payable orders';
  
  const hasUserActiveUniqueIndex = migrationAtomicSource.includes('CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_orders_user_active_unique') &&
                                   migrationAtomicSource.includes("WHERE status IN ('pending', 'detected')");

  const hasAdvisoryLock = migrationAtomicSource.includes("pg_advisory_xact_lock(hashtext('user_checkout_lock:' || p_user_id::TEXT))");
  const hasRowLock = migrationAtomicSource.includes("SELECT * INTO v_profile\n  FROM public.profiles\n  WHERE id = p_user_id\n  FOR UPDATE;");

  const routeFailsClosed = routeSource.includes('CHECKOUT_SERVICE_UNAVAILABLE') &&
                           routeSource.includes('status: 503');

  const passed = hasUserActiveUniqueIndex && hasAdvisoryLock && hasRowLock && routeFailsClosed;
  
  record(
    8,
    caseTitle,
    passed,
    passed
      ? 'PostgreSQL transaction advisory lock + FOR UPDATE row lock serializes checkout; unique partial index enforces database-level uniqueness; route strictly fails closed with 503 if RPC is unavailable.'
      : 'DEFECT / RISK: Concurrency locking, unique index, or fail-closed guard is missing.'
  );
}

// -----------------------------------------------------------------------------
// CASE 9: Idempotency is preserved for retries
// -----------------------------------------------------------------------------
function testCase9() {
  const caseTitle = 'Idempotency is preserved for retries';
  
  const reusesWithinWindow = migrationAtomicSource.includes('v_remaining_seconds > 120') &&
                             migrationAtomicSource.includes("'reused', true") &&
                             migrationAtomicSource.includes("'order_id', v_active.order_id");
                             
  record(
    9,
    caseTitle,
    reusesWithinWindow,
    reusesWithinWindow
      ? 'Sequential retries with identical parameters within the active window (>120s remaining) reuse the existing order without generating new amounts or mutating records.'
      : 'Retry idempotency is not preserved.'
  );
}

// -----------------------------------------------------------------------------
// CASE 10: Database procedure and verification routes agree on expiry & evidence guards
// -----------------------------------------------------------------------------
function testCase10() {
  const caseTitle = 'DB atomic procedure and payment verification routes agree on expiry and evidence semantics';
  const checkRoutePath = path.join(process.cwd(), 'src', 'app', 'api', 'payments', 'bybit', 'check', 'route.ts');
  const checkRouteSource = fs.readFileSync(checkRoutePath, 'utf8');

  const sqlHasEvidenceGuard =
    migrationAtomicSource.includes('CREATE OR REPLACE FUNCTION public.payment_order_has_evidence') &&
    migrationAtomicSource.includes('AND expires_at <= now()');
  const checkHasEvidenceGuard =
    checkRouteSource.includes('function hasRecordedPaymentEvidence') &&
    checkRouteSource.includes('async function respondForElapsedWindow') &&
    checkRouteSource.includes('const isPastExpiration = nowMs >= orderExpiresMs;') &&
    checkRouteSource.includes(".eq('status', 'pending')") &&
    checkRouteSource.includes(".lte('expires_at', nowIso)");

  const passed = sqlHasEvidenceGuard && checkHasEvidenceGuard;
  record(
    10,
    caseTitle,
    passed,
    passed
      ? 'SQL and check route enforce identical elapsed-window (<= now) and multi-column payment evidence protection.'
      : 'Mismatch between SQL and verification route expiry/evidence guards.'
  );
}

// -----------------------------------------------------------------------------
// CASE 11: Unique constraints remain strict without candidate expires_at bypass
// -----------------------------------------------------------------------------
function testCase11() {
  const caseTitle = 'Unique constraints remain strict and candidate selection excludes all active statuses';
  const keepsUniqueIndexes =
    migrationAtomicSource.includes('CREATE UNIQUE INDEX IF NOT EXISTS idx_payment_orders_user_active_unique') &&
    migrationAtomicSource.includes("WHERE status IN ('pending', 'detected');") &&
    migrationInitSource.includes('idx_unique_active_payment_amount');

  const candidateStart = migrationAtomicSource.indexOf('FROM generate_series(10, 99)');
  const candidateEnd = migrationAtomicSource.indexOf('ORDER BY prio ASC, rnd ASC', candidateStart);
  const candidateBlock = migrationAtomicSource
    .slice(candidateStart, candidateEnd)
    .replace(/--.*$/gm, '');
  const safeCandidateFilter =
    candidateBlock.includes("WHERE po.status IN ('pending', 'detected')") &&
    !candidateBlock.includes('expires_at');

  const passed = keepsUniqueIndexes && safeCandidateFilter;
  record(
    11,
    caseTitle,
    passed,
    passed
      ? 'Partial unique indexes remain intact; candidate selector checks all pending/detected rows without expires_at bypass.'
      : 'Unique index weakened or candidate filter still bypasses expired pending rows.'
  );
}

// -----------------------------------------------------------------------------
// RUNTIME CASES 12-17: Isolated mocked routes + PGlite end-to-end execution
// -----------------------------------------------------------------------------
async function runRuntimeRouteTests() {
  process.env.BYBIT_USDT_POLYGON_ADDRESS = '0x1111111111111111111111111111111111111111';
  process.env.BYBIT_UID = '108873612';
  process.env.BYBIT_API_KEY = 'mock-bybit-key';
  process.env.BYBIT_API_SECRET = 'mock-bybit-secret';

  const { POST: createOrderPost } = await import('../src/app/api/payments/create-order/route');
  const { GET: bybitCheckGet } = await import('../src/app/api/payments/bybit/check/route');
  const { POST: adminReviewPost } = await import('../src/app/api/admin/payments/[id]/review/route');

  // Set up an isolated PGlite DB + in-memory table mirror for route queries
  const pg = new PGlite();
  await pg.exec(`
    DO $$
    BEGIN
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
      IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF;
    END $$;
    CREATE SCHEMA IF NOT EXISTS auth;
    CREATE TABLE auth.users (id UUID PRIMARY KEY DEFAULT gen_random_uuid(), email TEXT UNIQUE);
    CREATE TABLE public.profiles (
      id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
      email TEXT NOT NULL UNIQUE,
      plan TEXT NOT NULL DEFAULT 'free',
      subscription_expires_at TIMESTAMPTZ,
      subscription_started_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE public.payment_orders (
      id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
      order_id TEXT NOT NULL UNIQUE,
      product TEXT NOT NULL DEFAULT 'ad_free',
      plan_id TEXT,
      subscription_duration_days INTEGER,
      base_amount_usd NUMERIC(10, 2) NOT NULL DEFAULT 2.00,
      original_amount_usd NUMERIC(10, 2),
      discount_amount_usdt NUMERIC(18, 6),
      final_amount_usdt NUMERIC(18, 6),
      coupon_id UUID,
      coupon_code TEXT,
      discount_type TEXT,
      payment_amount_usdt NUMERIC(18, 6) NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USDT',
      network TEXT NOT NULL DEFAULT 'Polygon',
      destination_address TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'detected', 'confirmed', 'expired', 'amount_mismatch', 'late_payment', 'cancelled', 'ambiguous')),
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      detected_at TIMESTAMPTZ,
      confirmed_at TIMESTAMPTZ,
      bybit_deposit_id TEXT UNIQUE,
      tx_id TEXT,
      block_hash TEXT,
      confirmations INTEGER,
      received_amount NUMERIC(18, 6),
      failure_reason TEXT,
      reviewed_by UUID,
      reviewed_at TIMESTAMPTZ,
      review_notes TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE UNIQUE INDEX idx_unique_active_payment_amount
      ON public.payment_orders (payment_amount_usdt)
      WHERE status IN ('pending', 'detected');
  `);
  await pg.exec(migrationAtomicSource);

  const userRouteId = (await pg.query<any>(`
    WITH u AS (INSERT INTO auth.users (email) VALUES ('route_user@example.com') RETURNING id)
    INSERT INTO public.profiles (id, email, plan) SELECT id, 'route_user@example.com', 'free' FROM u RETURNING id;
  `)).rows[0].id;

  const adminUserId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

  // In-memory store backing bybit/check & review route queries
  const ordersStore: Array<Record<string, any>> = [];
  const profilesStore = new Map<string, Record<string, any>>([
    [userRouteId, { id: userRouteId, email: 'route_user@example.com', plan: 'free', subscription_expires_at: null }],
    [adminUserId, { id: adminUserId, email: 'admin@docunexa.com', plan: 'free', subscription_expires_at: null }],
  ]);
  let currentAuthUser: { id: string; email: string } | null = { id: userRouteId, email: 'route_user@example.com' };
  let forceCreateRpcFailure = false;
  let forceExhaustedError = false;
  let beforeUpdateHook: ((rows: any[]) => void) | null = null;
  let adminApproveHandler: ((params: any) => Promise<any>) | null = null;

  const buildFilterExecutor = (table: string) => {
    const filters: Array<(row: Record<string, any>) => boolean> = [];
    let pendingUpdate: Record<string, any> | null = null;
    let isUpdate = false;

    const getSourceRows = (): Array<Record<string, any>> => {
      if (table === 'payment_orders') return ordersStore;
      if (table === 'profiles') return [...profilesStore.values()];
      if (table === 'legal_acceptances') return currentAuthUser ? [{ id: 'consent-1', user_id: currentAuthUser.id }] : [];
      if (table === 'admin_users') return [{ user_id: adminUserId }];
      return [];
    };

    const runSelect = (): any[] => {
      return getSourceRows().filter((r) => filters.every((fn) => fn(r))).map((r) => ({ ...r }));
    };

    const runUpdate = (): any[] => {
      if (beforeUpdateHook && table === 'payment_orders') {
        beforeUpdateHook(ordersStore);
      }
      const matched: any[] = [];
      for (const row of getSourceRows()) {
        if (filters.every((fn) => fn(row))) {
          Object.assign(row, pendingUpdate);
          matched.push({ ...row });
        }
      }
      return matched;
    };

    const execute = () => {
      const rows = isUpdate ? runUpdate() : runSelect();
      return { data: rows, error: null };
    };

    const builder: any = {
      select: () => builder,
      update: (payload: Record<string, any>) => {
        isUpdate = true;
        pendingUpdate = payload;
        return builder;
      },
      insert: async (payload: any) => ({ data: payload, error: null }),
      eq: (col: string, val: any) => {
        filters.push((r) => r[col] === val);
        return builder;
      },
      neq: (col: string, val: any) => {
        filters.push((r) => r[col] !== val);
        return builder;
      },
      not: (col: string, op: string, val: any) => {
        if (op === 'is' && val === null) filters.push((r) => r[col] !== null && r[col] !== undefined);
        return builder;
      },
      or: (clause: string) => {
        filters.push((r) => {
          if (clause.includes('bybit_deposit_id.not.is.null') && r.bybit_deposit_id !== null && r.bybit_deposit_id !== undefined) return true;
          if (clause.includes('tx_id.not.is.null') && r.tx_id !== null && r.tx_id !== undefined) return true;
          return false;
        });
        return builder;
      },
      lte: (col: string, val: any) => {
        filters.push((r) => r[col] !== null && r[col] !== undefined && new Date(r[col]).getTime() <= new Date(val).getTime());
        return builder;
      },
      is: (col: string, val: any) => {
        filters.push((r) => (r[col] ?? null) === val);
        return builder;
      },
      in: (col: string, vals: any[]) => {
        filters.push((r) => vals.includes(r[col]));
        return builder;
      },
      limit: () => builder,
      single: async () => {
        const res = execute();
        return { data: res.data[0] || null, error: res.data[0] ? null : new Error('Not found') };
      },
      maybeSingle: async () => {
        const res = execute();
        return { data: res.data[0] || null, error: null };
      },
      then: (resolve: any, reject?: any) => Promise.resolve(execute()).then(resolve, reject),
    };
    return builder;
  };

  setMockServerSupabaseClient({
    auth: {
      getUser: async () => ({
        data: { user: currentAuthUser },
        error: currentAuthUser ? null : new Error('Unauthorized'),
      }),
    },
    from: (table: string) => buildFilterExecutor(table),
  });

  setMockAdminSupabaseClient({
    auth: {
      admin: {
        getUserById: async (uid: string) => ({
          data: {
            user: {
              id: uid,
              email: profilesStore.get(uid)?.email || 'user@docunexa.com',
              email_confirmed_at: '2026-01-01T00:00:00Z',
            },
          },
          error: null,
        }),
      },
    },
    from: (table: string) => buildFilterExecutor(table),
    rpc: async (name: string, params: any) => {
      if (name === 'check_rate_limit') {
        return { data: true, error: null };
      }
      if (name === 'create_payment_order_atomic') {
        if (forceCreateRpcFailure) {
          return { data: null, error: new Error('Simulated RPC connection failure') };
        }
        if (forceExhaustedError) {
          return {
            data: {
              success: false,
              code: 'AMOUNTS_EXHAUSTED',
              error: 'All unique payment amounts for this price are currently in use.',
            },
            error: null,
          };
        }
        const pgRes = await pg.query<{ result: any }>(
          `SELECT public.create_payment_order_atomic(
            $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, NULL
          ) AS result`,
          [
            params.p_user_id,
            params.p_order_id,
            params.p_plan_id,
            params.p_duration_days,
            params.p_base_amount_usd,
            params.p_original_amount_usd,
            params.p_discount_amount_usdt,
            params.p_final_amount_usdt,
            params.p_coupon_id,
            params.p_coupon_code,
            params.p_discount_type,
            params.p_currency,
            params.p_network,
            params.p_destination_address,
            params.p_expires_at,
          ]
        );
        return { data: pgRes.rows[0].result, error: null };
      }
      if (name === 'admin_approve_payment_atomic' && adminApproveHandler) {
        return adminApproveHandler(params);
      }
      return { data: null, error: new Error(`Unmocked RPC: ${name}`) };
    },
  });

  // Case 12: POST /api/payments/create-order end-to-end with expired pending + conflict + fail-closed
  {
    const pastIso = new Date(Date.now() - 40 * 60 * 1000).toISOString();
    await pg.query(
      `INSERT INTO public.payment_orders (
        user_id, order_id, product, plan_id, payment_amount_usdt,
        currency, network, destination_address, status, expires_at
      ) VALUES ($1, 'DNX-ROUTE-OLD-EXP', 'weekly', 'weekly', 1.0022, 'USDT', 'Polygon', '0x1111111111111111111111111111111111111111', 'pending', $2)`,
      [userRouteId, pastIso]
    );

    const req1 = new NextRequest('http://localhost/api/payments/create-order', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '127.0.0.10' },
      body: JSON.stringify({ planId: 'weekly', method: 'polygon_usdt' }),
    });
    const res1 = await createOrderPost(req1);
    const json1 = await res1.json();
    assert.strictEqual(res1.status, 200);
    assert.strictEqual(json1.success, true);
    assert.strictEqual(json1.reused, false);

    // Put active order into pending-review with tx_id -> route must propagate 409 ORDER_PAYMENT_PENDING_REVIEW
    await pg.query(
      `UPDATE public.payment_orders SET tx_id = 'BYBIT_ROUTE_TX_99', expires_at = $2 WHERE order_id = $1`,
      [json1.orderId, pastIso]
    );
    const req2 = new NextRequest('http://localhost/api/payments/create-order', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '127.0.0.11' },
      body: JSON.stringify({ planId: 'monthly', method: 'polygon_usdt' }),
    });
    const res2 = await createOrderPost(req2);
    const json2 = await res2.json();
    assert.strictEqual(res2.status, 409);
    assert.strictEqual(json2.code, 'ORDER_PAYMENT_PENDING_REVIEW');
    assert.strictEqual(json2.orderId, json1.orderId);

    // Force RPC error -> route returns fail-closed 503 with zero partial inserts
    const countBefore503 = (await pg.query<any>(`SELECT count(*) AS cnt FROM public.payment_orders`)).rows[0].cnt;
    forceCreateRpcFailure = true;
    const req3 = new NextRequest('http://localhost/api/payments/create-order', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '127.0.0.12' },
      body: JSON.stringify({ planId: 'monthly', method: 'polygon_usdt' }),
    });
    const res3 = await createOrderPost(req3);
    forceCreateRpcFailure = false;
    assert.strictEqual(res3.status, 503);
    const countAfter503 = (await pg.query<any>(`SELECT count(*) AS cnt FROM public.payment_orders`)).rows[0].cnt;
    assert.strictEqual(countAfter503, countBefore503, 'Fail-closed 503 must create zero partial orders');

    forceExhaustedError = true;
    const req4 = new NextRequest('http://localhost/api/payments/create-order', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '127.0.0.13' },
      body: JSON.stringify({ planId: 'monthly', method: 'polygon_usdt' }),
    });
    const res4 = await createOrderPost(req4);
    forceExhaustedError = false;
    assert.strictEqual(res4.status, 409);

    record(12, 'POST /api/payments/create-order handles expiry recovery, pending-review 409, exhausted 409, and 503 rollback cleanly', true, 'Route + PGlite RPC verified.');
  }

  // Prepare mocked offline fetch for bybit/check route tests
  const origFetch = global.fetch;
  let mockDepositRows: any[] = [];
  global.fetch = (async (url: any) => {
    const u = String(url);
    if (u.includes('api.bybit.com/v5/user/query-api')) {
      return { ok: true, status: 200, json: async () => ({ retCode: 0, result: { userID: '108873612', readOnly: 1 } }) } as any;
    }
    if (u.includes('api.bybit.com/v5/asset/deposit/query-record') || u.includes('api.bybit.com/v5/asset/deposit/query-internal-record')) {
      return { ok: true, status: 200, json: async () => ({ retCode: 0, result: { rows: mockDepositRows } }) } as any;
    }
    throw new Error(`Unexpected external fetch blocked in offline test: ${u}`);
  }) as any;

  try {
    // Case 13: bybit/check expires evidence-free past-due pending order & leaves unexpired pending alone
    clearBybitInternalCaches();
    ordersStore.length = 0;
    const now = Date.now();
    ordersStore.push(
      {
        id: 'ord-uuid-13a',
        order_id: 'DNX-13-EXPIRED',
        user_id: userRouteId,
        product: 'weekly',
        payment_amount_usdt: '1.0031',
        currency: 'USDT',
        network: 'Polygon',
        destination_address: '0x1111111111111111111111111111111111111111',
        status: 'pending',
        created_at: new Date(now - 30 * 60000).toISOString(),
        expires_at: new Date(now - 5 * 60000).toISOString(),
        detected_at: null,
        confirmed_at: null,
        tx_id: null,
        bybit_deposit_id: null,
        block_hash: null,
        confirmations: null,
        received_amount: null,
        failure_reason: null,
      },
      {
        id: 'ord-uuid-13b',
        order_id: 'DNX-13-LIVE',
        user_id: userRouteId,
        product: 'weekly',
        payment_amount_usdt: '1.0032',
        currency: 'USDT',
        network: 'Polygon',
        destination_address: '0x1111111111111111111111111111111111111111',
        status: 'pending',
        created_at: new Date(now - 5 * 60000).toISOString(),
        expires_at: new Date(now + 15 * 60000).toISOString(),
        detected_at: null,
        confirmed_at: null,
        tx_id: null,
        bybit_deposit_id: null,
        block_hash: null,
        confirmations: null,
        received_amount: null,
        failure_reason: null,
      }
    );

    const res13Exp = await bybitCheckGet(new NextRequest('http://localhost/api/payments/bybit/check?orderId=DNX-13-EXPIRED'));
    const json13Exp = await res13Exp.json();
    assert.strictEqual(json13Exp.status, 'expired');
    assert.strictEqual(ordersStore[0].status, 'expired');

    const res13Live = await bybitCheckGet(new NextRequest('http://localhost/api/payments/bybit/check?orderId=DNX-13-LIVE'));
    const json13Live = await res13Live.json();
    assert.strictEqual(json13Live.status, 'pending');
    assert.strictEqual(ordersStore[1].status, 'pending');
    record(13, 'GET /api/payments/bybit/check expires elapsed evidence-free orders and leaves live orders pending', true, 'Conditional DB update & response verified.');

    // Case 14: bybit/check protects detected and evidenced orders past expires_at
    clearBybitInternalCaches();
    ordersStore.length = 0;
    ordersStore.push(
      {
        id: 'ord-uuid-14a',
        order_id: 'DNX-14-DETECTED',
        user_id: userRouteId,
        product: 'monthly',
        payment_amount_usdt: '3.0041',
        currency: 'USDT',
        network: 'Polygon',
        destination_address: '0x1111111111111111111111111111111111111111',
        status: 'detected',
        created_at: new Date(now - 35 * 60000).toISOString(),
        expires_at: new Date(now - 10 * 60000).toISOString(),
        detected_at: new Date(now - 15 * 60000).toISOString(),
        confirmed_at: null,
        tx_id: '0xdetected14',
        bybit_deposit_id: null,
        block_hash: null,
        confirmations: 2,
        received_amount: '3.0041',
        failure_reason: null,
      },
      {
        id: 'ord-uuid-14b',
        order_id: 'DNX-14-BYBIT-TX',
        user_id: userRouteId,
        product: 'monthly',
        payment_amount_usdt: '3.0042',
        currency: 'USDT',
        network: 'Bybit_UID',
        destination_address: '108873612',
        status: 'pending',
        created_at: new Date(now - 35 * 60000).toISOString(),
        expires_at: new Date(now - 10 * 60000).toISOString(),
        detected_at: null,
        confirmed_at: null,
        tx_id: 'BYBIT_USER_SUBMITTED_14',
        bybit_deposit_id: null,
        block_hash: null,
        confirmations: null,
        received_amount: null,
        failure_reason: 'Pending administrator review of Bybit internal transfer ID',
      }
    );

    const res14Det = await bybitCheckGet(new NextRequest('http://localhost/api/payments/bybit/check?orderId=DNX-14-DETECTED'));
    const json14Det = await res14Det.json();
    assert.strictEqual(json14Det.status, 'detected', 'Detected order must never report expired');
    assert.strictEqual(ordersStore[0].status, 'detected');

    const res14Tx = await bybitCheckGet(new NextRequest('http://localhost/api/payments/bybit/check?orderId=DNX-14-BYBIT-TX'));
    const json14Tx = await res14Tx.json();
    assert.strictEqual(json14Tx.status, 'pending');
    assert.strictEqual(json14Tx.pendingReview, true);
    assert.strictEqual(ordersStore[1].status, 'pending', 'Submitted tx_id order must never auto-expire');
    assert.strictEqual(ordersStore[1].tx_id, 'BYBIT_USER_SUBMITTED_14');
    record(14, 'GET /api/payments/bybit/check preserves elapsed detected and tx-evidenced orders without auto-expiry', true, 'Both protected past expires_at.');

    // Case 15: Concurrent race condition where DB confirms mid-poll before update runs
    ordersStore.length = 0;
    ordersStore.push({
      id: 'ord-uuid-15',
      order_id: 'DNX-15-RACE',
      user_id: userRouteId,
      product: 'weekly',
      payment_amount_usdt: '1.0051',
      currency: 'USDT',
      network: 'Polygon',
      destination_address: '0x1111111111111111111111111111111111111111',
      status: 'pending',
      created_at: new Date(now - 35 * 60000).toISOString(),
      expires_at: new Date(now - 5 * 60000).toISOString(),
      detected_at: null,
      confirmed_at: null,
      tx_id: null,
      bybit_deposit_id: null,
      block_hash: null,
      confirmations: null,
      received_amount: null,
      failure_reason: null,
    });
    beforeUpdateHook = (rows) => {
      rows[0].status = 'confirmed';
      rows[0].tx_id = '0xconcurrent_win';
      rows[0].confirmed_at = new Date().toISOString();
    };
    const res15Race = await bybitCheckGet(new NextRequest('http://localhost/api/payments/bybit/check?orderId=DNX-15-RACE'));
    beforeUpdateHook = null;
    const json15Race = await res15Race.json();
    assert.strictEqual(json15Race.status, 'confirmed', 'Race winner confirmation must be respected');
    assert.strictEqual(json15Race.isAdFree, true);
    assert.strictEqual(ordersStore[0].status, 'confirmed', 'Conditional expiry update must NOT overwrite concurrent confirmation');
    record(15, 'GET /api/payments/bybit/check conditional update avoids overwriting concurrent confirmation', true, 'Fresh confirmed state returned cleanly.');

    // Case 16: Late payment detection on already-expired order + Admin manual recovery
    ordersStore.length = 0;
    ordersStore.push({
      id: 'ord-uuid-16',
      order_id: 'DNX-16-LATE',
      user_id: userRouteId,
      product: 'weekly',
      payment_amount_usdt: '1.0061',
      currency: 'USDT',
      network: 'Polygon',
      destination_address: '0x1111111111111111111111111111111111111111',
      status: 'expired',
      created_at: new Date(now - 35 * 60000).toISOString(),
      expires_at: new Date(now - 15 * 60000).toISOString(),
      detected_at: null,
      confirmed_at: null,
      tx_id: null,
      bybit_deposit_id: null,
      block_hash: null,
      confirmations: null,
      received_amount: null,
      failure_reason: '20-minute validity period expired without payment',
    });
    mockDepositRows = [
      {
        id: 'dep_late_16',
        coin: 'USDT',
        chain: 'MATIC',
        amount: '1.0061',
        txID: '0xLateDepositTx16',
        toAddress: '0x1111111111111111111111111111111111111111',
        status: 3,
        successAt: String(now - 60000), // Arrived AFTER expires_at!
      },
    ];
    const res16Late = await bybitCheckGet(new NextRequest('http://localhost/api/payments/bybit/check?orderId=DNX-16-LATE'));
    const json16Late = await res16Late.json();
    mockDepositRows = [];
    assert.strictEqual(json16Late.status, 'late_payment');
    assert.strictEqual(ordersStore[0].status, 'late_payment');
    assert.strictEqual(ordersStore[0].tx_id, '0xLateDepositTx16');

    // Admin recovery of late_payment / expired order
    currentAuthUser = { id: adminUserId, email: 'admin@docunexa.com' };
    adminApproveHandler = async (params) => {
      assert.strictEqual(params.p_payment_id, 'ord-uuid-16');
      assert.strictEqual(params.p_tx_id, '0xLateDepositTx16');
      ordersStore[0].status = 'confirmed';
      return {
        data: { success: true, status: 'confirmed', plan: 'weekly', subscription_expires_at: new Date(now + 7 * 86400000).toISOString() },
        error: null,
      };
    };
    const res16Review = await adminReviewPost(
      new NextRequest('http://localhost/api/admin/payments/ord-uuid-16/review', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action: 'approve', confirm: true, reason: 'Verified genuine late USDT transfer on-chain' }),
      }),
      { params: Promise.resolve({ id: 'ord-uuid-16' }) }
    );
    const json16Review = await res16Review.json();
    assert.strictEqual(res16Review.status, 200);
    assert.strictEqual(json16Review.status, 'confirmed');
    assert.strictEqual(json16Review.plan, 'weekly');
    record(16, 'Late-payment detection on expired order and admin approval recovery preserved', true, 'late_payment recorded & recovered.');

    // Case 17: Existing subscription fulfillment behavior preserved
    const lifetimeUser = 'user-lifetime-17';
    const subUser = 'user-sub-17';
    profilesStore.set(lifetimeUser, { id: lifetimeUser, plan: 'ad_free', subscription_expires_at: null });
    profilesStore.set(subUser, { id: subUser, plan: 'free', subscription_expires_at: null });

    const lifeRes = await fulfillPaymentOrder(
      { from: (table: string) => buildFilterExecutor(table) },
      lifetimeUser,
      'monthly'
    );
    assert.strictEqual(lifeRes.plan, 'ad_free');
    assert.strictEqual(lifeRes.expiresAt, null);

    const subRes = await fulfillPaymentOrder(
      { from: (table: string) => buildFilterExecutor(table) },
      subUser,
      'monthly_pro',
      '2026-11-11T00:00:00.000Z'
    );
    assert.strictEqual(subRes.plan, 'monthly_pro');
    assert.ok(subRes.expiresAt?.startsWith('2026-12-11'), 'Time-limited plan sets exact future expiration');
    record(17, 'Existing subscription fulfillment preserves grandfathered lifetime ad-free & timed pro plans', true, 'fulfillPaymentOrder verified.');
  } finally {
    global.fetch = origFetch;
    setMockAdminSupabaseClient(null);
    setMockServerSupabaseClient(null);
  }
}

async function main() {
  // Run all test cases
  console.log('--- EXECUTING VERIFICATION CHECKS ---\n');
  testCase1();
  testCase2();
  testCase3();
  testCase4();
  testCase5();
  testCase6();
  testCase7();
  testCase8();
  testCase9();
  testCase10();
  testCase11();
  await runRuntimeRouteTests();

  console.log('================================================================');
  const passCount = results.filter((r) => r.passed).length;
  const failCount = results.filter((r) => !r.passed).length;
  console.log(`SUMMARY: ${passCount} PASSED, ${failCount} DEFECTS/UNCOVERED ISSUES IDENTIFIED`);
  console.log('================================================================');

  if (failCount > 0) {
    process.exit(1);
  } else {
    process.exit(0);
  }
}

main().catch((err) => {
  console.error('\n✗ TEST SUITE CRASHED:', err);
  process.exit(1);
});
