/**
 * DocuNexa 2.0 — Persistent AI usage ledger and RPC privilege regression tests.
 *
 * All Supabase calls are mocked. No live database or provider request is made.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

process.env.DOCUNEXA_TEST_ENV = 'true';
process.env.DOCUNEXA_AI_USAGE_LEDGER_DB_ENABLED = 'true';
process.env.VERCEL_ENV = 'production';
process.env.AI_DAILY_TOKEN_LIMIT_FREE = '10000';
process.env.AI_MONTHLY_SPEND_LIMIT_USD = '25';

import {
  AiBudgetExceededError,
  AiQuotaExceededError,
  AiUsageSettlementError,
  AiRequestInProgressError,
} from '../src/lib/ai/types';
import { AiGateway } from '../src/lib/ai/gateway';
import { MockProviderAdapter } from '../src/lib/ai/providers/mockAdapter';
import { AiUsageLedger } from '../src/lib/ai/usageLedger';
import { setMockAdminSupabaseClient } from '../src/lib/supabase/server';

type RpcCall = { name: string; args: Record<string, unknown> };

async function runTests() {
  let passed = 0;
  let total = 0;
  const calls: RpcCall[] = [];
  let rpcData: any = { success: true };
  let rpcError: any = null;
  let failingRpcName: string | null = null;

  const mockAdmin = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args });
      const scopedError =
        failingRpcName === name ? { code: 'PGRST_TEST', message: 'synthetic RPC failure' } : null;
      return { data: rpcData, error: rpcError || scopedError };
    },
  };

  async function test(name: string, fn: () => void | Promise<void>) {
    total += 1;
    try {
      await fn();
      passed += 1;
      console.log(`✓ [PASS] ${name}`);
    } catch (error: any) {
      console.error(`✗ [FAIL] ${name}: ${error?.message || error}`);
      throw error;
    }
  }

  setMockAdminSupabaseClient(mockAdmin as any);

  try {
    const ledger = AiUsageLedger.resetInstance();

    await test('Vercel Production deployment uses the persistent database ledger without test overrides', async () => {
      const saved = {
        testEnv: process.env.DOCUNEXA_TEST_ENV,
        dbEnabled: process.env.DOCUNEXA_AI_USAGE_LEDGER_DB_ENABLED,
        vercelEnv: process.env.VERCEL_ENV,
      };
      try {
        delete process.env.DOCUNEXA_TEST_ENV;
        delete process.env.DOCUNEXA_AI_USAGE_LEDGER_DB_ENABLED;
        process.env.VERCEL_ENV = 'production';

        const before = calls.length;
        const result = await ledger.reserve({
          userId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          requestId: 'ai-request-001',
          tier: 'free',
          estimatedTokens: 1200,
          estimatedCostUsd: 0.0025,
        });

        assert.deepEqual(result, { reservationId: 'ai-request-001', allowed: true });
        assert.equal(calls.length, before + 1);
        assert.equal(calls.at(-1)?.name, 'reserve_ai_tokens');
        assert.deepEqual(calls.at(-1)?.args, {
          p_request_id: 'ai-request-001',
          p_user_id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
          p_tier: 'free',
          p_estimated_tokens: 1200,
          p_daily_limit: 10000,
          p_monthly_spend_limit: 25,
          p_estimated_cost_usd: 0.0025,
        });
      } finally {
        if (saved.testEnv === undefined) delete process.env.DOCUNEXA_TEST_ENV;
        else process.env.DOCUNEXA_TEST_ENV = saved.testEnv;
        if (saved.dbEnabled === undefined) delete process.env.DOCUNEXA_AI_USAGE_LEDGER_DB_ENABLED;
        else process.env.DOCUNEXA_AI_USAGE_LEDGER_DB_ENABLED = saved.dbEnabled;
        if (saved.vercelEnv === undefined) delete process.env.VERCEL_ENV;
        else process.env.VERCEL_ENV = saved.vercelEnv;
      }
    });

    await test('Anonymous requests do not send a non-UUID user identifier to PostgreSQL', async () => {
      await ledger.reserve({
        requestId: 'ai-request-anonymous',
        tier: 'free',
        estimatedTokens: 50,
        estimatedCostUsd: 0.0001,
      });
      assert.equal(calls.at(-1)?.args.p_user_id, null);
    });

    await test('Usage settlement records the actual provider and selected model', async () => {
      await ledger.settle(
        'ai-request-001',
        {
          promptTokens: 1000,
          completionTokens: 250,
          totalTokens: 1250,
          estimatedCostUsd: 0.003,
        },
        'nvidia',
        'deepseek-ai/deepseek-v4.1-flash'
      );

      const call = calls.at(-1)!;
      assert.equal(call.name, 'settle_ai_tokens');
      assert.deepEqual(call.args, {
        p_request_id: 'ai-request-001',
        p_provider: 'nvidia',
        p_model: 'deepseek-ai/deepseek-v4.1-flash',
        p_prompt_tokens: 1000,
        p_completion_tokens: 250,
        p_estimated_cost_usd: 0.003,
      });
    });

    await test('Cancellation uses the durable request ID', async () => {
      await ledger.cancel('ai-request-001');
      assert.equal(calls.at(-1)?.name, 'cancel_ai_tokens');
      assert.deepEqual(calls.at(-1)?.args, { p_request_id: 'ai-request-001' });
    });

    await test('Fallback cost increases remain subject to the configured monthly cap', async () => {
      await ledger.increaseReservation('ai-request-001', 0.001);
      assert.equal(calls.at(-1)?.name, 'increase_ai_reservation');
      assert.deepEqual(calls.at(-1)?.args, {
        p_request_id: 'ai-request-001',
        p_additional_cost_usd: 0.001,
        p_monthly_spend_limit: 25,
      });
    });

    await test('Daily quota rejection fails closed', async () => {
      rpcData = { success: false, error: 'QUOTA_EXCEEDED', message: 'Daily quota reached' };
      await assert.rejects(
        () => ledger.reserve({ requestId: 'ai-request-quota', tier: 'free' }),
        (error: any) => error instanceof AiQuotaExceededError && error.message === 'Daily quota reached'
      );
      rpcData = { success: true };
    });

    await test('An active request ID is rejected instead of replaying a billable provider call', async () => {
      rpcData = {
        success: false,
        error: 'REQUEST_ALREADY_IN_PROGRESS',
        message: 'This request already has an active usage reservation',
      };
      await assert.rejects(
        () => ledger.reserve({
          requestId: 'ai-request-already-active',
          tier: 'free',
          estimatedTokens: 50,
          estimatedCostUsd: 0.0001,
        }),
        (error: any) => error instanceof AiRequestInProgressError && error.statusCode === 409
      );
      rpcData = { success: true };
    });

    await test('Monthly budget rejection fails closed', async () => {
      rpcData = { success: false, error: 'MONTHLY_BUDGET_EXCEEDED', message: 'Monthly budget reached' };
      await assert.rejects(
        () => ledger.reserve({ requestId: 'ai-request-budget', tier: 'free' }),
        (error: any) => error instanceof AiBudgetExceededError && error.message === 'Monthly budget reached'
      );
      rpcData = { success: true };
    });

    await test('Missing production RPC fails closed without using in-memory fallback', async () => {
      rpcError = { code: 'PGRST202', message: 'function not found' };
      await assert.rejects(
        () => ledger.reserve({ requestId: 'ai-request-no-rpc', tier: 'free' }),
        (error: any) => error instanceof AiBudgetExceededError && error.message.includes('database synchronization')
      );
      rpcError = null;
    });

    await test('Migration revokes public/anon/authenticated access and grants service_role only', () => {
      const sql = readFileSync(
        join(process.cwd(), 'supabase/migrations/20261128113601_harden_ai_usage_ledger_rpc_execute.sql'),
        'utf8'
      );
      for (const fn of [
        'reserve_ai_tokens',
        'settle_ai_tokens',
        'cancel_ai_tokens',
        'increase_ai_reservation',
      ]) {
        const section = sql.split(`FUNCTION public.${fn}`)[1];
        assert.ok(section, `Missing privilege statement for ${fn}`);
      }
      assert.equal((sql.match(/FROM PUBLIC, anon, authenticated/g) || []).length, 4);
      assert.equal((sql.match(/TO service_role/g) || []).length, 4);
    });

    await test('Final RPC definitions use ordered advisory locks where needed and row-lock cancellation', () => {
      const validationSql = readFileSync(
        join(process.cwd(), 'supabase/migrations/20261129172854_harden_ai_usage_ledger_settlement_validation.sql'),
        'utf8'
      );
      const serializedSql = readFileSync(
        join(process.cwd(), 'supabase/migrations/20261129170117_serialize_ai_usage_budget_ledger.sql'),
        'utf8'
      );
      const accountingMonthSql = readFileSync(
        join(process.cwd(), 'supabase/migrations/20261130140918_fix_ai_usage_reservation_accounting_month.sql'),
        'utf8'
      );

      function functionBody(sql: string, functionName: string): string {
        const start = sql.indexOf(`CREATE OR REPLACE FUNCTION public.${functionName}`);
        assert.ok(start >= 0, `Missing final function definition for ${functionName}`);
        const nextFunction = sql.indexOf('CREATE OR REPLACE FUNCTION public.', start + 1);
        const nextGrant = sql.indexOf('REVOKE ALL ON FUNCTION', start + 1);
        const stops = [nextFunction, nextGrant].filter((value) => value >= 0);
        const end = stops.length ? Math.min(...stops) : sql.length;
        return sql.slice(start, end);
      }

      const reserve = functionBody(validationSql, 'reserve_ai_tokens');
      const cancel = functionBody(serializedSql, 'cancel_ai_tokens');
      const settle = functionBody(accountingMonthSql, 'settle_ai_tokens');
      const increase = functionBody(accountingMonthSql, 'increase_ai_reservation');

      for (const [name, body] of [
        ['reserve_ai_tokens', reserve],
        ['settle_ai_tokens', settle],
        ['increase_ai_reservation', increase],
      ] as const) {
        assert.ok(body.includes('pg_catalog.pg_advisory_xact_lock'), name + ' must serialize monthly budget mutations');
        assert.ok(body.includes('SET search_path = pg_catalog, public, pg_temp'), name + ' must use the hardened search path');
      }

      assert.ok(cancel.includes('FOR UPDATE'), 'Cancellation must lock the reservation row before changing status');
      assert.ok(cancel.includes('SET search_path = pg_catalog, public, pg_temp'));

      for (const [name, body] of [
        ['settle_ai_tokens', settle],
        ['increase_ai_reservation', increase],
      ] as const) {
        assert.ok(
          body.replace(/\s+/g, ' ').includes('SELECT created_at INTO v_reservation_created_at'),
          name + ' must retrieve the reservation timestamp before acquiring the accounting-month lock'
        );
        assert.ok(
          body.includes("date_trunc('month', v_reservation_created_at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC'"),
          name + ' must derive the accounting month from the reservation creation timestamp in UTC'
        );
        assert.ok(
          body.includes("to_char(v_month_start AT TIME ZONE 'UTC', 'YYYY-MM')"),
          name + ' must use the canonical UTC accounting-month lock key'
        );
      }

      assert.ok(
        increase.includes("created_at < v_month_end") && increase.includes("AT TIME ZONE 'UTC') + INTERVAL '1 month'"),
        'Fallback spend aggregation must exclude rows from later months'
      );
      assert.ok(
        !increase.includes("date_trunc('month', now() AT TIME ZONE 'UTC')"),
        'Fallback adjustment must not use the execution month'
      );
    });



    await test('Preview deployment selects persistent PostgreSQL ledger and fails closed when its RPC is unavailable', async () => {
      const saved = {
        testEnv: process.env.DOCUNEXA_TEST_ENV,
        dbEnabled: process.env.DOCUNEXA_AI_USAGE_LEDGER_DB_ENABLED,
        vercelEnv: process.env.VERCEL_ENV,
      };
      try {
        delete process.env.DOCUNEXA_TEST_ENV;
        delete process.env.DOCUNEXA_AI_USAGE_LEDGER_DB_ENABLED;
        process.env.VERCEL_ENV = 'preview';

        const before = calls.length;
        await ledger.reserve({
          requestId: 'ai-request-preview-persistent',
          tier: 'free',
          estimatedTokens: 25,
          estimatedCostUsd: 0.0001,
        });
        assert.equal(calls.length, before + 1);
        assert.equal(calls.at(-1)?.name, 'reserve_ai_tokens');

        rpcError = { code: 'PGRST202', message: 'function not found' };
        const failureStart = calls.length;
        await assert.rejects(
          () => ledger.reserve({
            requestId: 'ai-request-preview-no-rpc',
            tier: 'free',
            estimatedTokens: 25,
            estimatedCostUsd: 0.0001,
          }),
          (error: any) => error instanceof AiBudgetExceededError
        );
        assert.equal(calls.length, failureStart + 1);
        assert.equal(calls.at(-1)?.name, 'reserve_ai_tokens');
      } finally {
        rpcError = null;
        if (saved.testEnv === undefined) delete process.env.DOCUNEXA_TEST_ENV;
        else process.env.DOCUNEXA_TEST_ENV = saved.testEnv;
        if (saved.dbEnabled === undefined) delete process.env.DOCUNEXA_AI_USAGE_LEDGER_DB_ENABLED;
        else process.env.DOCUNEXA_AI_USAGE_LEDGER_DB_ENABLED = saved.dbEnabled;
        if (saved.vercelEnv === undefined) delete process.env.VERCEL_ENV;
        else process.env.VERCEL_ENV = saved.vercelEnv;
      }
    });

    await test('Primary provider usage settlement failure retains reservation and never calls fallback', async () => {
      const primary = new MockProviderAdapter('Synthetic primary', { mode: 'success' });
      const secondary = new MockProviderAdapter('Synthetic secondary', { mode: 'success' });
      const gateway = new AiGateway({ primaryProvider: primary, secondaryProvider: secondary, usageLedger: ledger });
      const previousAiEnabled = process.env.DOCUNEXA_AI_ENABLED;
      const previousKillSwitch = process.env.DOCUNEXA_KILL_SWITCH_AI;
      const before = calls.length;

      try {
        process.env.DOCUNEXA_AI_ENABLED = 'true';
        delete process.env.DOCUNEXA_KILL_SWITCH_AI;
        failingRpcName = 'settle_ai_tokens';
        rpcError = null;
        rpcData = { success: true };

        await assert.rejects(
          () => gateway.executeChat({
            requestId: 'ai-request-primary-settlement-failure',
            planId: 'free',
            messages: [{ role: 'user', content: 'Synthetic test request' }],
          }),
          (error: any) => error instanceof AiUsageSettlementError && error.isFailoverEligible === false
        );

        assert.deepEqual(calls.slice(before).map((call) => call.name), ['reserve_ai_tokens', 'settle_ai_tokens']);
        assert.equal(primary.callCount, 1);
        assert.equal(secondary.callCount, 0);
      } finally {
        failingRpcName = null;
        if (previousAiEnabled === undefined) delete process.env.DOCUNEXA_AI_ENABLED;
        else process.env.DOCUNEXA_AI_ENABLED = previousAiEnabled;
        if (previousKillSwitch === undefined) delete process.env.DOCUNEXA_KILL_SWITCH_AI;
        else process.env.DOCUNEXA_KILL_SWITCH_AI = previousKillSwitch;
      }
    });

    await test('Secondary provider usage settlement failure retains reservation without cancellation', async () => {
      const primary = new MockProviderAdapter('Synthetic primary', { mode: 'server_error' });
      const secondary = new MockProviderAdapter('Synthetic secondary', { mode: 'success' });
      const gateway = new AiGateway({ primaryProvider: primary, secondaryProvider: secondary, usageLedger: ledger });
      const previousAiEnabled = process.env.DOCUNEXA_AI_ENABLED;
      const previousKillSwitch = process.env.DOCUNEXA_KILL_SWITCH_AI;
      const before = calls.length;

      try {
        process.env.DOCUNEXA_AI_ENABLED = 'true';
        delete process.env.DOCUNEXA_KILL_SWITCH_AI;
        failingRpcName = 'settle_ai_tokens';
        rpcError = null;
        rpcData = { success: true };

        await assert.rejects(
          () => gateway.executeChat({
            requestId: 'ai-request-secondary-settlement-failure',
            planId: 'free',
            messages: [{ role: 'user', content: 'Synthetic fallback test request' }],
          }),
          (error: any) => error instanceof AiUsageSettlementError && error.isFailoverEligible === false
        );

        assert.deepEqual(calls.slice(before).map((call) => call.name), ['reserve_ai_tokens', 'settle_ai_tokens']);
        assert.equal(primary.callCount, 1);
        assert.equal(secondary.callCount, 1);
      } finally {
        failingRpcName = null;
        if (previousAiEnabled === undefined) delete process.env.DOCUNEXA_AI_ENABLED;
        else process.env.DOCUNEXA_AI_ENABLED = previousAiEnabled;
        if (previousKillSwitch === undefined) delete process.env.DOCUNEXA_KILL_SWITCH_AI;
        else process.env.DOCUNEXA_KILL_SWITCH_AI = previousKillSwitch;
      }
    });

    await test('Final reservation RPC rejects active request IDs without resetting the reservation', () => {
      const sql = readFileSync(
        join(process.cwd(), 'supabase/migrations/20261130140934_reject_duplicate_active_ai_usage_requests.sql'),
        'utf8'
      );
      assert.ok(sql.includes('REQUEST_ALREADY_IN_PROGRESS'));
      assert.ok(sql.includes('status = \'reserved\''));
      assert.ok(!sql.includes('Existing reservation active'));
      assert.ok(sql.includes('TO service_role'));
    });

    console.log(`\nAI persistent ledger: ${passed}/${total} passed.`);
  } finally {
    setMockAdminSupabaseClient(null);
    delete process.env.DOCUNEXA_TEST_ENV;
    delete process.env.DOCUNEXA_AI_USAGE_LEDGER_DB_ENABLED;
    delete process.env.VERCEL_ENV;
    delete process.env.AI_DAILY_TOKEN_LIMIT_FREE;
    delete process.env.AI_MONTHLY_SPEND_LIMIT_USD;
  }
}

runTests().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
