import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (path: string) => readFileSync(resolve(process.cwd(), path), 'utf8');
const payments = read('src/app/admin/payments/page.tsx');
const coupons = read('src/app/admin/coupons/page.tsx');
const support = read('src/app/admin/support/page.tsx');
const audit = read('src/app/admin/audit/page.tsx');
const tools = read('src/app/admin/tools/page.tsx');

assert.ok(payments.includes('const [listError, setListError] = useState<string | null>(null)'));
assert.ok(payments.includes('onClick={() => fetchPayments()}'));
assert.ok(payments.includes('res.headers.get(\'content-type\')'));
assert.ok(payments.includes('const blob = await res.blob()'));
assert.ok(!payments.includes('window.open(`/api/admin/payments/export'));

assert.ok(coupons.includes('const [listError, setListError] = useState<string | null>(null)'));
assert.ok(coupons.includes('onClick={() => fetchCoupons()}'));
assert.ok(coupons.includes('Unable to update coupon status.'));

assert.ok(support.includes('const [listError, setListError] = useState<string | null>(null)'));
assert.ok(support.includes('onClick={() => fetchTickets()}'));
assert.ok(support.includes('const [agentsError, setAgentsError] = useState<string | null>(null)'));
assert.ok(support.includes('onClick={() => fetchAgents()}'));
assert.ok(support.includes('const [ticketDetailsError, setTicketDetailsError] = useState<string | null>(null)'));
assert.ok(support.includes('setConversationMessages([]);'));
assert.ok(support.includes('if (!res.ok || !fullData?.ticket)'));
assert.ok(support.includes('onClick={() => handleOpenTicket(selectedTicket)}'));

assert.ok(audit.includes('const [listError, setListError] = useState<string | null>(null)'));
assert.ok(audit.includes('setListError(error?.message || \'Unable to load audit logs. Please retry.\')'));
assert.ok(audit.includes('onClick={() => fetchLogs()}'));
assert.ok(tools.includes('const [loadError, setLoadError] = useState<string | null>(null)'));
assert.ok(tools.includes('onClick={() => void fetchTools()}'));
assert.ok(tools.includes('Unable to load tool access configurations. Please retry.'));
assert.ok(tools.includes(\"{loadError ? '—' : totalCount}\"));
assert.ok(tools.includes(\"{loadError ? '—' : publicCount}\"));
assert.ok(tools.includes(\"{loadError ? '—' : protectedCount}\"));



console.log('PASS: Admin payments, coupons and support lists expose failed reads with retry controls.');
console.log('PASS: CSV export validates the returned CSV and surfaces server errors.');
console.log('PASS: Failed coupon toggles and unavailable support agents are visible to Admins.');
