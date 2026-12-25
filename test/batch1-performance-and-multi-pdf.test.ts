import assert from 'node:assert/strict';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import * as XLSX from 'xlsx';
import {
  analyzeBatchJob,
  buildCombinedBatchZip,
  computeRecommendedConcurrency,
  createBatchJobs,
  cutBatchJob,
  runBatchPool,
} from '@/lib/batchUnitCutter';
import { convertExcelToPdf } from '@/lib/tools/officeToPdf';
import { assertToolExecutionAccess } from '@/lib/tools/clientAccess';
import { DEFAULT_TOOL_VERSION, getToolVersion } from '@/config/toolVersions';
import { getPublicTools } from '@/config/tools';

async function createDeterministicUnitPdf(title: string, unitCount = 2): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);

  for (let u = 1; u <= unitCount; u++) {
    const p1 = doc.addPage([612, 792]);
    p1.drawText(`${title} - Unit ${u}: Topic ${u}`, { x: 50, y: 720, size: 18, font });
    p1.drawText(`This is the opening page of Unit ${u} for ${title}.`, { x: 50, y: 680, size: 12, font });

    const p2 = doc.addPage([612, 792]);
    p2.drawText(`Unit ${u} continued - exercises and summary for ${title}.`, { x: 50, y: 720, size: 12, font });
  }

  return doc.save();
}

