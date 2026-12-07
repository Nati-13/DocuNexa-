import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { classifySupabaseKey } from '../src/lib/supabase/envGuard';
import { buildLiteralSearchPattern } from '../src/lib/security/search';

const read = (relativePath: string) =>
  fs.readFileSync(path.join(process.cwd(), relativePath), 'utf8');

function legacyJwt(role: 'anon' | 'service_role') {
  const payload = Buffer.from(JSON.stringify({ role })).toString('base64url');
  return 'header.' + payload + '.signature';
}

async function run() {
  console.log('--- DocuNexa input isolation, ownership and Supabase key boundary ---');

  assert.equal(classifySupabaseKey('sb_publishable_test_key'), 'public');
  assert.equal(classifySupabaseKey('sb_secret_test_key'), 'secret');
  assert.equal(classifySupabaseKey(legacyJwt('anon')), 'public');
  assert.equal(classifySupabaseKey(legacyJwt('service_role')), 'secret');
  assert.equal(classifySupabaseKey('unknown-key-format'), 'unknown');
  assert.equal(buildLiteralSearchPattern('100%_safe'), '%100\\%\\_safe%');
  assert.equal(buildLiteralSearchPattern('  ＡBC  '), '%ABC%');
  assert.equal(buildLiteralSearchPattern('   '), null);

  const browserClient = read('src/lib/supabase/client.ts');
  const serverClient = read('src/lib/supabase/server.ts');
  assert.match(browserClient, /classifySupabaseKey\(key\) !== 'public'/);
  assert.match(browserClient, /NEXT_PUBLIC_SUPABASE_ANON_KEY|NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY/);
  assert.doesNotMatch(browserClient, /SUPABASE_SERVICE_ROLE_KEY|SUPABASE_SECRET_KEY/);
  assert.match(serverClient, /typeof window !== 'undefined'/);
  assert.match(serverClient, /classifySupabaseKey\(serviceKey\) !== 'secret'/);
  assert.match(serverClient, /NEXT_PUBLIC_SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(serverClient, /SUPABASE_SECRET_KEY/);
  assert.match(serverClient, /SUPABASE_SERVICE_ROLE_KEY/);

  const paymentSearch = read('src/app/api/admin/payments/route.ts');
  const paymentExport = read('src/app/api/admin/payments/export/route.ts');
  const supportSearch = read('src/app/api/admin/support/route.ts');
  const userSearch = read('src/app/api/admin/users/route.ts');
  const couponSearch = read('src/app/api/admin/coupons/route.ts');

  for (const [name, source] of [
    ['payment search', paymentSearch],
    ['payment export search', paymentExport],
    ['support search', supportSearch],
  ] as const) {
    assert.doesNotMatch(source, /\.or\(\s*`[^\n]*\$\{search\}/, name + ' must not interpolate form input into PostgREST filter grammar');
    assert.match(source, /\.ilike\(/, name + ' must use bound ilike query values');
  }
  assert.match(userSearch, /buildLiteralSearchPattern/);
  assert.match(couponSearch, /buildLiteralSearchPattern/);

  const supportLibrary = read('src/lib/support/index.ts');
  assert.match(supportLibrary, /ticketQuery\.eq\('user_id', params\.customerUserId!\)/);
  assert.match(supportLibrary, /ticketQuery\.eq\('user_id', params\.customerUserId!?\)/);
  assert.match(supportLibrary, /if \(params\.senderRole === 'customer' && !params\.customerUserId\)/);

  const supportRoute = read('src/app/api/support/route.ts');
  const ownershipBinding = 'body.userId = profile?.id ?? null';
  assert.ok(
    supportRoute.indexOf(ownershipBinding) >= 0 &&
      supportRoute.indexOf(ownershipBinding) < supportRoute.indexOf('validateSupportTicketInput(body)'),
    'support submissions must bind account ownership from the server session before validation'
  );
  assert.match(supportRoute, /payload && typeof payload === 'object' && !Array\.isArray\(payload\)/);
  assert.match(supportRoute, /body\.email = profile\.email/);

  const paymentStatus = read('src/app/api/payments/status/[orderId]/route.ts');
  const bybitCheck = read('src/app/api/payments/bybit/check/route.ts');
  const receiptDownload = read('src/app/api/account/receipts/[receiptId]/download/route.ts');
  assert.match(paymentStatus, /\.eq\('user_id', profile\.id\)/);
  assert.match(bybitCheck, /\.eq\('user_id', profile\.id\)/);
  assert.match(receiptDownload, /\.eq\('user_id', user\.id\)/);

  assert.doesNotMatch(supportLibrary, /admin\.from\('admin_audit_logs'\)/);
  assert.match(supportLibrary, /Compatibility path for older Production schemas/);
  assert.match(supportLibrary, /SUPPORT_LEGACY_TICKET_INSERT_FAILED/);
  assert.match(supportLibrary, /\.select\('\*'\)[\s\S]*\.eq\('id', params\.ticketId\)/);
  assert.match(supportLibrary, /Support conversation replies are unavailable[\s\S]*statusCode: 503/);
  const adminSupportListRoute = read('src/app/api/admin/support/route.ts');
  assert.doesNotMatch(adminSupportListRoute, /query\.eq\('priority'/);
  assert.doesNotMatch(adminSupportListRoute, /query\.eq\('channel'/);
  assert.match(adminSupportListRoute, /ticket_ref: ticket\.ticket_ref \|\|/);
  assert.match(adminSupportListRoute, /rawTickets = rawTickets\.filter\(\(ticket\) => ticket\.priority === priority\)/);
  assert.match(adminSupportListRoute, /rawTickets = rawTickets\.filter\(\(ticket\) => ticket\.channel === channel\)/);
  assert.match(adminSupportListRoute, /from\\('admin_audit_logs'\\)[\\s\\S]*historicalTickets/);
  const adminSupportRoute = read('src/app/api/admin/support/[id]/route.ts');
  assert.match(adminSupportRoute, /pre-canonical audit-log fallback/);
  assert.match(adminSupportRoute, /metadata->>id/);
  assert.match(adminSupportRoute, /if \(!payload \|\| typeof payload !== 'object' \|\| Array\.isArray\(payload\)\)/);
  assert.match(adminSupportRoute, /!\('priority' in existingTicket\)[\s\S]*newPriority !== 'normal'/);
  assert.match(adminSupportRoute, /!\('assigned_to' in existingTicket\)[\s\S]*assignedTo !== null/);
  assert.match(adminSupportRoute, /existingTicket && 'priority' in existingTicket/);
  assert.match(adminSupportRoute, /existingTicket && 'assigned_to' in existingTicket/);
  assert.match(adminSupportRoute, /newPriority && existingTicket && 'priority' in existingTicket/);
  assert.match(adminSupportRoute, /assignedTo !== undefined && existingTicket && 'assigned_to' in existingTicket/);
  assert.match(adminSupportRoute, /newStatus === 'waiting_customer' && !\('first_human_response_at' in existingTicket\)/);
  assert.match(adminSupportRoute, /status: 409/);
  assert.match(adminSupportRoute, /\.select\('id, metadata'\)/);
  assert.match(adminSupportRoute, /Unable to persist the support ticket update/);
  assert.match(adminSupportRoute, /status: persistenceFailed \? 500 : 404/);
  assert.match(adminSupportRoute, /adminNotesChanged: adminNotes !== undefined/);
  assert.doesNotMatch(adminSupportRoute, /adminEmail: adminProfile\.email/);
  assert.doesNotMatch(adminSupportRoute, /\n\s+adminNotes,\n/);

  const monitoringMigration = read('supabase/migrations/20261207200000_admin_error_monitoring_and_parameterized_search.sql');
  assert.match(monitoringMigration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(monitoringMigration, /TO service_role/);
  assert.match(monitoringMigration, /REVOKE ALL ON TABLE public\.system_error_events FROM PUBLIC, anon, authenticated/);
  assert.match(monitoringMigration, /record_system_error_event/);

  const monitoringRoute = read('src/app/api/admin/monitoring/route.ts');
  const monitoringUi = read('src/components/admin/SystemMonitor.tsx');
  assert.match(monitoringRoute, /requireAdmin\(\)/);
  assert.match(monitoringRoute, /system_heartbeats/);
  assert.match(monitoringRoute, /system_error_events/);
  assert.match(monitoringUi, /setInterval/);
  assert.match(monitoringUi, /Mark resolved/);

  const errorTracker = read('src/lib/monitoring/errorTracker.ts');
  assert.match(errorTracker, /redactDiagnosticText/);
  assert.match(errorTracker, /record_system_error_event/);
  assert.match(errorTracker, /createHash\('sha256'\)/);

  console.log('PASS: Supabase public/secret key separation, owner-scoped record reads, literal search binding, and Admin monitoring safeguards.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

  assert.match(adminSupportRoute, /if \(!payload \|\| typeof payload !== 'object' \|\| Array\.isArray\(payload\)\)/);
  assert.match(adminSupportRoute, /!\('priority' in existingTicket\)[\s\S]*newPriority !== 'normal'/);
  assert.match(adminSupportRoute, /!\('assigned_to' in existingTicket\)[\s\S]*assignedTo !== null/);
  assert.match(adminSupportRoute, /existingTicket && 'priority' in existingTicket/);
  assert.match(adminSupportRoute, /existingTicket && 'assigned_to' in existingTicket/);
  assert.match(adminSupportRoute, /newPriority && existingTicket && 'priority' in existingTicket/);
  assert.match(adminSupportRoute, /assignedTo !== undefined && existingTicket && 'assigned_to' in existingTicket/);
  assert.match(adminSupportRoute, /newStatus === 'waiting_customer' && !\('first_human_response_at' in existingTicket\)/);
  assert.match(adminSupportRoute, /status: 409/);
  assert.match(adminSupportRoute, /\.select\('id, metadata'\)/);
  assert.match(adminSupportRoute, /Unable to persist the support ticket update/);
  assert.match(adminSupportRoute, /status: persistenceFailed \? 500 : 404/);
  assert.match(adminSupportRoute, /adminNotesChanged: adminNotes !== undefined/);
  assert.doesNotMatch(adminSupportRoute, /adminEmail: adminProfile\.email/);
  assert.doesNotMatch(adminSupportRoute, /\n\s+adminNotes,\n/);

  const monitoringMigration = read('supabase/migrations/20261207200000_admin_error_monitoring_and_parameterized_search.sql');
  assert.match(monitoringMigration, /ENABLE ROW LEVEL SECURITY/);
  assert.match(monitoringMigration, /TO service_role/);
  assert.match(monitoringMigration, /REVOKE ALL ON TABLE public\.system_error_events FROM PUBLIC, anon, authenticated/);
  assert.match(monitoringMigration, /record_system_error_event/);

  const monitoringRoute = read('src/app/api/admin/monitoring/route.ts');
  const monitoringUi = read('src/components/admin/SystemMonitor.tsx');
  assert.match(monitoringRoute, /requireAdmin\(\)/);
  assert.match(monitoringRoute, /system_heartbeats/);
  assert.match(monitoringRoute, /system_error_events/);
  assert.match(monitoringUi, /setInterval/);
  assert.match(monitoringUi, /Mark resolved/);

  const errorTracker = read('src/lib/monitoring/errorTracker.ts');
  assert.match(errorTracker, /redactDiagnosticText/);
  assert.match(errorTracker, /record_system_error_event/);
  assert.match(errorTracker, /createHash\('sha256'\)/);

  console.log('PASS: Supabase public/secret key separation, owner-scoped record reads, literal search binding, and Admin monitoring safeguards.');
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
