import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const betaBranch = 'release/phase8-integration-preview';
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const tsxCli = path.join(projectRoot, 'node_modules', 'tsx', 'dist', 'cli.mjs');

function run(command, args, label, options = {}) {
  console.log(`\n[Release prebuild gate] ${label}`);
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    env: process.env,
    stdio: options.capture ? 'pipe' : 'inherit',
    encoding: 'utf8',
    maxBuffer: 24 * 1024 * 1024,
  });
  if (result.error) throw new Error(`${label} could not start: ${result.error.message}`);
  if (result.status !== 0 && !options.allowNonZero) {
    if (result.stdout) process.stdout.write(result.stdout);
    if (result.stderr) process.stderr.write(result.stderr);
    throw new Error(`${label} failed with exit code ${result.status ?? 'unknown'}.`);
  }
  return result;
}

function assertAuditClean(label, args) {
  const result = run(npmCommand, args, label, { capture: true, allowNonZero: true });
  let report;
  try { report = JSON.parse(result.stdout || ''); }
  catch { throw new Error(`${label} returned unreadable JSON. Failing closed.`); }

  const counts = report?.metadata?.vulnerabilities;
  if (!counts || !Number.isFinite(Number(counts.total))) {
    const message = typeof report?.error?.summary === 'string' ? report.error.summary : 'Audit metadata was incomplete.';
    throw new Error(`${label} did not return complete vulnerability metadata: ${message}`);
  }

  const summary = {
    info: Number(counts.info || 0),
    low: Number(counts.low || 0),
    moderate: Number(counts.moderate || 0),
    high: Number(counts.high || 0),
    critical: Number(counts.critical || 0),
    total: Number(counts.total || 0),
  };
  console.log(`${label} summary: ${JSON.stringify(summary)}`);

  if (summary.total > 0 || result.status !== 0) {
    for (const [name, vulnerability] of Object.entries(report.vulnerabilities || {})) {
      console.error(JSON.stringify({
        package: name,
        severity: vulnerability.severity,
        direct: vulnerability.isDirect,
        range: vulnerability.range,
        fixAvailable: vulnerability.fixAvailable ?? null,
      }));
    }
    throw new Error(`${label} reported vulnerabilities or an audit error.`);
  }
}

run(process.execPath, ['scripts/copy-pdf-assets.js'], 'Copy local PDF/OCR assets');

const exactNetlifyBetaBuild =
  process.env.NETLIFY === 'true' &&
  process.env.DOCUNEXA_PUBLIC_BETA_MODE === 'true' &&
  process.env.CONTEXT === 'production' &&
  process.env.BRANCH === betaBranch;

const exactVercelReleasePreview =
  process.env.VERCEL === '1' &&
  process.env.VERCEL_ENV === 'preview' &&
  process.env.VERCEL_GIT_COMMIT_REF === betaBranch;

// Run only the affected Unit Cutter/Excel regression groups on this isolated
// PR Preview. The full release audits remain restricted to the public Beta branch.
const exactUnitCutterOcrValidationPreview =
  process.env.VERCEL === '1' &&
  process.env.VERCEL_ENV === 'preview' &&
  process.env.VERCEL_GIT_COMMIT_REF === 'perf/docunexa-2.01.01-batch1';

if (exactUnitCutterOcrValidationPreview) {
  console.log('[Release prebuild gate] Exact Unit Cutter OCR validation Preview detected. Running focused offline regressions.');
  run(process.execPath, ['scripts/run-tests.mjs', 'unit-cutter'], 'Run Unit Cutter regression group');
  run(process.execPath, ['scripts/run-tests.mjs', 'multilingual-pdf-cutter'], 'Run multilingual language and TOC regression');
  run(process.execPath, ['scripts/run-tests.mjs', 'textbook-detection-regression'], 'Run textbook boundary regression');
  run(process.execPath, ['scripts/run-tests.mjs', 'grade10'], 'Run Grade 10 textbook regression');
  run(process.execPath, ['scripts/run-tests.mjs', 'ethiopic-pdf-cutter'], 'Run Ethiopic PDF Unit Cutter regression');
  run(process.execPath, ['scripts/run-tests.mjs', 'excel-to-pdf-progress-cancel'], 'Run Excel-to-PDF progress/cancel regression');
  run(process.execPath, ['scripts/run-tests.mjs', 'tool-versioning'], 'Run per-tool version contract regression');
  console.log('[Release prebuild gate] PASS: focused Unit Cutter OCR, Excel, and tool-versioning offline regression groups passed.');
  run(process.execPath, [tsxCli, 'test/make-sample-images.ts'], 'Generate synthetic image fixtures for full offline regression');
  run(process.execPath, [tsxCli, 'test/make-sample-files.ts'], 'Generate synthetic document fixtures for full offline regression');
  run(process.execPath, ['scripts/run-tests.mjs'], 'Run complete sanitized offline regression suite');
  console.log('[Release prebuild gate] PASS: all focused regressions and the complete sanitized offline regression suite passed.');
  assertAuditClean('Full dependency audit (PR Preview)', ['audit', '--json']);
  assertAuditClean('Production dependency audit (PR Preview)', ['audit', '--omit=dev', '--json']);
  console.log('[Release prebuild gate] PASS: full and production dependency audits completed without vulnerabilities.');
  process.exit(0);
}

if (!exactNetlifyBetaBuild && !exactVercelReleasePreview) {
  console.log('[Release prebuild gate] Offline tests and dependency audits are skipped outside the exact public Beta branch deployment.');
  process.exit(0);
}

console.log(
  `[Release prebuild gate] Exact ${exactNetlifyBetaBuild ? 'Netlify Beta' : 'Vercel release Preview'} branch detected. Only synthetic fixtures and sanitized test credentials are used.`,
);
run(process.execPath, [tsxCli, 'test/make-sample-images.ts'], 'Generate synthetic image fixtures');
run(process.execPath, [tsxCli, 'test/make-sample-files.ts'], 'Generate synthetic document fixtures');
run(process.execPath, ['scripts/run-tests.mjs'], 'Run complete sanitized offline regression suite');
assertAuditClean('Full dependency audit', ['audit', '--json']);
assertAuditClean('Production dependency audit', ['audit', '--omit=dev', '--json']);

console.log('\n[Release prebuild gate] PASS: offline regression suites and both dependency audits completed cleanly.');
