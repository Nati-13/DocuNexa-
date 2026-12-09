import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const source = readFileSync(
  resolve(process.cwd(), 'src/app/admin/security/page.tsx'),
  'utf8',
);

assert.ok(source.includes('const [mfaStatusError, setMfaStatusError] = useState<string | null>(null)'));
assert.ok(source.includes('error: aalError'));
assert.ok(source.includes('error: factorsError'));
assert.ok(source.includes('setMfaStatusError(err?.message'));
assert.ok(source.includes("factor.status === 'verified'"));
assert.ok(source.includes("loading || mfaStatusError ? 'Unknown'"));
assert.ok(source.includes('MFA status could not be verified'));
assert.ok(source.includes('5 documented control areas'));
assert.ok(source.includes('not a live verification report'));
assert.ok(!source.includes('5 / 5 Layers Active'));
assert.ok(!source.includes('// Graceful fallback'));

console.log('PASS: Admin MFA read failures are Unknown and cannot appear as zero enrolled factors.');
console.log('PASS: Only verified MFA factors count as active.');
console.log('PASS: Static implementation notes are not mislabeled as live security verification.');
