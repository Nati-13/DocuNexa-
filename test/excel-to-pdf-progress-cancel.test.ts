import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { convertExcelToPdf } from '@/lib/tools/officeToPdf';
import { DEFAULT_TOOL_VERSION, getToolVersion } from '@/config/toolVersions';
import { getPublicTools } from '@/config/tools';

async function run() {
  console.log('1. Testing toolVersions.ts...');
  assert.equal(getPublicTools().length, 41, 'Only the validated public catalogue belongs in the public tool count');
  assert.equal(getToolVersion('pdf-unit-cutter'), '2.01.21');
  assert.equal(getToolVersion('excel-to-pdf'), '2.01.02');
  assert.equal(getToolVersion('merge-pdf'), DEFAULT_TOOL_VERSION);

  console.log('2. Testing convertExcelToPdf with progress...');
  const wb = XLSX.utils.book_new();
  const rows = [['Name', 'Score']];
  for (let i = 1; i <= 200; i++) rows.push([`Student ${i}`, String(i * 10)]);
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), 'Scores');
  const xlsxBuf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

  let progressCalls = 0;
  const res = await convertExcelToPdf(xlsxBuf, 'scores', {
    onProgress: () => {
      progressCalls++;
    },
  });
  assert.ok(res.bytes.length > 0 && res.pageCount >= 1);
  assert.equal(Buffer.from(res.bytes.slice(0, 5)).toString('ascii'), '%PDF-');
  assert.ok(progressCalls >= 1, 'onProgress must fire during conversion');

  console.log('3. Testing mid-conversion Excel-to-PDF AbortController cancellation...');
  const largeWb = XLSX.utils.book_new();
  const largeRows = [['ColA', 'ColB', 'ColC']];
  for (let i = 1; i <= 500; i++) largeRows.push([`Row ${i}`, String(i), 'Data']);
  XLSX.utils.book_append_sheet(largeWb, XLSX.utils.aoa_to_sheet(largeRows), 'Large');
  const largeBuf = XLSX.write(largeWb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

  const ac = new AbortController();
  let sawAbortError = false;
  try {
    await convertExcelToPdf(largeBuf, 'large', {
      signal: ac.signal,
      onProgress: (pct) => {
        if (pct > 0) ac.abort();
      },
    });
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      sawAbortError = true;
    } else {
      throw err;
    }
  }
  assert.ok(sawAbortError, 'Mid-conversion cancellation must throw AbortError');
  console.log('✅ All Excel-to-PDF progress & cancellation tests passed!');
}

run().catch((err) => {
  console.error('❌ Excel test failed:', err);
  process.exit(1);
});
