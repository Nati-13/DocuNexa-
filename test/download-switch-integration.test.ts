import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const component = read('../src/components/ui/AnimatedDownloadButton.tsx');
const css = read('../src/app/globals.css');
const resultPanel = read('../src/components/common/ResultPanel.tsx');
const completion = read('../src/components/CompletionModal.tsx');
const account = read('../src/app/account/AccountView.tsx');
const compare = read('../src/components/tools/ComparePdfTool.tsx');
const pdfa = read('../src/components/tools/PdfToPdfaTool.tsx');
const adminPayments = read('../src/app/admin/payments/page.tsx');

assert.match(component, /From Uiverse\.io by nazar-gavrylyk/);
assert.match(component, /role="switch"/);
assert.match(component, /successLabel = 'Open'/);
assert.match(css, /\.dnx-download-switch/);
assert.match(css, /@keyframes dnx-switch-pulse/);
assert.match(css, /@keyframes dnx-switch-installing/);
assert.match(css, /prefers-reduced-motion:\s*reduce/);
assert.ok(resultPanel.includes('<AnimatedDownloadButton'), 'Result download actions use the reusable switch');
assert.ok(completion.includes('<AnimatedDownloadButton'), 'PDF Unit Cutter download actions use the switch');
assert.ok(account.includes('<AnimatedDownloadButton'), 'Account receipt download uses the switch');
assert.ok(compare.includes('<AnimatedDownloadButton'), 'Comparison report download uses the switch');
assert.ok(pdfa.includes('<AnimatedDownloadButton'), 'PDF/A audit report download uses the switch');
assert.ok(adminPayments.includes('<AnimatedDownloadButton'), 'Admin payments CSV export uses the switch');

console.log('PASS: Uiverse download switch is accessible, scoped, animated, reduced-motion safe, and integrated into shared download surfaces.');