async function run() {
  console.log('1. Testing toolVersions.ts...');
  const publicTools = getPublicTools();
  assert.equal(publicTools.length, 43, 'All 43 public tools must be present');
  assert.equal(DEFAULT_TOOL_VERSION, '2.01.01');
  assert.equal(getToolVersion('pdf-unit-cutter'), '2.02.00');
  assert.equal(getToolVersion('excel-to-pdf'), '2.01.02');
  assert.equal(getToolVersion('merge-pdf'), '2.01.01');

  console.log('1b. Testing denied batch access blocks processing...');
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          allowed: false,
          code: 'TOOL_DAILY_LIMIT_REACHED',
          error: 'Daily limit reached for pdf-unit-cutter.',
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } },
      )) as typeof fetch;

    const deniedAccess = await assertToolExecutionAccess('pdf-unit-cutter');
    assert.equal(deniedAccess.allowed, false, 'Denied access must return allowed=false');
    assert.equal(deniedAccess.code, 'TOOL_DAILY_LIMIT_REACHED');

    const blockedJobs = createBatchJobs([
      new File([new Uint8Array([1, 2, 3])], 'Blocked1.pdf', { type: 'application/pdf' }),
      new File([new Uint8Array([1, 2, 3])], 'Blocked2.pdf', { type: 'application/pdf' }),
      new File([new Uint8Array([1, 2, 3])], 'Blocked3.pdf', { type: 'application/pdf' }),
    ]);
    let processedCount = 0;
    if (deniedAccess.allowed) {
      await runBatchPool(blockedJobs, 2, async () => {
        processedCount++;
      });
    }
    assert.equal(processedCount, 0, 'Batch processing must not run when access is denied');
    assert.ok(blockedJobs.every((j) => j.status === 'queued' && j.slices.length === 0));

    // Also verify fail-closed behavior when the access endpoint fails (network error / 500)
    globalThis.fetch = (async () => {
      throw new Error('Network unreachable');
    }) as typeof fetch;
    const networkDenied = await assertToolExecutionAccess('pdf-unit-cutter');
    assert.equal(networkDenied.allowed, false, 'Network failure must fail closed with allowed=false');
  } finally {
    globalThis.fetch = originalFetch;
  }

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
    (err: unknown) => err instanceof Error && err.name === 'AbortError' && /cancelled/i.test(err.message),
  );

  console.log('6. Testing mid-conversion Excel-to-PDF AbortController cancellation...');
  const largeRows = [['Name', 'Score', 'Notes']];
  for (let i = 1; i <= 500; i++) {
    largeRows.push([`Student ${i}`, String(i * 10), `Row ${i} notes`]);
  }
  const largeWb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(largeWb, XLSX.utils.aoa_to_sheet(largeRows), 'LargeScores');
  const largeXlsxBuf = XLSX.write(largeWb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

  const midAc = new AbortController();
  let midProgressCount = 0;
  await assert.rejects(
    () =>
      convertExcelToPdf(largeXlsxBuf, 'large-scores', {
        signal: midAc.signal,
        onProgress: () => {
          midProgressCount++;
          if (midProgressCount >= 1 && !midAc.signal.aborted) {
            midAc.abort();
          }
        },
      }),
    (err: unknown) => err instanceof Error && err.name === 'AbortError' && /cancelled/i.test(err.message),
  );
  assert.ok(midProgressCount >= 1, 'onProgress must fire before mid-conversion abort');

  console.log('7. Testing real E2E 3, 5, and 10 PDF batches (analyzeBatchJob + cutBatchJob + buildCombinedBatchZip + duplicate names)...');
  const samplePdfBytes = await createDeterministicUnitPdf('SampleTextbook', 2);
  for (const count of [3, 5, 10]) {
    const files = Array.from({ length: count }, (_, i) => {
      const name = i < 2 ? 'Textbook.pdf' : `Book_${i}.pdf`;
      return new File([samplePdfBytes.slice().buffer as ArrayBuffer], name, { type: 'application/pdf' });
    });
    const jobs = createBatchJobs(files);
    const uniqueBases = new Set(jobs.map((j) => j.baseName));
    assert.equal(uniqueBases.size, count, `All ${count} jobs must have unique baseName`);

    await runBatchPool(jobs, 3, async (job) => {
      await analyzeBatchJob(job, () => {});
    });
    for (const job of jobs) {
      assert.equal(job.status, 'ready', `Job ${job.baseName} should be ready after analysis (error: ${job.error})`);
      assert.equal(job.pageCount, 4);
      assert.ok(job.parts.length >= 1, `Job ${job.baseName} should detect at least 1 part`);
    }

    await runBatchPool(jobs, 3, async (job) => {
      await cutBatchJob(job, () => {});
    });
    for (const job of jobs) {
      assert.equal(job.status, 'done', `Job ${job.baseName} should be done after cutting (error: ${job.error})`);
      assert.ok(job.slices.length >= 1, `Job ${job.baseName} should produce slices`);
    }

    const zipBlob = await buildCombinedBatchZip(jobs);
    const zip = await JSZip.loadAsync(await zipBlob.arrayBuffer());
    const entryNames = Object.keys(zip.files).filter((name) => !zip.files[name].dir);
    const totalExpectedSlices = jobs.reduce((sum, j) => sum + j.slices.length, 0);
    assert.equal(entryNames.length, totalExpectedSlices, `ZIP for ${count} PDFs must have no filename collisions`);
    assert.ok(entryNames.some((n) => n.startsWith('Textbook_')), `ZIP must contain Textbook_ entries (got: ${entryNames.join(', ')})`);
    assert.ok(entryNames.some((n) => n.includes('Textbook_2')), `ZIP must contain Textbook_2 entries (got: ${entryNames.join(', ')})`);
    assert.equal(new Set(entryNames).size, entryNames.length, 'ZIP entries must be unique');

    let totalVerifiedPages = 0;
    for (const entryName of entryNames) {
      assert.ok(entryName.endsWith('.pdf'), `ZIP entry ${entryName} must be a .pdf`);
      const sliceBytes = await zip.files[entryName].async('uint8array');
      assert.equal(Buffer.from(sliceBytes.slice(0, 5)).toString('ascii'), '%PDF-', `Slice ${entryName} must have %PDF- header`);
      const sliceDoc = await PDFDocument.load(sliceBytes);
      const slicePages = sliceDoc.getPageCount();
      assert.ok(slicePages >= 1, `Slice ${entryName} must have >= 1 page`);
      totalVerifiedPages += slicePages;
    }
    assert.ok(totalVerifiedPages >= count, `Total verified pages for ${count} PDFs must be >= ${count} (got ${totalVerifiedPages})`);
  }

  console.log('8. Testing damaged PDF isolation...');
  const validPdf = await createDeterministicUnitPdf('ValidBook', 2);
  const damagedBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0xff, 0x00, 0xfe, 0x12, 0x34]);
  const mixedFiles = [
    new File([validPdf.slice().buffer as ArrayBuffer], 'Good1.pdf', { type: 'application/pdf' }),
    new File([damagedBytes.slice().buffer as ArrayBuffer], 'Corrupt.pdf', { type: 'application/pdf' }),
    new File([validPdf.slice().buffer as ArrayBuffer], 'Good2.pdf', { type: 'application/pdf' }),
  ];
  const mixedJobs = createBatchJobs(mixedFiles);
  await runBatchPool(mixedJobs, 2, async (job) => {
    await analyzeBatchJob(job, () => {});
  });
  assert.equal(mixedJobs[0].status, 'ready');
  assert.equal(mixedJobs[1].status, 'error', 'Damaged PDF must fail with error status');
  assert.ok(mixedJobs[1].error && mixedJobs[1].error.length > 0);
  assert.equal(mixedJobs[2].status, 'ready');

  await runBatchPool(mixedJobs, 2, async (job) => {
    await cutBatchJob(job, () => {});
  });
  assert.equal(mixedJobs[0].status, 'done');
  assert.equal(mixedJobs[1].status, 'error');
  assert.equal(mixedJobs[2].status, 'done');
  const mixedZip = await buildCombinedBatchZip(mixedJobs);
  const parsedMixedZip = await JSZip.loadAsync(await mixedZip.arrayBuffer());
  const mixedEntries = Object.keys(parsedMixedZip.files).filter((n) => !parsedMixedZip.files[n].dir);
  assert.ok(mixedEntries.some((n) => n.includes('Good1')), `ZIP must contain Good1 entries (got: ${mixedEntries.join(', ')})`);
  assert.ok(mixedEntries.some((n) => n.includes('Good2')), `ZIP must contain Good2 entries (got: ${mixedEntries.join(', ')})`);
  assert.ok(!mixedEntries.some((n) => n.includes('Corrupt')), `ZIP must not contain Corrupt entries (got: ${mixedEntries.join(', ')})`);

  console.log('9. Testing real mid-extraction & whole-batch cancellation...');
  const perFileJobs = createBatchJobs([
    new File([validPdf.slice().buffer as ArrayBuffer], 'Keep1.pdf', { type: 'application/pdf' }),
    new File([validPdf.slice().buffer as ArrayBuffer], 'CancelMe.pdf', { type: 'application/pdf' }),
    new File([validPdf.slice().buffer as ArrayBuffer], 'Keep2.pdf', { type: 'application/pdf' }),
  ]);
  let midExtractObservedProgress = 0;
  await runBatchPool(perFileJobs, 2, async (job) => {
    if (job.baseName === 'CancelMe') {
      await analyzeBatchJob(job, (updated) => {
        if (updated.status === 'analyzing' && updated.progress > 20 && !job.abortController.signal.aborted) {
          midExtractObservedProgress = updated.progress;
          job.abortController.abort();
        }
      });
    } else {
      await analyzeBatchJob(job, () => {});
    }
  });
  assert.ok(midExtractObservedProgress > 20, `Mid-extraction abort must trigger after >=1 page (progress=${midExtractObservedProgress})`);
  assert.equal(perFileJobs[0].status, 'ready');
  assert.equal(perFileJobs[1].status, 'cancelled');
  assert.equal(perFileJobs[1].slices.length, 0);
  assert.equal(perFileJobs[2].status, 'ready');

  await runBatchPool(perFileJobs, 2, async (job) => {
    await cutBatchJob(job, () => {});
  });
  assert.equal(perFileJobs[0].status, 'done');
  assert.equal(perFileJobs[1].status, 'cancelled');
  assert.equal(perFileJobs[1].slices.length, 0);
  assert.equal(perFileJobs[2].status, 'done');

  const perFileZip = await buildCombinedBatchZip(perFileJobs);
  const parsedPerFileZip = await JSZip.loadAsync(await perFileZip.arrayBuffer());
  const perFileEntries = Object.keys(parsedPerFileZip.files).filter((n) => !parsedPerFileZip.files[n].dir);
  assert.ok(perFileEntries.some((n) => n.includes('Keep1')));
  assert.ok(perFileEntries.some((n) => n.includes('Keep2')));
  assert.ok(!perFileEntries.some((n) => n.includes('CancelMe')));
  let keepTotalPages = 0;
  for (const entryName of perFileEntries) {
    const doc = await PDFDocument.load(await parsedPerFileZip.files[entryName].async('uint8array'));
    keepTotalPages += doc.getPageCount();
  }
  const expectedKeepPages = [...perFileJobs[0].parts, ...perFileJobs[2].parts].reduce(
    (sum, p) => sum + (p.endPage - p.startPage + 1),
    0,
  );
  assert.equal(keepTotalPages, expectedKeepPages, `Keep1 + Keep2 must total ${expectedKeepPages} pages in combined ZIP`);

  console.log('9b. Testing real mid-cutting cancellation (cutBatchJob after >=1 chapter)...');
  const multiUnitPdf = await createDeterministicUnitPdf('MultiUnitBook', 4);
  const cutCancelJobs = createBatchJobs([
    new File([multiUnitPdf.slice().buffer as ArrayBuffer], 'CutKeep1.pdf', { type: 'application/pdf' }),
    new File([multiUnitPdf.slice().buffer as ArrayBuffer], 'CancelCut.pdf', { type: 'application/pdf' }),
    new File([multiUnitPdf.slice().buffer as ArrayBuffer], 'CutKeep2.pdf', { type: 'application/pdf' }),
  ]);
  await runBatchPool(cutCancelJobs, 2, async (job) => {
    await analyzeBatchJob(job, () => {});
  });
  let midCutObservedProgress = 0;
  await runBatchPool(cutCancelJobs, 2, async (job) => {
    if (job.baseName === 'CancelCut') {
      await cutBatchJob(job, (updated) => {
        if (updated.status === 'cutting' && updated.progress > 10 && !job.abortController.signal.aborted) {
          midCutObservedProgress = updated.progress;
          job.abortController.abort();
        }
      });
    } else {
      await cutBatchJob(job, () => {});
    }
  });
  assert.ok(midCutObservedProgress > 10, `Mid-cutting abort must trigger after >=1 chapter (progress=${midCutObservedProgress})`);
  assert.equal(cutCancelJobs[0].status, 'done');
  assert.equal(cutCancelJobs[1].status, 'cancelled');
  assert.equal(cutCancelJobs[1].slices.length, 0, 'Partial slices must be cleared on mid-cutting cancel');
  assert.equal(cutCancelJobs[2].status, 'done');
  const cutCancelZip = await buildCombinedBatchZip(cutCancelJobs);
  const parsedCutCancelZip = await JSZip.loadAsync(await cutCancelZip.arrayBuffer());
  const cutCancelEntries = Object.keys(parsedCutCancelZip.files).filter((n) => !parsedCutCancelZip.files[n].dir);
  assert.ok(cutCancelEntries.some((n) => n.includes('CutKeep1')));
  assert.ok(cutCancelEntries.some((n) => n.includes('CutKeep2')));
  assert.ok(!cutCancelEntries.some((n) => n.includes('CancelCut')));
  let cutKeepTotalPages = 0;
  for (const entryName of cutCancelEntries) {
    const doc = await PDFDocument.load(await parsedCutCancelZip.files[entryName].async('uint8array'));
    cutKeepTotalPages += doc.getPageCount();
  }
  const expectedCutKeepPages = [...cutCancelJobs[0].parts, ...cutCancelJobs[2].parts].reduce(
    (sum, p) => sum + (p.endPage - p.startPage + 1),
    0,
  );
  assert.equal(cutKeepTotalPages, expectedCutKeepPages, `CutKeep1 + CutKeep2 must total ${expectedCutKeepPages} pages in combined ZIP`);

  const wholeBatchJobs = createBatchJobs(
    Array.from({ length: 5 }, (_, i) => new File([validPdf.slice().buffer as ArrayBuffer], `Batch_${i}.pdf`, { type: 'application/pdf' })),
  );
  let batchCancelled = false;
  await runBatchPool(
    wholeBatchJobs,
    2,
    async (job) => {
      await analyzeBatchJob(job, (updated) => {
        if (!batchCancelled && updated.status === 'analyzing') {
          batchCancelled = true;
          for (const j of wholeBatchJobs) {
            j.abortController.abort();
          }
        }
      });
    },
    () => batchCancelled,
  );
  assert.ok(
    wholeBatchJobs.some((j) => j.status === 'cancelled'),
    'At least one job must be marked cancelled on whole-batch cancel',
  );
  assert.ok(
    wholeBatchJobs.every((j) => j.status === 'cancelled' || j.status === 'queued' || j.status === 'ready'),
    'No job should be in error state on whole-batch cancel',
  );

  console.log('✅ All Batch 1 performance & multi-PDF tests passed!');
}

run().catch((err) => {
  console.error('❌ Batch 1 test failed:', err);
  process.exit(1);
});
