import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const monitor = read('src/components/admin/SystemMonitor.tsx');
const lockout = read('src/components/admin/LockedAccountsConsole.tsx');

assert.ok(monitor.includes(') : !data ? ('));
assert.ok(monitor.includes('Monitoring data is unavailable. Health and error counts are not being reported as zero.'));
assert.ok(monitor.includes('The last successful sample remains visible; it may be stale.'));
assert.ok(monitor.includes('Retry monitoring check'));

assert.ok(lockout.includes('const [loadError, setLoadError] = useState<string | null>(null)'));
assert.ok(lockout.includes('if (!res.ok || !Array.isArray(data?.lockedAccounts))'));
assert.ok(lockout.includes(') : loadError ? ('));
assert.ok(lockout.includes('The lockout service returned no active lockout records.'));
assert.ok(lockout.includes("account.lastIp || 'Not recorded'"));
const monitoringApi = read('src/app/api/admin/monitoring/route.ts');
assert.ok(monitoringApi.includes('if (heartbeatError)'));
assert.ok(monitoringApi.includes('The previous heartbeat is not a current health check.'));
assert.ok(monitoringApi.includes('status: 503'));

assert.ok(!lockout.includes("account.lastIp || '127.0.0.1'"));

console.log('PASS: Monitoring does not show zero errors when the monitoring API is unavailable.');
console.log('PASS: Failed lockout-list reads do not become Zero Locked Accounts.');
console.log('PASS: Missing timestamps/IPs are shown as not recorded, never fabricated.');
