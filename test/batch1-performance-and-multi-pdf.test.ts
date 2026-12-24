import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  computeRecommendedConcurrency,
  createBatchJobs,
  runBatchPool,
} from '@/lib/batchUnitCutter';
import { convertExcelToPdf } from '@/lib/tools/officeToPdf';
import { DEFAULT_TOOL_VERSION, getToolVersion } from '@/config/toolVersions';
import { getPublicTools } from '@/config/tools';

async function run() {
  console.log('1. Testing toolVersions.ts...');
  const publicTools = getPublicTools();
  assert.equal(publicTools.length, 43, 'All 43 public tools must be present');
  assert.equal(getToolVersion('pdf-unit-cutter'), '2.02.00');
  assert.equal(getToolVersion('excel-to-pdf'), '2.01.02');
  assert.equal(getToolVersion('merge-pdf'), DEFAULT_TOOL_VERSION);

  console.log('2. Testing computeRecommendedConcurrency...');
  assert.equal(computeRecommendedConcurrency(2, 2), 1);
  assert.equal(computeRecommendedConcurrency(4, 4), 2);
  assert.equal(computeRecommendedConcurrency(8, 8), 3);
  assert.equal(computeRecommendedConcurrency(16, 32), 3);

  console.log('3. Testing createBatchJobs for 3, 5, and 10 PDFs with duplicate names...');
  for (const count of [3, 5, 10]) {
    const files = Array.from({ length: count }, (_, i) => new File([new Uint8Array([1, 2, 3])], i < 2 ? 'Textbook.pdf' : `Book_${i}.pdf`));
    const jobs = createBatchJobs(files);
    assert.equal(jobs.length, count);
    const uniqueBases = new Set(jobs.map((j) => j.baseName));
    assert.equal(uniqueBases.size, count, `All ${count} batch jobs must have unique baseName`);
  }

  console.log('4. Testing runBatchPool concurrency cap & failure isolation...');
  let active = 0;
  let maxActive = 0;
  const items = [1, 2, 3, 4, 5];
  const completed: number[] = [];
  await runBatchPool(items, 3, async (item) => {
    active++;
    maxActive = Math.max(maxActive, active);
    await new Promise((r) => setTimeout(r, 10));
    if (item === 2) {
      active--;
      return; // isolated failure/skip does not stop others
    }
    completed.push(item);
    active--;
  });
  assert.ok(maxActive <= 3 && maxActive >= 1, `Max concurrent workers must be <= 3 (got ${maxActive})`);
  assert.deepEqual(completed.sort(), [1, 3, 4, 5]);

  console.log('5. Testing convertExcelToPdf with progress & cancellation...');
  const wb = XLSX.utils.book_new();
  const rows = [['Name', 'Score']];
  for (let i = 1; i <= 200; i++) rows.push([`Student ${i}`, String(i * 10)]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Scores');
  const xlsxBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

  let progressCalls = 0;
  const t0 = Date.now();
  const res = await convertExcelToPdf(xlsxBuf, 'scores', {
    onProgress: () => {
      progressCalls++;
    },
  });
  const elapsedMs = Date.now() - t0;
  assert.ok(res.bytes.length > 0 && res.pageCount >= 1);
  assert.equal(Buffer.from(res.bytes.slice(0, 5)).toString('ascii'), '%PDF-');
  assert.ok(progressCalls >= 1, 'onProgress must fire during conversion');
  console.log(`   Excel-to-PDF (200 rows): ${elapsedMs} ms, ${res.pageCount} pages, ${res.bytes.length} bytes`);

  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    () => convertExcelToPdf(xlsxBuf, 'scores', { signal: ac.signal }),
    /cancelled/i,
  );

  console.log('✅ All Batch 1 performance & multi-PDF tests passed!');
}

run().catch((err) => {
  console.error('❌ Batch 1 test failed:', err);
  process.exit(1);
});
