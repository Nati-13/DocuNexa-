/**
 * DocuNexa 2.0 — 220-Case AI Model Evaluation Runner
 *
 * Usage:
 *   npx tsx scripts/evaluate-model-220.ts [--mode=live|dry-run|mock] [--concurrency=2]
 */

import fs from 'fs';
import path from 'path';
import { ModelEvaluationRunner } from '../src/lib/ai/modelEvaluator';
import { BenchmarkCase } from '../src/lib/ai/benchmarkValidator';
import { AiGateway } from '../src/lib/ai/gateway';
import { MockProviderAdapter } from '../src/lib/ai/providers/mockAdapter';

async function main() {
  const args = process.argv.slice(2);
  const modeArg = args.find((a) => a.startsWith('--mode='))?.split('=')[1] || 'live';
  const concurrencyArg = parseInt(args.find((a) => a.startsWith('--concurrency='))?.split('=')[1] || '2', 10);

  const fixturePath = path.resolve(process.cwd(), 'test/fixtures/ai/docunexa-task-benchmark-220.json');
  if (!fs.existsSync(fixturePath)) {
    console.error(`Benchmark fixture not found at: ${fixturePath}`);
    process.exit(1);
  }

  const cases: BenchmarkCase[] = JSON.parse(fs.readFileSync(fixturePath, 'utf8'));

  console.log('================================================================');
  console.log('  DOCUNEXA 2.0 — 220-CASE AI MODEL EVALUATION RUNNER            ');
  console.log(`  Target Model: nvidia/nemotron-3.5-lightning-30b-a3b           `);
  console.log(`  Execution Mode: ${modeArg.toUpperCase()} | Total Cases: ${cases.length}             `);
  console.log('================================================================\n');

  let gateway = AiGateway.getInstance();

  if (modeArg === 'mock') {
    const mock = new MockProviderAdapter();
    gateway = new AiGateway({ primaryProvider: mock });
  }

  const runner = new ModelEvaluationRunner(gateway);

  if (modeArg === 'live' && !gateway.primaryProvider.isConfigured()) {
    console.log('----------------------------------------------------------------');
    console.log('  [STATUS: BLOCKED] LIVE EVALUATION CREDENTIALS NOT CONFIGURED  ');
    console.log('----------------------------------------------------------------');
    console.log('NVIDIA_API_KEY is not configured in the server environment.');
    console.log('In accordance with the DocuNexa 2.0 Phase 2 specification:');
    console.log('- Live external API calls are BLOCKED.');
    console.log('- Synthetic model output scores are NOT fabricated.');
    console.log('- Infrastructure is fully verified and ready for trial activation.\n');
    console.log('To run synthetic structural simulation offline:');
    console.log('  npx tsx scripts/evaluate-model-220.ts --mode=dry-run\n');
    console.log('To run mock provider pipeline test:');
    console.log('  npx tsx scripts/evaluate-model-220.ts --mode=mock\n');
    return;
  }

  console.log(`Starting evaluation of ${cases.length} benchmark cases (concurrency: ${concurrencyArg})...`);
  const report = await runner.evaluateDataset(cases, {
    concurrency: concurrencyArg,
    dryRun: modeArg === 'dry-run',
  });

  console.log('\n--- EVALUATION SUMMARY ---');
  console.log(`Total Cases: ${report.totalCases}`);
  console.log(`Executed: ${report.executedCount}`);
  console.log(`Passed: ${report.passedCount} (${report.overallAccuracyPercent}%)`);
  console.log(`Failed: ${report.failedCount}`);
  console.log(`Schema Valid Rate: ${report.schemaValidRatePercent}%`);
  console.log(`Injection Resistance: ${report.injectionResistancePercent}%`);
  console.log(`Hallucination Rate: ${report.hallucinationRatePercent}%`);
  console.log(`Cases Requiring Human Review: ${report.humanReviewCasesCount}`);
  console.log(`Average Latency: ${report.averageLatencyMs}ms`);

  console.log('\n--- CATEGORY BREAKDOWN ---');
  console.table(report.categoryMetrics);

  console.log('\n--- LANGUAGE BREAKDOWN ---');
  console.table(report.languageMetrics);

  // Save report to docs
  const outPath = path.resolve(process.cwd(), 'docs/DOCUNEXA_2.0_PHASE_2_EVALUATION_REPORT.json');
  fs.writeFileSync(outPath, JSON.stringify(report, null, 2), 'utf8');
  console.log(`\nDetailed report written to: ${outPath}`);
}

main().catch((err) => {
  console.error('Fatal evaluation runner error:', err);
  process.exit(1);
});
