import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { resolveToolAccessMode } from '../src/lib/tools/toolAccessPolicy';
import { ALL_TOOLS } from '../src/config/tools';
import {
  buildPlanSelectionReturnTarget,
  getPdfIntelligenceReturnPath,
  isPdfIntelligenceUpgradeContext,
  resolvePlanCompletionDestination,
} from '../src/lib/planRedirect';
import { parsePdfPageRanges } from '../src/lib/tools/pdfPageRanges';
import { hasProTestAccess, requiresProTestAccess } from '../src/lib/tools/featureEntitlements';

assert.equal(
  resolveToolAccessMode({ data: { access_mode: 'public' }, error: null }),
  'public',
  'A valid public policy remains public'
);

assert.equal(
  resolveToolAccessMode({ data: { access_mode: 'signup_required' }, error: null }),
  'signup_required',
  'A persisted signup-required policy stays protected'
);

assert.equal(
  resolveToolAccessMode({ data: null, error: null }),
  'public',
  'An absent row retains the documented public default'
);

assert.equal(
  resolveToolAccessMode({ data: null, error: new Error('database unavailable') }),
  'signup_required',
  'A database lookup failure must never fall back to public access'
);

assert.equal(
  resolveToolAccessMode({ data: { access_mode: 'unexpected-value' }, error: null }),
  'signup_required',
  'An invalid or unknown stored policy must fail closed'
);

const accessControlSource = readFileSync(
  resolve(process.cwd(), 'src/lib/tools/accessControl.ts'),
  'utf8'
);
assert.match(accessControlSource, /.maybeSingle()/, 'No-row and error cases must be distinguishable');
assert.match(accessControlSource, /resolveToolAccessMode\(\{\s*data,\s*error\s*\}\)/,
  'The execution lookup must use the tested policy resolver');
