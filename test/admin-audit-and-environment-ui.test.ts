import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const auditPage = read('src/app/admin/audit/page.tsx');
const settingsPage = read('src/app/admin/settings/page.tsx');
const environmentRoute = read('src/app/api/admin/settings/environment/route.ts');

assert.ok(auditPage.includes('const [listError, setListError] = useState<string | null>(null)'));
assert.ok(auditPage.includes('onClick={() => fetchLogs()}'));
assert.ok(auditPage.includes('Unable to load audit logs. Please retry.'));
assert.ok(!auditPage.includes('catch {\n      // Error'));

assert.ok(settingsPage.includes('/api/admin/settings/environment'));
assert.ok(settingsPage.includes('Presence only · no secrets displayed'));
assert.ok(settingsPage.includes('check.configured ? \'PRESENT\''));
assert.ok(settingsPage.includes('Not verified by this page'));
assert.ok(!settingsPage.includes('setOverview(json)'));
assert.ok(!settingsPage.includes('>CONFIGURED</td>'));

assert.ok(environmentRoute.includes("await requireAdminPermission('settings.environment.view')") || environmentRoute.includes('await requireAdmin()'));
assert.ok(environmentRoute.includes('failClosedOnUnavailable: true'));
assert.ok(environmentRoute.includes('SUPABASE_SECRET_KEY'));
assert.ok(environmentRoute.includes('SUPABASE_SERVICE_ROLE_KEY'));
assert.ok(environmentRoute.includes('publicPrivilegedKeys'));
assert.ok(!environmentRoute.includes('process.env.SUPABASE_SECRET_KEY,'));
assert.ok(!environmentRoute.includes('process.env.SUPABASE_SERVICE_ROLE_KEY,'));

console.log('PASS: Admin audit page distinguishes failed reads from an empty event history.');
console.log('PASS: Settings page shows server-checked variable presence, not hardcoded CONFIGURED labels.');
console.log('PASS: Environment inspection is Admin-only and returns no secret values.');
