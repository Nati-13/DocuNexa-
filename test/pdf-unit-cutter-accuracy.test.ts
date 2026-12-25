import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { detectDocumentUnits } from '@/lib/detector';
import { executeCutPlan } from '@/lib/cutter';
type PageTextData = Parameters<typeof detectDocumentUnits>[0][number];

function makePage(pageNumber: number, lines: string[]): PageTextData {
  return {
    pageNumber,
    lines,
    rawText: lines.join('\n'),
    hasSubstantialText: true,
  };
}

async function run() {
  console.log('1. Testing TOC with >=2 agreeing physical-page offsets (+2)...');
  const validOffsetPages: PageTextData[] = [
    makePage(1, ['Cover Page']),
    makePage(2, ['Table of Contents', 'Unit 1: Motion .......... 1', 'Unit 2: Forces .......... 3', 'Unit 3: Energy .......... 5']),
    makePage(3, ['Unit 1: Motion', 'Body text of unit 1.']),
    makePage(4, ['More motion examples.']),
    makePage(5, ['Unit 2: Forces', 'Body text of unit 2.']),
    makePage(6, ['More force examples.']),
    makePage(7, ['Unit 3: Energy', 'Body text of unit 3.']),
    makePage(8, ['End of unit 3.']),
  ];
  const validRes = detectDocumentUnits(validOffsetPages, 8, 'physics.pdf');
  assert.equal(validRes.isUncertain, false, '2+ agreeing offsets must be confident');
  assert.equal(validRes.parts.length, 3);
  assert.deepEqual(
    validRes.parts.map((p) => [p.startPage, p.endPage]),
    [
      [3, 4],
      [5, 6],
      [7, 8],
    ],
  );

  console.log('2. Testing TOC with only 1 matching physical heading -> must mark uncertain...');
  const oneMatchPages: PageTextData[] = [
    makePage(1, ['Cover']),
    makePage(2, ['Table of Contents', 'Unit 1: Motion .......... 1', 'Unit 2: Forces .......... 3', 'Unit 3: Energy .......... 5']),
    makePage(3, ['Unit 1: Motion', 'Only unit 1 heading appears physically.']),
    makePage(4, ['Page 4']),
    makePage(5, ['Page 5']),
    makePage(6, ['Page 6']),
  ];
  const oneMatchRes = detectDocumentUnits(oneMatchPages, 6, 'one-match.pdf');
  assert.equal(oneMatchRes.isUncertain, true, '1-match TOC offset must be marked uncertain');

  console.log('3. Testing conflicting TOC offsets -> must mark uncertain...');
  const conflictPages: PageTextData[] = [
    makePage(1, ['Table of Contents', 'Unit 1: Alpha .......... 1', 'Unit 2: Beta .......... 3']),
    makePage(2, ['Unit 1: Alpha', 'Offset +1']),
    makePage(3, ['Filler']),
    makePage(4, ['Filler']),
    makePage(5, ['Unit 2: Beta', 'Offset +2']),
    makePage(6, ['End']),
  ];
  const conflictRes = detectDocumentUnits(conflictPages, 6, 'conflict.pdf');
  assert.equal(conflictRes.isUncertain, true, 'Conflicting TOC offsets must be marked uncertain');

  console.log('4. Testing real PDF cut page counts match detected physical ranges...');
  const srcDoc = await PDFDocument.create();
  const font = await srcDoc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= 6; i++) {
    const p = srcDoc.addPage([400, 400]);
    p.drawText(`Page ${i}`, { x: 50, y: 300, size: 14, font });
  }
  const srcBytes = await srcDoc.save();
  const slices = await executeCutPlan(
    srcBytes.slice().buffer as ArrayBuffer,
    [
      { id: 'u1', title: 'Unit 1', filename: 'unit_1.pdf', startPage: 1, endPage: 2, confidence: 'High', source: 'heading' },
      { id: 'u2', title: 'Unit 2', filename: 'unit_2.pdf', startPage: 3, endPage: 6, confidence: 'High', source: 'heading' },
    ],
    () => {},
    () => false,
    { isUncertain: false, isConfirmed: true },
  );
  assert.equal(slices.length, 2);
  const d1 = await PDFDocument.load(slices[0].bytes!);
  const d2 = await PDFDocument.load(slices[1].bytes!);
  assert.equal(d1.getPageCount(), 2);
  assert.equal(d2.getPageCount(), 4);

  console.log('✅ All PDF Unit Cutter accuracy tests passed!');
}

run().catch((err) => {
  console.error('❌ Unit Cutter accuracy test failed:', err);
  process.exit(1);
});