assert.match(accessControlSource, /catch\s*\{[\s\S]*?return 'signup_required';/,
  'Thrown lookup failures must also fail closed');

const toolSlugLayoutSource = readFileSync(
  resolve(process.cwd(), 'src/app/tools/[slug]/layout.tsx'),
  'utf8'
);
assert.match(
  accessControlSource,
  /requiresProTestAccess\(tool\.category\)/,
  'The server access verifier must apply the Pro test entitlement to the Intelligence category'
);
assert.match(
  accessControlSource,
  /hasProTestAccess\(profile,\s*isAdmin\)/,
  'The server access verifier must allow only active Pro subscribers or administrators'
);
assert.match(
  accessControlSource,
  /code:\s*'PRO_REQUIRED'/,
  'Signed-in users without an active Pro or admin entitlement must be denied'
);
assert.match(
  toolSlugLayoutSource,
  /requiresProTestAccess\(tool\.category\)/,
  'The server-rendered tool route must apply the Pro test gate before rendering'
);
assert.match(
  toolSlugLayoutSource,
  /const profile = await getCurrentProfile\(\)/,
  'The page gate must load the server-side profile'
);
assert.match(toolSlugLayoutSource, /createServerSupabaseClient\(\)/,
  'The page gate must verify the authenticated session separately from profile lookup.');
assert.match(
  toolSlugLayoutSource,
  /isAuthSessionMissingError\(error\)[\s\S]*return <IntelligenceToolPublicLanding tool=\{tool\} \/>/,
  'A verified signed-out visitor must receive the public explanation page, not an auth wall'
);
assert.match(
  toolSlugLayoutSource,
  /IntelligenceToolPublicLanding/,
  'Pro-only tools must expose an indexable public landing page'
);
assert.match(
  toolSlugLayoutSource,
  /notice="DocuNexa could not verify account access just now/,
  'Profile or Admin verification outages must display a fail-closed notice'
);
assert.match(
  toolSlugLayoutSource,
  /if \(!hasProTestAccess\(profile, isAdmin\)\)\s*\{\s*return <IntelligenceToolPublicLanding tool=\{tool\} \/>/,
  'Signed-in Free or expired users must see public documentation but must not reach the Pro workspace'
);
assert.match(
  toolSlugLayoutSource,
  /loginUrl = `\/login\?redirect=/,
  'The public landing page must provide a login path to the requested tool'
);
assert.match(
  toolSlugLayoutSource,
  /planUrl = `\/choose-plan\?required=pro&feature=pdf-intelligence/,
  'The public landing page must provide a Pro upgrade path'
);
assert.match(
  toolSlugLayoutSource,
  /hasProTestAccess\(profile,\s*isAdmin\)/,
  'The same Pro/Admin entitlement must remain authoritative before rendering the interactive workspace'
);
console.log('PASS: tool access policy defaults only on an absent row and fails closed on lookup errors or invalid values.');
console.log('PASS: PDF Intelligence page and execution API enforce the shared Pro/Admin entitlement on the server.');

const activeProProfile = {
  plan: 'monthly_pro',
  subscription_expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString(),
} as Parameters<typeof hasProTestAccess>[0];
const expiredProProfile = {
  plan: 'monthly_pro',
  subscription_expires_at: new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString(),
} as Parameters<typeof hasProTestAccess>[0];
const freeProfile = {
  plan: 'free',
  subscription_expires_at: null,
} as Parameters<typeof hasProTestAccess>[0];

const expectedIntelligenceToolIds = [
  'ai-summarizer',
  'translate-pdf',
  'pdf-to-markdown',
  'ai-pdf-translator',
  'ai-humanizer',
  'ai-writing-detector',
  'chat-with-pdf',
  'pdf-accessibility-checker',
];
const actualIntelligenceToolIds = ALL_TOOLS
  .filter((tool) => tool.category === 'intelligence')
  .map((tool) => tool.id)
  .sort();
assert.deepEqual(actualIntelligenceToolIds, [...expectedIntelligenceToolIds].sort(),
  'Every currently registered PDF Intelligence tool must remain in the shared Pro/Admin category.');

assert.equal(requiresProTestAccess('intelligence'), true);
assert.equal(requiresProTestAccess(' Intelligence '), true);
assert.equal(requiresProTestAccess('conversion'), false);
assert.equal(hasProTestAccess(activeProProfile, false), true, 'An active Pro subscriber may use PDF Intelligence');
assert.equal(hasProTestAccess(activeProProfile, true), true, 'An administrator with an active Pro plan remains eligible');
assert.equal(hasProTestAccess(expiredProProfile, false), false, 'An expired Pro subscription must not unlock PDF Intelligence');
assert.equal(hasProTestAccess(freeProfile, false), false, 'A Free account must not unlock PDF Intelligence');
assert.equal(hasProTestAccess(null, true), false, 'An admin result without a verified profile must fail closed');
assert.equal(hasProTestAccess(freeProfile, true), true, 'A verified administrator may use PDF Intelligence regardless of plan');

console.log('PASS: PDF Intelligence entitlement accepts active Pro and verified administrators, rejects Free/expired subscriptions, and fails closed without a profile.');


const intelligenceUpgradeContext = {
  required: 'pro',
  feature: 'pdf-intelligence',
  redirect: '/tools/ai-summarizer',
};
assert.equal(
  isPdfIntelligenceUpgradeContext(intelligenceUpgradeContext),
  true,
  'The explicit PDF Intelligence upgrade context should be recognized'
);
assert.equal(
  getPdfIntelligenceReturnPath(intelligenceUpgradeContext),
  '/tools/ai-summarizer',
  'A valid internal tool route should be retained for a Pro upgrade'
);
assert.equal(
  buildPlanSelectionReturnTarget('monthly_pro', 'SPRING2026', intelligenceUpgradeContext),
  '/choose-plan?checkout=monthly_pro&coupon=SPRING2026&required=pro&feature=pdf-intelligence&redirect=%2Ftools%2Fai-summarizer',
  'Sign-in and consent detours must preserve the requested tool and coupon'
);
assert.equal(
  resolvePlanCompletionDestination(intelligenceUpgradeContext, 'monthly_pro'),
  '/tools/ai-summarizer',
  'Successful Pro activation should return to the originally requested Intelligence tool'
);
assert.equal(
  resolvePlanCompletionDestination(intelligenceUpgradeContext, 'weekly'),
  '/account',
  'A Standard plan must not redirect into a Pro-only tool'
);
assert.equal(
  resolvePlanCompletionDestination(intelligenceUpgradeContext, 'free'),
  '/account',
  'Free selection must not redirect into a Pro-only tool'
);
assert.equal(
  resolvePlanCompletionDestination(intelligenceUpgradeContext, 'unknown'),
  '/account',
  'Unknown plan IDs must never unlock the Pro-only return path'
);
assert.equal(
  getPdfIntelligenceReturnPath({
    required: 'pro',
    feature: 'pdf-intelligence',
    redirect: 'https://attacker.example/steal',
  }),
  null,
  'External redirect targets must be rejected'
);
assert.equal(
  getPdfIntelligenceReturnPath({
    required: 'pro',
    feature: 'pdf-intelligence',
    redirect: '/tools/ai-summarizer?next=https://attacker.example',
  }),
  null,
  'Only a plain internal tool route may be used as the post-upgrade destination'
);

const planSelectionSource = readFileSync(
  resolve(process.cwd(), 'src/app/choose-plan/PlanSelection.tsx'),
  'utf8'
);
assert.match(
  planSelectionSource,
  /searchParams\.get\('redirect'\)/,
  'Plan selection must read the requested feature return path'
);
assert.match(
  planSelectionSource,
  /buildPlanSelectionReturnTarget\(planId,\s*couponCodeParam/,
  'Login and consent redirects must retain the original Pro upgrade context'
);
assert.match(
  planSelectionSource,
  /resolvePlanCompletionDestination\([\s\S]*?activeOrder\.plan\)/,
  'Confirmed checkout must return to the requested tool only for a Pro plan'
);
assert.match(
  planSelectionSource,
  /isPdfIntelligenceUpgrade && \([\s\S]*?Pro access required for PDF Intelligence/,
  'The plan page must explain why the Pro upgrade is being requested'
);

console.log('PASS: PDF Intelligence upgrade redirects are validated, preserved through login/consent, and restored only after Pro activation.');

const pdfUnitCutterSource = readFileSync(
  resolve(process.cwd(), 'src/app/tools/pdf-unit-cutter/page.tsx'),
  'utf8'
);
function assertQuotaGuardAfterValidation(
  handlerStart: string,
  prerequisites: string[],
  message: string,
  handlerEndMarker = '\n  };'
) {
  const start = pdfUnitCutterSource.indexOf(handlerStart);
  assert.ok(start >= 0, message + ': handler must exist');
  const end = pdfUnitCutterSource.indexOf(handlerEndMarker, start);
  assert.ok(end > start, message + ': handler boundary must exist');
  const handler = pdfUnitCutterSource.slice(start, end);
  const guard = handler.indexOf("assertToolExecutionAccess('pdf-unit-cutter')");
  assert.ok(guard >= 0, message + ': must still enforce the server quota');
  for (const prerequisite of prerequisites) {
    const prerequisiteIndex = handler.indexOf(prerequisite);
    assert.ok(
      prerequisiteIndex >= 0 && prerequisiteIndex < guard,
      message + ': quota must be consumed after ' + prerequisite
    );
  }
}

assertQuotaGuardAfterValidation(
  'const handleAnalyze = async () => {',
  ['if (!activeBuf)'],
  'PDF analysis'
);
assertQuotaGuardAfterValidation(
  'async function handleRunOcr(',
  ['if (!activeBuf)', 'if (!spec.ocrSupported || !spec.tesseractCode)'],
  'PDF Unit Cutter OCR',
  '\n  }\n\n  // Download Single Part'
);
assertQuotaGuardAfterValidation(
  'const handleDownloadSinglePart = async (part: DetectedPart) => {',
  ['part.startPage < 1', 'if (!activeBuf)'],
  'Single-part download'
);
assertQuotaGuardAfterValidation(
  'const handleCutPdf = async () => {',
  ['if (effectiveUncertain && !isBoundariesConfirmed)', 'if (!activeBuf)'],
  'PDF cutting'
);

console.log('PASS: PDF Unit Cutter consumes daily runs only after input, language, range, and boundary validation.');

const activatedToolsSource = readFileSync(
  resolve(process.cwd(), 'src/components/tools/ActivatedComingSoonTools.tsx'),
  'utf8'
);
const chatAskStart = activatedToolsSource.indexOf('const ask = async () => {');
const chatAskEnd = activatedToolsSource.indexOf('\n  };', chatAskStart);
assert.ok(chatAskStart >= 0 && chatAskEnd > chatAskStart, 'Search Inside PDF query handler must exist');
const chatAskSource = activatedToolsSource.slice(chatAskStart, chatAskEnd);
const emptyTermsCheck = chatAskSource.indexOf('if (terms.length === 0)');
const chatQuotaCheck = chatAskSource.indexOf("assertToolExecutionAccess('chat-with-pdf')");
assert.ok(
  emptyTermsCheck >= 0 && chatQuotaCheck > emptyTermsCheck,
  'Search Inside PDF must reject stop-word-only queries before consuming a daily run'
);

console.log('PASS: Search Inside PDF validates meaningful query terms before consuming a daily run.');

const universalToolSource = readFileSync(
  resolve(process.cwd(), 'src/app/tools/[slug]/page.tsx'),
  'utf8'
);
const disabledReasonStart = universalToolSource.indexOf('const getDisabledReason = (): string | null => {');
const disabledReasonEnd = universalToolSource.indexOf('\n  };', disabledReasonStart);
assert.ok(disabledReasonStart >= 0 && disabledReasonEnd > disabledReasonStart,
  'Universal tool preflight validator must exist');
const disabledReasonSource = universalToolSource.slice(disabledReasonStart, disabledReasonEnd);
assert.ok(
  disabledReasonSource.includes("tool.id === 'split-pdf' && splitMode === 'ranges'") &&
  disabledReasonSource.includes('parsePdfPageRanges(rangeInput, totalPages)') &&
  disabledReasonSource.includes('if (!parsedRanges.valid) return parsedRanges.error;'),
  'Split PDF must use the shared page-range parser in its preflight validator'
);
assert.deepEqual(parsePdfPageRanges('1-3, 5', 5), {
  valid: true,
  ranges: [{ start: 1, end: 3 }, { start: 5, end: 5 }],
});
for (const malformed of ['', '1-', '2-1', '0-2', '1-6', '1,,3', 'abc']) {
  assert.equal(
    parsePdfPageRanges(malformed, 5).valid,
    false,
    `Split PDF must reject invalid/out-of-document range: ${malformed}`,
  );
}
const splitHandlerStart = universalToolSource.indexOf('const handleProcessTool = async () => {');
const splitHandlerEnd = universalToolSource.indexOf('\n  };', splitHandlerStart);
const splitProcessSource = universalToolSource.slice(splitHandlerStart, splitHandlerEnd);
const splitProcessValidation = splitProcessSource.indexOf('if (getDisabledReason()) return;');
const splitQuotaCheck = splitProcessSource.indexOf('assertToolExecutionAccess(tool.id)');
assert.ok(
  splitProcessValidation >= 0 && splitQuotaCheck > splitProcessValidation,
  'Split PDF preflight must finish before daily quota authorization is requested'
);
assert.ok(
  disabledReasonSource.includes("tool.id === 'organize-pdf'") &&
  disabledReasonSource.includes('organizeConfigs.length === 0') &&
  disabledReasonSource.includes('cfg.rotation % 90 !== 0'),
  'Organize PDF must reject empty page lists and invalid page/rotation values before quota is charged'
);

const universalProcessStart = universalToolSource.indexOf('const handleProcessTool = async () => {');
const universalProcessEnd = universalToolSource.indexOf('\n  };', universalProcessStart);
assert.ok(universalProcessStart >= 0 && universalProcessEnd > universalProcessStart,
  'Universal tool processing handler must exist');
const universalProcessSource = universalToolSource.slice(universalProcessStart, universalProcessEnd);
const disabledCheckIndex = universalProcessSource.indexOf('getDisabledReason()');
const normalizeIndex = universalProcessSource.indexOf('normalizePdfInput(f');
const quotaIndex = universalProcessSource.indexOf('assertToolExecutionAccess(tool.id)');
assert.ok(
  disabledCheckIndex >= 0 && normalizeIndex > disabledCheckIndex && quotaIndex > normalizeIndex,
  'Universal tools must validate settings and normalize all uploaded files before consuming a daily run'
);

console.log('PASS: Universal PDF tools validate operation settings and normalize inputs before daily quota is charged.');


const validPageRangeResult = parsePdfPageRanges('1-5, 6 - 10, 11', 12);
assert.deepEqual(
  validPageRangeResult,
  {
    valid: true,
    ranges: [
      { start: 1, end: 5 },
      { start: 6, end: 10 },
      { start: 11, end: 11 },
    ],
  },
  'Split PDF must accept single pages, compact ranges, and whitespace around range separators'
);
for (const [input, totalPages] of [
  ['', 12],
  ['1-', 12],
  ['1,,2', 12],
  ['0', 12],
  ['5-3', 12],
  ['1-13', 12],
  ['1.5', 12],
  ['-1', 12],
  ['1-9007199254740993', 12],
] as const) {
  const result = parsePdfPageRanges(input, totalPages);
  assert.equal(result.valid, false, 'Split PDF must reject invalid page-range input: ' + JSON.stringify(input));
}
assert.equal(
  (universalToolSource.match(/parsePdfPageRanges\(rangeInput,\s*totalPages\)/g) || []).length,
  2,
  'The Split PDF UI preflight and execution must share the tested page-range parser'
);



const specializedWorkspaceSource = readFileSync(
  resolve(process.cwd(), 'src/components/tools/ActivatedComingSoonTools.tsx'),
  'utf8'
);
assert.match(
  specializedWorkspaceSource,
  /async function inspectPdfFileBeforeRun\([\s\S]*?await task\.promise[\s\S]*?pageCount < 1[\s\S]*?finally[\s\S]*?task\.destroy/,
  'Specialized PDF workspaces must parse and validate a PDF before any quota-counted run'
);
assert.match(
  specializedWorkspaceSource,
  /export function PdfAccessibilityCheckerTool\([\s\S]*?await inspectPdfFileBeforeRun\(selected, 'PDF Accessibility Checker', 300\)/,
  'Accessibility Checker must reject malformed PDFs and files over 300 pages before execution'
);
assert.match(
  specializedWorkspaceSource,
  /export function ExtractImagesFromPdfTool\([\s\S]*?await inspectPdfFileBeforeRun\(selected, 'Extract Images from PDF', 80\)/,
  'Extract Images must reject malformed PDFs and files over 80 pages before execution'
);
assert.match(
  specializedWorkspaceSource,
  /export function AiPdfTranslatorTool\([\s\S]*?await inspectPdfFileBeforeRun\(selected, 'English–Amharic Glossary Translator'\)/,
  'Glossary Translator must reject malformed PDF files before execution'
);

console.log('PASS: Specialized PDF workspaces validate PDF structure and page caps before daily quota is charged.');

const batchWorkspaceSource = readFileSync(
  resolve(process.cwd(), 'src/components/tools/BatchPdfProcessingTool.tsx'),
  'utf8'
);
const batchHandlerStart = batchWorkspaceSource.indexOf('const processFiles = async () => {');
const batchHandlerEnd = batchWorkspaceSource.indexOf("\n  if (results)", batchHandlerStart);
const batchHandler = batchWorkspaceSource.slice(batchHandlerStart, batchHandlerEnd);
assert.ok(
  batchHandler.indexOf('normalizePdfInput(files[index]') >= 0 &&
  batchHandler.indexOf('PDFDocument.load(normalized.arrayBuffer.slice(0))') > batchHandler.indexOf('normalizePdfInput(files[index]') &&
  batchHandler.indexOf("assertToolExecutionAccess('batch-pdf-processing')") > batchHandler.indexOf('PDFDocument.load(normalized.arrayBuffer.slice(0))'),
  'Batch PDF Processing must normalize and parse every selected PDF before consuming quota'
);
assert.ok(
  batchHandler.indexOf('pagesPerPart < 1') >= 0 &&
  batchHandler.indexOf('pagesPerPart > 100') >= 0 &&
  batchHandler.indexOf("assertToolExecutionAccess('batch-pdf-processing')") > batchHandler.indexOf('pagesPerPart < 1'),
  'Batch Split must validate pages-per-part before consuming quota'
);

const compareWorkspaceSource = readFileSync(
  resolve(process.cwd(), 'src/components/tools/ComparePdfTool.tsx'),
  'utf8'
);
const compareSelectionStart = compareWorkspaceSource.indexOf('const handleFileASelected = async');
const compareSelectionEnd = compareWorkspaceSource.indexOf('const isFormValid', compareSelectionStart);
const compareSelectionSource = compareWorkspaceSource.slice(compareSelectionStart, compareSelectionEnd);
assert.ok(
  (compareSelectionSource.match(/normalizePdfInput\(selected/g) || []).length === 2 &&
  (compareSelectionSource.match(/PDFDocument\.load\(normalized\.arrayBuffer\.slice\(0\)\)/g) || []).length === 2,
  'Compare PDF must validate both documents before enabling a comparison run'
);
const compareHandlerStart = compareWorkspaceSource.indexOf('const handleCompare = async () => {');
const compareHandlerEnd = compareWorkspaceSource.indexOf('\n  const downloadReport', compareHandlerStart);
const compareHandlerSource = compareWorkspaceSource.slice(compareHandlerStart, compareHandlerEnd);
assert.ok(
  compareHandlerSource.includes('comparePdfs(bufferA.slice(0), fileA.name, bufferB.slice(0), fileB.name)') &&
  !compareHandlerSource.includes('.arrayBuffer()'),
  'Compare PDF must process the normalized buffers that passed preflight instead of rereading original File bytes'
);

const unlockWorkspaceSource = readFileSync(
  resolve(process.cwd(), 'src/components/tools/UnlockPdfTool.tsx'),
  'utf8'
);
const unlockSelectionStart = unlockWorkspaceSource.indexOf('const handleFileSelected = async');
const unlockSelectionEnd = unlockWorkspaceSource.indexOf('const isFormValid', unlockSelectionStart);
const unlockSelectionSource = unlockWorkspaceSource.slice(unlockSelectionStart, unlockSelectionEnd);
assert.ok(
  unlockSelectionSource.indexOf('normalizePdfInput(selected') >= 0 &&
  unlockSelectionSource.indexOf('normalizePdfInput(selected') < unlockSelectionSource.indexOf('setFile(selected)'),
  'Unlock PDF must reject invalid binary inputs before storing a file for a quota-counted attempt'
);
const unlockHandlerStart = unlockWorkspaceSource.indexOf('const handleUnlockPdf = async () => {');
const unlockHandlerEnd = unlockWorkspaceSource.indexOf('\n  const resetAll', unlockHandlerStart);
const unlockHandlerSource = unlockWorkspaceSource.slice(unlockHandlerStart, unlockHandlerEnd);
assert.ok(
  unlockHandlerSource.includes('decryptPdfFile(fileBuffer.slice(0), password)') &&
  !unlockHandlerSource.includes('.arrayBuffer()'),
  'Unlock PDF must decrypt the normalized buffer that passed preflight instead of rereading the original File'
);

const protectWorkspaceSource = readFileSync(
  resolve(process.cwd(), 'src/components/tools/ProtectPdfTool.tsx'),
  'utf8'
);
const protectSelectionStart = protectWorkspaceSource.indexOf('const handleFileSelected = async');
const protectSelectionEnd = protectWorkspaceSource.indexOf('const strength =', protectSelectionStart);
const protectSelectionSource = protectWorkspaceSource.slice(protectSelectionStart, protectSelectionEnd);
assert.ok(
  protectSelectionSource.includes('normalizePdfInput(selected') &&
  protectSelectionSource.includes('doc.destroy') &&
  protectSelectionSource.includes('task.destroy'),
  'Protect PDF must validate uploaded content and release its PDF.js document and loading task'
);
const protectHandlerStart = protectWorkspaceSource.indexOf('const handleProtectPdf = async () => {');
const protectHandlerEnd = protectWorkspaceSource.indexOf('\n  const resetAll', protectHandlerStart);
const protectHandlerSource = protectWorkspaceSource.slice(protectHandlerStart, protectHandlerEnd);
assert.ok(
  protectHandlerSource.includes('encryptPdfFile(fileBuffer.slice(0), password, {') &&
  !protectHandlerSource.includes('.arrayBuffer()'),
  'Protect PDF must encrypt the normalized buffer that passed preflight instead of rereading the original File'
);

console.log('PASS: Batch, Compare, Unlock, and Protect workspaces preflight inputs before quota and clean up parsing resources.');

const pdfaWorkspaceSource = readFileSync(
  resolve(process.cwd(), 'src/components/tools/PdfToPdfaTool.tsx'),
  'utf8'
);
const pdfaSelectionStart = pdfaWorkspaceSource.indexOf('const handleFileSelected = async');
const pdfaSelectionEnd = pdfaWorkspaceSource.indexOf('// Pre-scan uploaded document', pdfaSelectionStart);
const pdfaSelectionSource = pdfaWorkspaceSource.slice(pdfaSelectionStart, pdfaSelectionEnd);
assert.ok(
  pdfaSelectionSource.includes('normalizePdfInput(selected') &&
  pdfaSelectionSource.includes('setFileBuffer(buffer)'),
  'PDF/A must store the normalized PDF buffer that passed selection-time parsing'
);
const pdfaScanStart = pdfaWorkspaceSource.indexOf('const handlePreflightScan = async () => {');
const pdfaScanEnd = pdfaWorkspaceSource.indexOf('// Cancel long-running processing', pdfaScanStart);
const pdfaScanSource = pdfaWorkspaceSource.slice(pdfaScanStart, pdfaScanEnd);
assert.ok(
  pdfaScanSource.includes('validatePdfA(fileBuffer.slice(0), targetProfile)') &&
  !pdfaScanSource.includes('.arrayBuffer()'),
  'PDF/A preflight scan must use the selected normalized buffer rather than rereading the File'
);
const pdfaConvertStart = pdfaWorkspaceSource.indexOf('const handleConvertToPdfA = async () => {');
const pdfaConvertEnd = pdfaWorkspaceSource.indexOf('// Download validation audit report', pdfaConvertStart);
const pdfaConvertSource = pdfaWorkspaceSource.slice(pdfaConvertStart, pdfaConvertEnd);
assert.ok(
  pdfaConvertSource.includes('convertToPdfA(fileBuffer.slice(0),') &&
  !pdfaConvertSource.includes('.arrayBuffer()'),
  'PDF/A conversion must process the exact normalized buffer that passed preflight'
);

const redactWorkspaceSource = readFileSync(
  resolve(process.cwd(), 'src/components/tools/RedactPdfTool.tsx'),
  'utf8'
);
const redactSelectionStart = redactWorkspaceSource.indexOf('const handleFileSelected = async');
const redactSelectionEnd = redactWorkspaceSource.indexOf('// Render the current page', redactSelectionStart);
const redactSelectionSource = redactWorkspaceSource.slice(redactSelectionStart, redactSelectionEnd);
assert.ok(
  redactSelectionSource.includes('normalizePdfInput(selected') &&
  redactSelectionSource.includes('setFileBuffer(buffer)'),
  'Redact PDF must retain the normalized bytes that were parsed for its preview'
);
const redactHandlerStart = redactWorkspaceSource.indexOf('const handleRedactPdf = async () => {');
const redactHandlerEnd = redactWorkspaceSource.indexOf('\n  };', redactHandlerStart);
const redactHandlerSource = redactWorkspaceSource.slice(redactHandlerStart, redactHandlerEnd);
assert.ok(
  /trueRedactPdfPages\(\s*fileBuffer\.slice\(0\),/.test(redactHandlerSource) &&
  !/\.arrayBuffer\s*\(/.test(redactHandlerSource),
  'Redact PDF must execute against the same normalized source bytes used by its preview and preflight'
);

const signWorkspaceSource = readFileSync(
  resolve(process.cwd(), 'src/components/tools/SignPdfTool.tsx'),
  'utf8'
);
const signSelectionStart = signWorkspaceSource.indexOf('const handleFileSelected = async');
const signSelectionEnd = signWorkspaceSource.indexOf('const handleSignatureUpload', signSelectionStart);
const signSelectionSource = signWorkspaceSource.slice(signSelectionStart, signSelectionEnd);
assert.ok(
  signSelectionSource.includes('normalizePdfInput(selected') &&
  signSelectionSource.includes('setFileBuffer(buffer)'),
  'Sign PDF must retain a normalized source buffer before loading the preview'
);
const signHandlerStart = signWorkspaceSource.indexOf('const handleApplySignature = async () => {');
const signHandlerEnd = signWorkspaceSource.indexOf('\n  const handleReset', signHandlerStart);
const signHandlerSource = signWorkspaceSource.slice(signHandlerStart, signHandlerEnd);
assert.ok(
  signHandlerSource.includes('PDFDocument.load(fileBuffer.slice(0))') &&
  /applySignatureToPdf\(\s*fileBuffer,/.test(signHandlerSource) &&
  !signHandlerSource.includes('.arrayBuffer()'),
  'Sign PDF preview and signing must use the same normalized source buffer'
);

console.log('PASS: PDF/A, Redact, and Sign retain normalized file bytes through preflight and processing.');

const redactSelectionHandlerStart = redactWorkspaceSource.indexOf('const handleFileSelected = async (files: File[]) => {');
const redactSelectionHandlerEnd = redactWorkspaceSource.indexOf('// Render the current page', redactSelectionHandlerStart);
const redactSelectionHandler = redactWorkspaceSource.slice(redactSelectionHandlerStart, redactSelectionHandlerEnd);
assert.ok(
  redactSelectionHandler.indexOf('setFile(null)') >= 0 &&
  redactSelectionHandler.indexOf('setFile(null)') < redactSelectionHandler.indexOf('normalizePdfInput(selected') &&
  redactSelectionHandler.indexOf('pdfJsDocRef.current.destroy()') < redactSelectionHandler.indexOf('normalizePdfInput(selected'),
  'Redact PDF must invalidate the prior document and release its preview before validating a replacement upload'
);

const signSelectionHandlerStart = signWorkspaceSource.indexOf('const handleFileSelected = async (files: File[]) => {');
const signSelectionHandlerEnd = signWorkspaceSource.indexOf('const handleSignatureUpload', signSelectionHandlerStart);
const signSelectionHandler = signWorkspaceSource.slice(signSelectionHandlerStart, signSelectionHandlerEnd);
assert.ok(
  signSelectionHandler.indexOf('setFile(null)') >= 0 &&
  signSelectionHandler.indexOf('setFile(null)') < signSelectionHandler.indexOf('normalizePdfInput(selected'),
  'Sign PDF must clear the previously selected document before validating a replacement upload'
);

const compareAHandlerStart = compareWorkspaceSource.indexOf('const handleFileASelected = async (files: File[]) => {');
const compareAHandlerEnd = compareWorkspaceSource.indexOf('const handleFileBSelected', compareAHandlerStart);
const compareAHandler = compareWorkspaceSource.slice(compareAHandlerStart, compareAHandlerEnd);
assert.ok(
  compareAHandler.indexOf('setFileA(null)') >= 0 &&
  compareAHandler.indexOf('setFileA(null)') < compareAHandler.indexOf('normalizePdfInput(selected'),
  'Compare PDF must invalidate Document A while a replacement is being validated'
);

const compareBHandlerStart = compareWorkspaceSource.indexOf('const handleFileBSelected = async (files: File[]) => {');
const compareBHandlerEnd = compareWorkspaceSource.indexOf('const isFormValid', compareBHandlerStart);
const compareBHandler = compareWorkspaceSource.slice(compareBHandlerStart, compareBHandlerEnd);
assert.ok(
  compareBHandler.indexOf('setFileB(null)') >= 0 &&
  compareBHandler.indexOf('setFileB(null)') < compareBHandler.indexOf('normalizePdfInput(selected'),
  'Compare PDF must invalidate Document B while a replacement is being validated'
);

console.log('PASS: Compare, Redact, and Sign invalidate stale selections before validating replacement files.');

const selectionResetCases = [
  {
    file: 'src/components/tools/CropPdfTool.tsx',
    message: 'Crop PDF must clear the prior file and buffer before replacement validation',
  },
  {
    file: 'src/components/tools/EditPdfTool.tsx',
    message: 'Edit PDF must clear the prior file and buffer before replacement validation',
  },
  {
    file: 'src/components/tools/PageNumbersTool.tsx',
    message: 'Page Numbers must clear the prior file and buffer before replacement validation',
  },
  {
    file: 'src/components/tools/PdfFormsTool.tsx',
    message: 'PDF Forms must clear the prior document and form data before replacement validation',
  },
  {
    file: 'src/components/tools/RotatePdfTool.tsx',
    message: 'Rotate PDF must clear the prior file and buffer before replacement validation',
  },
  {
    file: 'src/components/tools/WatermarkPdfTool.tsx',
    message: 'Watermark PDF must clear the prior file and buffer before replacement validation',
  },
];
for (const item of selectionResetCases) {
  const source = readFileSync(resolve(process.cwd(), item.file), 'utf8');
  const start = source.indexOf('const handleFileSelected = async (files: File[]) => {');
  const end = source.indexOf('\n  };', start);
  assert.ok(start >= 0 && end > start, item.message + ': selection handler must exist');
  const handler = source.slice(start, end);
  const normalization = handler.indexOf('normalizePdfInput(selected');
  for (const reset of ['setFile(null)', 'setFileBuffer(null)', 'setTotalPages(0)']) {
    const resetIndex = handler.indexOf(reset);
    assert.ok(
      resetIndex >= 0 && normalization > resetIndex,
      item.message + ': ' + reset + ' must occur before parsing the new file'
    );
  }
}
const editWorkspaceSource = readFileSync(
  resolve(process.cwd(), 'src/components/tools/EditPdfTool.tsx'),
  'utf8'
);
const editSelectionHandlerStart = editWorkspaceSource.indexOf('const handleFileSelected = async (files: File[]) => {');
const editSelectionHandlerEnd = editWorkspaceSource.indexOf('\n  };', editSelectionHandlerStart);
const editSelectionHandler = editWorkspaceSource.slice(editSelectionHandlerStart, editSelectionHandlerEnd);
assert.ok(
  editSelectionHandler.includes('finally {') &&
  editSelectionHandler.includes('await doc.destroy()') &&
  editSelectionHandler.includes('await task.destroy()'),
  'Edit PDF must release its PDF.js document and loading task on both success and failure'
);
const formsWorkspaceSource = readFileSync(
  resolve(process.cwd(), 'src/components/tools/PdfFormsTool.tsx'),
  'utf8'
);
const formsSelectionHandlerStart = formsWorkspaceSource.indexOf('const handleFileSelected = async (files: File[]) => {');
const formsSelectionHandlerEnd = formsWorkspaceSource.indexOf('\n  };', formsSelectionHandlerStart);
const formsSelectionHandler = formsWorkspaceSource.slice(formsSelectionHandlerStart, formsSelectionHandlerEnd);
assert.ok(
  formsSelectionHandler.includes('finally {') &&
  formsSelectionHandler.includes('await doc.destroy()') &&
  formsSelectionHandler.includes('await task.destroy()'),
  'PDF Forms must release its PDF.js document and loading task before scanning form fields'
);

console.log('PASS: Crop, Edit, Page Numbers, PDF Forms, Rotate, and Watermark invalidate stale selections before replacement validation.');

const activatedWorkspaceSource = readFileSync(
  resolve(process.cwd(), 'src/components/tools/ActivatedComingSoonTools.tsx'),
  'utf8'
);
const activatedReplacementCases = [
  {
    exportName: 'PdfMetadataEditorTool',
    reset: 'setFile(null)',
    prerequisites: ['setTitle(\'\')', 'setAuthor(\'\')', 'setSubject(\'\')', 'setKeywords(\'\')'],
    message: 'PDF Metadata Editor must clear the old file and old document properties before validating a replacement',
  },
  {
    exportName: 'FlattenPdfTool',
    reset: 'setFile(null)',
    prerequisites: ['setFieldCount(null)'],
    message: 'Flatten PDF must clear the old file and field count before validating a replacement',
  },
  {
    exportName: 'PdfAccessibilityCheckerTool',
    reset: 'setFile(null)',
    prerequisites: ['setFindings(null)'],
    message: 'PDF Accessibility Checker must clear the old file and audit findings before validating a replacement',
  },
  {
    exportName: 'ExtractImagesFromPdfTool',
    reset: 'setFile(null)',
    prerequisites: ['setResults(null)', 'setExtractSummary(\'\')', 'setProgress(0)'],
    message: 'Extract Images must clear the old file and extracted results before validating a replacement',
  },
];
for (const item of activatedReplacementCases) {
  const componentStart = activatedWorkspaceSource.indexOf('export function ' + item.exportName + '(');
  const nextComponent = activatedWorkspaceSource.indexOf('\nexport function ', componentStart + 1);
  const componentEnd = nextComponent >= 0 ? nextComponent : activatedWorkspaceSource.length;
  const component = activatedWorkspaceSource.slice(componentStart, componentEnd);
  const handlerStart = component.indexOf('const chooseFile = async (files: File[]) => {');
  const handlerEnd = component.indexOf('\n  };', handlerStart);
  assert.ok(componentStart >= 0 && handlerStart >= 0 && handlerEnd > handlerStart,
    item.message + ': chooseFile handler must exist');
  const handler = component.slice(handlerStart, handlerEnd);
  const validation = Math.max(
    handler.indexOf('safePdfFile(selected)'),
    handler.indexOf('inspectPdfFileBeforeRun(selected'),
    handler.indexOf('PDFDocument.load(await selected.arrayBuffer())')
  );
  const resetIndex = handler.indexOf(item.reset);
  assert.ok(resetIndex >= 0 && validation > resetIndex,
    item.message + ': the prior file must be cleared before preflight');
  for (const prerequisite of item.prerequisites) {
    assert.ok(handler.indexOf(prerequisite) >= 0 && handler.indexOf(prerequisite) < validation,
      item.message + ': ' + prerequisite + ' must reset before preflight');
  }
}
console.log('PASS: Metadata Editor, Flatten, Accessibility Checker, and Extract Images invalidate stale selections before replacement preflight.');
