import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { getAnalyticsSummary } from '../src/lib/analytics/tracker';
import { logAdminAction } from '../src/lib/admin/audit';
import { recordSystemError } from '../src/lib/monitoring/errorTracker';
import { setMockAdminSupabaseClient } from '../src/lib/supabase/server';

async function run() {
  const rpcCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  const failingAnalyticsQuery: any = {
    select() { return this; },
    gte() { return this; },
    order() { return this; },
    limit: async () => ({
      data: null,
      error: { code: 'DB_OFFLINE', message: 'private database error detail' },
    }),
  };
  setMockAdminSupabaseClient({
    from: (table: string) => {
      assert.equal(table, 'analytics_events');
      return failingAnalyticsQuery;
    },
    rpc: async (name: string, args: Record<string, unknown>) => {
      rpcCalls.push({ name, args });
      return { data: null, error: null };
    },
  } as any);

  try {
    await assert.rejects(
      () => getAnalyticsSummary(7),
      /Persistent analytics data is temporarily unavailable/,
      'A failed persistent analytics read must not be presented as a successful memory summary',
    );
    assert.equal(rpcCalls.length, 1,
      'A returned Supabase query error must create an Admin monitoring event');
    assert.equal(rpcCalls[0].name, 'record_system_error_event');
    assert.equal(rpcCalls[0].args.p_error_code, 'ANALYTICS_SUMMARY_QUERY_FAILED');
    assert.equal(rpcCalls[0].args.p_route, '/api/admin/analytics');
    assert.equal(rpcCalls[0].args.p_message,
      'The persistent analytics summary query failed; analytics were not reported as a valid empty result.');
    assert.equal(JSON.stringify(rpcCalls[0].args).includes('private database error detail'), false,
      'Raw database error text must not be stored in the analytics failure event');
  } finally {
    setMockAdminSupabaseClient(null);
  }

  const routeCalls: Array<{ name: string; args: Record<string, unknown> }> = [];
  setMockAdminSupabaseClient({
    rpc: async (name: string, args: Record<string, unknown>) => {
      routeCalls.push({ name, args });
      return { data: null, error: null };
    },
  } as any);

  try {
    await recordSystemError({
      source: 'client',
      code: 'UNHANDLED_WINDOW_ERROR',
      message: 'Client runtime error.',
      route: '/tools/search/alice%40example.com/550e8400-e29b-41d4-a716-446655440000/123456789/eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.signaturetoken?query=PRIVATE_QUERY_SENTINEL',
    });

    assert.equal(routeCalls.length, 1);
    assert.equal(routeCalls[0].name, 'record_system_error_event');
    assert.equal(
      routeCalls[0].args.p_route,
      '/tools/search/[redacted]/[redacted]/[redacted]/[redacted]',
      'Client-reported routes must not persist emails, UUIDs, long numeric IDs, or token-like path segments',
    );
    assert.equal(
      JSON.stringify(routeCalls[0].args).includes('PRIVATE_QUERY_SENTINEL'),
      false,
      'Query-string values must never be copied into monitoring events',
    );
  } finally {
    setMockAdminSupabaseClient(null);
  }

  const auditRows: Array<Record<string, any>> = [];
  setMockAdminSupabaseClient({
    from: (table: string) => {
      assert.equal(table, 'admin_audit_logs');
      return {
        insert: async (row: Record<string, any>) => {
          auditRows.push(row);
          return { error: null };
        },
      };
    },
  } as any);

  try {
    const auditResult = await logAdminAction({
      adminUserId: '00000000-0000-4000-8000-000000000001',
      action: 'user_password_recovery_initiated',
      reason: 'Verified request for customer@example.com; Bearer PRIVATE_AUDIT_TOKEN',
      metadata: {
        adminEmail: 'admin@example.com',
        nested: { targetEmail: 'customer@example.com', note: 'Keep this audit context.' },
        values: ['array@example.com', 'ordinary value'],
        apiKey: 'sb_secret_abcdefghijklmnop',
        'customer@example.com': 'Key names are redacted too.',
        circular: (() => { const item: Record<string, unknown> = {}; item.self = item; return item; })(),
        deep: { child: { child: { child: { child: { child: { child: { child: { child: 'too deep' } } } } } } } },
      },
    });

    assert.equal(auditResult.success, true);
    assert.equal(auditRows.length, 1);
    const storedAudit = auditRows[0];
    const serializedAudit = JSON.stringify(storedAudit);
    for (const privateValue of [
      'admin@example.com',
      'customer@example.com',
      'array@example.com',
      'PRIVATE_AUDIT_TOKEN',
      'sb_secret_abcdefghijklmnop',
    ]) {
      assert.equal(serializedAudit.includes(privateValue), false,
        'Audit metadata and reasons must not retain direct emails or credential values');
    }
    assert.equal(storedAudit.metadata.nested.note, 'Keep this audit context.');
    assert.equal(storedAudit.metadata.apiKey, '[REDACTED]');
    assert.equal(storedAudit.reason.includes('[REDACTED_EMAIL]'), true);
    assert.equal(storedAudit.reason.includes('Bearer [REDACTED]'), true);

    assert.equal(storedAudit.metadata['[REDACTED_EMAIL]'], 'Key names are redacted too.');
    assert.equal(storedAudit.metadata.circular.self, '[CIRCULAR]');
    assert.equal(storedAudit.metadata.deep.child.child.child.child.child.child.child, '[MAX_DEPTH]');
  } finally {
    setMockAdminSupabaseClient(null);
  }

  const previousConsoleError = console.error;
  const auditFailureLogs: string[] = [];
  console.error = (...args: unknown[]) => {
    auditFailureLogs.push(args.map((value) => String(value)).join(' '));
  };
  setMockAdminSupabaseClient({
    from: (table: string) => {
      assert.equal(table, 'admin_audit_logs');
      return {
        insert: async () => ({
          error: {
            code: 'DB_DENIED',
            message: 'private@example.com secret=PRIVATE_DB_ERROR_SENTINEL',
          },
        }),
      };
    },
  } as any);

  try {
    const failedAudit = await logAdminAction({
      adminUserId: '00000000-0000-4000-8000-000000000001',
      action: 'user_password_recovery_initiated',
      reason: 'Safe action reason',
    });
    assert.equal(failedAudit.success, false);
    assert.equal(failedAudit.error, 'Administrative audit persistence is unavailable.');
    assert.equal(auditFailureLogs.some((line) => line.includes('DB_DENIED')), true,
      'A safe database error code should remain available for operations.');
    assert.equal(auditFailureLogs.join('\n').includes('private@example.com'), false);
    assert.equal(auditFailureLogs.join('\n').includes('PRIVATE_DB_ERROR_SENTINEL'), false);
    assert.equal(failedAudit.error?.includes('PRIVATE_DB_ERROR_SENTINEL'), false);
  } finally {
    setMockAdminSupabaseClient(null);
    console.error = previousConsoleError;
  }

  const root = process.cwd();
  const read = (path: string) => readFileSync(resolve(root, path), 'utf8');
  const adminAnalytics = read('src/app/api/admin/analytics/route.ts');
  const adminAudit = read('src/app/api/admin/audit/route.ts');
  const adminMonitoring = read('src/app/api/admin/monitoring/route.ts');
  const receiptDownload = read('src/app/api/account/receipts/[receiptId]/download/route.ts');
  const accountDelete = read('src/app/api/account/delete/route.ts');

  assert.match(adminAnalytics, /code: 'ADMIN_ANALYTICS_REQUEST_FAILED'/);
  assert.match(adminAudit, /code: 'ADMIN_AUDIT_QUERY_FAILED'/);
  assert.match(adminAudit, /Unable to load audit logs/);
  assert.match(adminMonitoring, /code: 'ADMIN_MONITORING_READ_FAILED'/);
  assert.match(adminMonitoring, /code: 'ADMIN_MONITORING_EVENT_UPDATE_FAILED'/);
  assert.match(receiptDownload, /code: 'ACCOUNT_RECEIPT_LOOKUP_FAILED'/);
  assert.match(receiptDownload, /code: 'ACCOUNT_RECEIPT_STORAGE_READ_FAILED'/);
  assert.match(receiptDownload, /\.eq\('user_id', user\.id\)/);
  assert.match(accountDelete, /code: 'ACCOUNT_DELETION_STAGE_FAILED'/);
  assert.match(accountDelete, /code: 'ACCOUNT_DELETION_UNEXPECTED_FAILURE'/);

  const couponUpdate = read('src/app/api/admin/coupons/[id]/route.ts');
  const couponCreate = read('src/app/api/admin/coupons/route.ts');
  const paymentReview = read('src/app/api/admin/payments/[id]/review/route.ts');
  const lockoutActions = read('src/app/api/admin/security/locked-accounts/route.ts');
  const toolAccess = read('src/app/api/admin/tools/access/route.ts');
  for (const [label, source] of [
    ['coupon update audit', couponUpdate],
    ['coupon create audit', couponCreate],
    ['payment review audit', paymentReview],
    ['locked-account audit', lockoutActions],
    ['tool access audit', toolAccess],
  ] as const) {
    assert.doesNotMatch(source, /adminEmail:\\s*adminProfile\\.email/, label + ' must not duplicate administrator email');
    assert.doesNotMatch(source, /targetEmail:\\s*cleanEmail/, label + ' must not duplicate customer email');
    assert.doesNotMatch(source, /updatedBy:\\s*adminProfile\\.email/, label + ' must not duplicate administrator email');
  }

  console.log('PASS: Supabase analytics query errors are recorded and fail closed instead of returning fabricated zeroed analytics.');
  console.log('PASS: Admin analytics, audit, monitoring, receipt and account-deletion failures are observable.');
  console.log('PASS: Receipt lookup remains constrained by the authenticated owner ID.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
