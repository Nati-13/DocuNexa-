import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const component = read('../src/components/ui/AnimatedDownloadButton.tsx');
const css = read('../src/app/globals.css');
const resultPanel = read('../src/components/common/ResultPanel.tsx');\nconst cutter = read('../src/lib/cutter.ts');
const completion = read('../src/components/CompletionModal.tsx');
const account = read('../src/app/account/AccountView.tsx');
const compare = read('../src/components/tools/ComparePdfTool.tsx');
const pdfa = read('../src/components/tools/PdfToPdfaTool.tsx');
const adminPayments = read('../src/app/admin/payments/page.tsx');
const toolsWorkspace = read('../src/app/tools/[slug]/page.tsx');
const dedicatedToolOutputs = [
  ['Compare PDF', read('../src/components/tools/ComparePdfTool.tsx')],
  ['Crop PDF', read('../src/components/tools/CropPdfTool.tsx')],
  ['Edit PDF', read('../src/components/tools/EditPdfTool.tsx')],
  ['Page Numbers', read('../src/components/tools/PageNumbersTool.tsx')],
  ['PDF Forms', read('../src/components/tools/PdfFormsTool.tsx')],
  ['PDF/A', read('../src/components/tools/PdfToPdfaTool.tsx')],
  ['Protect PDF', read('../src/components/tools/ProtectPdfTool.tsx')],
  ['Redact PDF', read('../src/components/tools/RedactPdfTool.tsx')],
  ['Rotate PDF', read('../src/components/tools/RotatePdfTool.tsx')],
  ['Sign PDF', read('../src/components/tools/SignPdfTool.tsx')],
  ['Unlock PDF', read('../src/components/tools/UnlockPdfTool.tsx')],
  ['Watermark PDF', read('../src/components/tools/WatermarkPdfTool.tsx')],
];

// The visual control is a real button, not a checkbox/switch.
assert.ok(component.includes('<button'), 'Download control must render a native button');
assert.ok(component.includes('type="button"'), 'Download control must not submit a surrounding form');
assert.ok(!component.includes('role="switch"'), 'Download control must not expose switch semantics');
assert.ok(component.includes('onClick={() => void handleClick()}'), 'Native button click must run the handler');
assert.ok(component.includes('await onDownload()'), 'Success state must wait for the download handler');
assert.ok(component.includes('setHasSucceeded(true)'), 'Successful handler must enter success state');
assert.ok(component.includes('setHasError(true)'), 'Rejected handler must expose an error state');
assert.ok(component.includes('aria-busy={isActive}'), 'Loading state must be announced accessibly');
assert.ok(component.includes('inFlightRef.current = true'), 'Duplicate activations must be locked');
assert.ok(component.includes('inFlightRef.current = false'), 'Activation lock must be released');
assert.ok(component.includes('Starting…'), 'Loading feedback must be explicit');
assert.ok(component.includes('Download started.'), 'Success feedback must not claim the file is already open or saved');
assert.ok(component.includes('MINIMUM_FEEDBACK_DURATION_MS'), 'Fast handlers must retain visible feedback');
assert.ok(component.includes('SUCCESS_DISPLAY_DURATION_MS'), 'Success feedback must reset for another download');

// Smooth transitions, spinner/check animation, visible keyboard focus, and reduced-motion support.
assert.ok(css.includes('.dnx-download-button'), 'Download button styles must exist');
assert.ok(css.includes('.dnx-download-button:focus-visible'), 'Keyboard focus must be visible without a persistent mouse focus ring');
assert.ok(css.includes('@keyframes dnx-download-spin'), 'Loading spinner animation must exist');
assert.ok(css.includes('@keyframes dnx-download-icon-pop'), 'Success/error icon transition must exist');
assert.ok(css.includes('@keyframes dnx-download-label-in'), 'Button label transition must exist');
assert.ok(css.includes('prefers-reduced-motion: reduce'), 'Reduced-motion preference must be honored');
assert.ok(!css.includes('.dnx-download-switch'), 'Legacy expanding switch styles must be removed');

assert.ok(resultPanel.includes('<AnimatedDownloadButton'), 'Processed-file downloads use the reusable button');
assert.ok(completion.includes('<AnimatedDownloadButton'), 'PDF Unit Cutter result downloads use the reusable button');
assert.ok(account.includes('<AnimatedDownloadButton'), 'Account receipt download uses the reusable button');
assert.ok(compare.includes('<AnimatedDownloadButton'), 'Comparison report download uses the reusable button');
assert.ok(pdfa.includes('<AnimatedDownloadButton'), 'PDF/A audit download uses the reusable button');
assert.ok(pdfa.includes("downloadFile(new TextEncoder().encode(text), filename, 'txt')"), 'PDF/A audit uses the centralized TXT download pipeline');
assert.ok(!pdfa.includes('URL.createObjectURL'), 'PDF/A audit must not maintain a separate Blob URL lifecycle');
assert.ok(!pdfa.includes('URL.revokeObjectURL'), 'PDF/A audit must delegate Blob URL lifecycle to the shared downloader');
assert.match(cutter, /const baseName = sanitizeDownloadFilename\(item\.filename\);/,
  'ZIP bundles must infer the native extension for each file rather than forcing every entry to PDF.');
assert.match(cutter, /let targetName = sanitizeDownloadFilename\(item\.filename\);/,
  'Save-to-folder must preserve the generated file format rather than forcing every file to PDF.');
assert.doesNotMatch(cutter, /sanitizeDownloadFilename\(item\.filename,\s*'pdf'\)/,
  'Shared multi-format output helpers must not rewrite non-PDF extensions as PDF.');

assert.ok(adminPayments.includes('<AnimatedDownloadButton'), 'Admin CSV download uses the reusable button');

// Every standalone download in the multi-tool workspace uses the same animated control.
assert.equal(
  (toolsWorkspace.match(/<AnimatedDownloadButton\b/g) || []).length,
  7,
  'Excel, OCR, AI-summary and translation downloads must all use the shared animated control',
);
const rawDownloadButtons = [...toolsWorkspace.matchAll(/<button\b(?:(?!<\/button>)[\s\S])*?downloadFile\(/g)];
assert.equal(rawDownloadButtons.length, 0, 'The multi-tool workspace must not contain raw buttons that call downloadFile directly');

// Dedicated tool pages either expose the animated control directly or delegate their output to ResultPanel.
for (const [toolName, source] of dedicatedToolOutputs) {
  assert.ok(
    source.includes('<AnimatedDownloadButton') || source.includes('<ResultPanel'),
    `${toolName} must use the shared animated download path for generated files`,
  );
}

const consumers = [resultPanel, completion, account, compare, pdfa, adminPayments, toolsWorkspace];
for (const source of consumers) {
  assert.ok(!source.includes('successLabel="Open"'), 'Download feedback must not claim that the file is open');
  assert.ok(source.includes('successLabel="Started"'), 'Download success feedback must describe a started download');
}

assert.ok(account.includes('if (!openedWindow)'), 'Receipt download must detect blocked popups');
assert.ok(account.includes('openedWindow.opener = null'), 'Receipt download must sever the opener');
assert.ok(account.includes('openedWindow.location.href'), 'Receipt download must navigate to the existing receipt endpoint');

console.log('PASS: semantic download buttons, smooth state animation, reduced-motion support, truthful feedback and all registered download integrations.');
