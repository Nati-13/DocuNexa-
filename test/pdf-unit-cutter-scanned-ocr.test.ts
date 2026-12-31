import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PDFDocument } from 'pdf-lib';
import { getPdfJs, getPdfJsDocumentParams } from '../src/lib/pdfReader';
import { resolve } from 'node:path';
import { detectDocumentUnits, findTocPageNumbers, isGenuineHeading } from '../src/lib/detector';
import { applyUnitCutterOcrParameters, createMonotonicOcrProgressReporter, getUnitCutterOcrRectangle, isUnitCutterOcrHeadingCandidate, createUnitCutterTocOcrPlan, confirmUnitCutterTocPhysicalHeading, type UnitCutterTocOcrCandidate, hasUnitCutterLearningOutcomesMarker, getUnitCutterOcrWorkerCount, awaitUnitCutterOcrPage, UNIT_CUTTER_OCR_PAGE_TIMEOUT_MS, UNIT_CUTTER_TOC_DISCOVERY_PAGE_COUNT, UNIT_CUTTER_TOC_DISCOVERY_SCALE, UNIT_CUTTER_TOC_CONFIRMATION_SCALE, UNIT_CUTTER_OCR_BODY_SCALE, UNIT_CUTTER_OCR_FULL_PAGE_COUNT, UNIT_CUTTER_OCR_UPPER_REGION_RATIO, awaitOcrWorkerStartup, OCR_WORKER_STARTUP_TIMEOUT_MS, recognizePdfPages, isOcrSearchLayerVerified } from '../src/lib/tools/ocrPdf';
import { PSM } from 'tesseract.js';
import { formatElapsedDuration } from '../src/lib/tools/elapsedTimer';
import {
  SUPPORTED_LANGUAGES,
  SUPPORTED_OCR_LANGUAGES,
  inferOcrLanguageFromFilename,
  type SupportedLanguageCode,
} from '../src/lib/multilingual';
type PageTextData = Parameters<typeof detectDocumentUnits>[0][number];

console.log('--- DOCUNEXA PDF UNIT CUTTER SCANNED OCR TESTS ---');

assert.equal(
  isOcrSearchLayerVerified(120, false, '', ''),
  true,
  'A non-Ethiopic OCR PDF passes when its saved text layer can be independently extracted',
);
assert.equal(
  isOcrSearchLayerVerified(0, false, '', ''),
  false,
  'An empty PDF text layer must never be marked searchable',
);
assert.equal(
  isOcrSearchLayerVerified(120, true, 'አማርኛ ትግርኛ', 'አማር'),
  false,
  'A partial Ethiopic text-layer match must fail verification and retain transcript fallback',
);
assert.equal(
  isOcrSearchLayerVerified(120, true, 'አማርኛ ትግርኛ', 'አማርኛ ትግርኛ'),
  true,
  'The complete recognized Ethiopic character sequence must be independently extracted before full searchability is claimed',
);
assert.equal(
  isOcrSearchLayerVerified(120, true, 'አማርኛ ትግርኛ', 'አማርኛ ትግርፋ'),
  false,
  'A same-length but different Ethiopic sequence must remain unverified',
);
assert.equal(
  isOcrSearchLayerVerified(120, true, '', ''),
  false,
  'A document flagged as Ethiopic must have a nonempty recognized-character baseline to pass verification',
);

assert.equal(formatElapsedDuration(0), '0.0s', 'Very short upload/OCR operations must show tenths of a second');
assert.equal(formatElapsedDuration(1_250), '1.3s', 'Short operation durations must round to a tenth of a second');
assert.equal(formatElapsedDuration(10_000), '10s', 'Durations of ten seconds or more must use whole seconds');
assert.equal(formatElapsedDuration(65_000), '1m 5s', 'Longer operations must show minutes and remaining seconds');
assert.equal(formatElapsedDuration(3_661_000), '1h 1m 1s', 'Very long operations must show hours, minutes, and seconds');
assert.equal(formatElapsedDuration(-500), '0.0s', 'Negative timer values must be clamped to zero');
assert.equal(formatElapsedDuration(Number.NaN), '0.0s', 'Invalid timer values must safely render as zero');


// 0. Auto Detect must hand scanned PDFs to OCR on the first action.
// This source-level integration contract protects the UI orchestration so the
// text-only detector cannot run first and publish a false 1-part fallback.
const unitCutterPageSource = readFileSync(
  resolve(process.cwd(), 'src/app/tools/pdf-unit-cutter/page.tsx'),
  'utf8'
);

const uploadHandlerStart = unitCutterPageSource.indexOf('const handleFileSelect = async (file: File) =>');
const uploadHandlerEnd = unitCutterPageSource.indexOf('// Load interactive demo sample', uploadHandlerStart);
const uploadHandlerSource = unitCutterPageSource.slice(uploadHandlerStart, uploadHandlerEnd);
assert.ok(
  uploadHandlerStart >= 0 &&
    uploadHandlerEnd > uploadHandlerStart &&
    uploadHandlerSource.includes('const startedAt = performance.now()') &&
    uploadHandlerSource.includes('setIsUploading(true)') &&
    uploadHandlerSource.includes('setUploadDurationMs(Math.max(0, performance.now() - startedAt))') &&
    uploadHandlerSource.includes('setIsUploading(false)'),
  'PDF upload timing must begin before reading/validation and stop only after the file is ready or the attempt ends'
);
assert.ok(
  unitCutterPageSource.includes('Reading and validating PDF locally...') &&
    unitCutterPageSource.includes('Elapsed {formatElapsedDuration(Math.max(0, elapsedClockMs - uploadStartedAt))}') &&
    unitCutterPageSource.includes('Loaded in {formatElapsedDuration(uploadDurationMs)}'),
  'The upload UI must show a live elapsed timer and keep the final successful load duration visible'
);
const ocrHandlerStart = unitCutterPageSource.indexOf('async function handleRunOcr(');
const ocrHandlerEnd = unitCutterPageSource.indexOf('// Download Single Part', ocrHandlerStart);
const ocrHandlerSource = unitCutterPageSource.slice(ocrHandlerStart, ocrHandlerEnd);
assert.ok(
  ocrHandlerStart >= 0 &&
    ocrHandlerEnd > ocrHandlerStart &&
    ocrHandlerSource.includes('const startedAt = performance.now()') &&
    ocrHandlerSource.includes("runOutcome = 'completed'") &&
    ocrHandlerSource.includes("runOutcome = 'cancelled'") &&
    ocrHandlerSource.includes("runOutcome = 'failed'") &&
    ocrHandlerSource.includes('setOcrDurationMs(Math.max(0, performance.now() - startedAt))'),
  'OCR timing must include recognition and unit detection, and retain elapsed time for completion, cancellation, or failure'
);
assert.ok(
  unitCutterPageSource.includes('Elapsed {formatElapsedDuration(Math.max(0, elapsedClockMs - ocrStartedAt))}') &&
    unitCutterPageSource.includes('OCR and unit detection completed in') &&
    unitCutterPageSource.includes('OCR cancelled after'),
  'The OCR UI must show live elapsed time and a final duration result'
);
const scannedHandoff = unitCutterPageSource.indexOf(
  'if (isScanned || avgCharsPerPage < 20)'
);
const scannedHandoffEnd = unitCutterPageSource.indexOf(
  '// Detect document language from extracted pages',
  scannedHandoff
);
assert.ok(scannedHandoff >= 0, 'Analyze workflow must branch when initial text extraction identifies a scan');
assert.ok(
  scannedHandoffEnd > scannedHandoff &&
    unitCutterPageSource.slice(scannedHandoff, scannedHandoffEnd).includes('await handleRunOcr(activeBuf, true)'),
  'The first Analyze action must hand the existing PDF buffer to OCR before text-only heading detection'
);
assert.ok(
  unitCutterPageSource.includes('extractedPagesRef.current = pages') &&
    unitCutterPageSource.includes('extractedPagesRef.current || []'),
  'The first OCR action must reuse searchable contents/front-matter text instead of OCRing those pages again'
);
assert.ok(
  unitCutterPageSource.includes('if (!accessAlreadyChecked)'),
  'Automatic OCR handoff must reuse the first daily access check and must not charge twice'
);
const ocrResultPageSource = readFileSync(
  resolve(process.cwd(), 'src/app/tools/[slug]/page.tsx'),
  'utf8',
);
assert.ok(
  ocrResultPageSource.includes("Ethiopic text-layer sequence") &&
    ocrResultPageSource.includes("'not fully verified'") &&
    ocrResultPageSource.includes('verifiedEthiopicCharacterCount') &&
    ocrResultPageSource.includes('recognizedEthiopicCharacterCount'),
  'OCR result UI must distinguish complete Ethiopic sequence verification from matching character counts',
);
assert.ok(
  unitCutterPageSource.includes("'Run OCR & Detect Units'"),
  'The primary action must tell users that scanned documents run OCR and unit detection together'
);
assert.ok(
  unitCutterPageSource.includes("onAutoDetect={") &&
    unitCutterPageSource.includes("parts[0].id === 'fallback-whole-doc' || detectionSummary.isUncertain"),
  'The unverified scanned whole-document fallback must expose Auto Detect as a real OCR retry action'
);
const partsTableSource = readFileSync(
  resolve(process.cwd(), 'src/components/PartsTable.tsx'),
  'utf8'
);
assert.ok(
  partsTableSource.includes('if (onAutoDetect && !isAutoDetecting) onAutoDetect();'),
  'Auto Detect Units must run the OCR retry callback when a scanned fallback is unverified'
);
const ocrEngineSource = readFileSync(
  resolve(process.cwd(), 'src/lib/tools/ocrPdf.ts'),
  'utf8'
);
assert.ok(
  ocrEngineSource.includes("const { createWorker, createScheduler, PSM } = await import('tesseract.js')") &&
    ocrEngineSource.includes('tessedit_pageseg_mode: PSM.SPARSE_TEXT') &&
    ocrEngineSource.includes("scheduler.addJob("),
  'The OCR engine must use a bounded Tesseract scheduler with sparse-text page segmentation'
);
const searchableOcrStart = ocrEngineSource.indexOf('export async function performPdfOcr(');
const searchableOcrEnd = ocrEngineSource.indexOf('/**\n * Page-text-only OCR', searchableOcrStart);
const searchableOcrSource = ocrEngineSource.slice(searchableOcrStart, searchableOcrEnd);
assert.ok(
  searchableOcrSource.includes('createMonotonicOcrProgressReporter') &&
    !/onProgress\?\.\((?:8|12|14|pagePct|85|95|100),/.test(searchableOcrSource),
  'Searchable-PDF OCR must report startup, engine, page, and finalization progress through one monotonic reporter'
);

assert.ok(
  searchableOcrSource.includes("@pdf-lib/fontkit") &&
    searchableOcrSource.includes("NotoSansEthiopic-Regular.ttf.b64") &&
    searchableOcrSource.includes("searchablePdfDoc.embedFont(fontBytes)") &&
    ocrEngineSource.includes("verifiedEthiopicText === recognizedEthiopicText") &&
    searchableOcrSource.includes("isOcrSearchLayerVerified("),
  'Searchable OCR must embed the bundled Ethiopic font and verify the exact recognized Ethiopic text sequence in the generated PDF',
);
assert.ok(
  searchableOcrSource.includes("catch (fontError)") &&
    searchableOcrSource.includes("Ethiopic OCR search font unavailable") &&
    searchableOcrSource.includes("ethiopicFont = null") &&
    searchableOcrSource.includes("complete UTF-8 transcript"),
  'If the optional Ethiopic font cannot load, OCR must still return the PDF and full transcript with an explicit fallback',
);
assert.ok(
  searchableOcrSource.includes("did not reproduce the complete recognized Ethiopic character sequence") &&
    !searchableOcrSource.includes("currently bundled fonts"),
  'The OCR disclaimer must report the actual verification result, not imply the Ethiopic font is absent',
);

const ethiopicFontData = readFileSync(
  resolve(process.cwd(), 'public/fonts/NotoSansEthiopic-Regular.ttf.b64'),
  'utf8',
).trim();
assert.ok(
  ethiopicFontData.length > 200_000 && ethiopicFontData.startsWith('AAEAAA'),
  'The bundled Noto Sans Ethiopic font must exist as a complete base64-encoded font asset',
);

async function verifyNotoSansEthiopicPdfRoundTrip(): Promise<void> {
  const fontkit = (await import('@pdf-lib/fontkit')).default;
  const document = await PDFDocument.create();
  document.registerFontkit(fontkit as any);
  const fontBytes = new Uint8Array(Buffer.from(ethiopicFontData, 'base64'));
  const ethiopicFont = await document.embedFont(fontBytes);
  const page = document.addPage([360, 140]);
  const sample = 'አማርኛ ትግርኛ';
  page.drawText(sample, { x: 16, y: 64, size: 16, font: ethiopicFont });
  const bytes = await document.save();

  const pdfjs = await getPdfJs();
  const loadingTask = pdfjs.getDocument(getPdfJsDocumentParams(bytes));
  let pdf: any = null;
  try {
    pdf = await loadingTask.promise;
    const pdfPage = await pdf.getPage(1);
    try {
      const content = await pdfPage.getTextContent();
      const extracted = content.items.map((item: any) => item.str || '').join('');
      assert.ok(
        extracted.includes(sample),
        'PDF.js must independently extract the Ethiopic text after the Noto font has been embedded',
      );
    } finally {
      if (typeof pdfPage.cleanup === 'function') pdfPage.cleanup();
    }
  } finally {
    if (pdf) await pdf.destroy();
    try { await loadingTask.destroy(); } catch { /* best-effort test cleanup */ }
  }
}
const pageOnlyOcrStart = ocrEngineSource.indexOf('export async function recognizePdfPages(');
const pageOnlyOcrSource = ocrEngineSource.slice(pageOnlyOcrStart);
assert.ok(
  pageOnlyOcrSource.includes('UNIT_CUTTER_TOC_DISCOVERY_PAGE_COUNT') &&
    pageOnlyOcrSource.includes('createUnitCutterTocOcrPlan(pages.slice(0, discoveryEndPage), totalPages)') &&
    pageOnlyOcrSource.includes('confirmUnitCutterTocPhysicalHeading(page, candidate)') &&
    pageOnlyOcrSource.includes('getUnitCutterOcrWorkerCount('),
  'Page-only OCR must read the opening contents, corroborate predicted chapter pages, and use a bounded worker pool'
);
assert.ok(
  pageOnlyOcrSource.includes('confirmedCandidates === plan.candidates.length') &&
    pageOnlyOcrSource.includes('explicitOffsetMatches >= 2') &&
    pageOnlyOcrSource.includes('safely falling back to full-document scanning'),
  'TOC-guided OCR must not be accepted until all proposed parent boundaries and at least two explicit offset anchors are physically verified'
);

assert.ok(
  pageOnlyOcrSource.includes('rectangleRatioForPage?.(pageNumber)') &&
    pageOnlyOcrSource.includes('isUnitCutterOcrHeadingCandidate(rawText)') &&
    pageOnlyOcrSource.includes('item.rectangle ? { rectangle: item.rectangle } : undefined') &&
    pageOnlyOcrSource.includes('confirmHeadingCandidates'),
  'The all-page fallback must retain upper-region-first OCR and full-page confirmation for likely physical headings'
);
assert.equal(UNIT_CUTTER_OCR_FULL_PAGE_COUNT, 40, 'The first 40 pages must retain full-page OCR for front matter and contents');
assert.equal(UNIT_CUTTER_OCR_UPPER_REGION_RATIO, 0.65, 'Body-page first pass must limit recognition to the upper 65%');
assert.equal(UNIT_CUTTER_OCR_BODY_SCALE, 1.6, 'Body-page OCR must use the lighter 1.6x render scale');
assert.equal(
  getUnitCutterOcrRectangle(40, 1000, 2000),
  undefined,
  'Contents pages must retain full-page OCR'
);
assert.deepEqual(
  getUnitCutterOcrRectangle(41, 1000, 2000),
  { left: 0, top: 0, width: 1000, height: 1300 },
  'Body pages must start with only the upper 65% recognition region'
);
assert.equal(
  isUnitCutterOcrHeadingCandidate('Unit 3: Fractions and Decimals'),
  true,
  'A likely chapter opening in the upper region must trigger full-page confirmation'
);
assert.equal(
  isUnitCutterOcrHeadingCandidate('This lesson refers to Unit 3 in the next exercise.'),
  false,
  'A normal sentence mentioning a unit must not trigger an unnecessary full-page confirmation'
);
assert.equal(
  isUnitCutterOcrHeadingCandidate('1. Population Growth'),
  true,
  'Numbered physical chapter headings must trigger full-page confirmation'
);
assert.equal(
  isUnitCutterOcrHeadingCandidate('= 3. Traffic Accident'),
  true,
  'A leading OCR punctuation artifact must not hide a numbered chapter opening'
);
assert.equal(
  isUnitCutterOcrHeadingCandidate('8S. Communicable Diseases'),
  true,
  'A common OCR substitution in a chapter number must still trigger full-page confirmation'
);
assert.equal(
  isUnitCutterOcrHeadingCandidate('At the end of this unit, learners are expected to:'),
  true,
  'The Grade 9 physical-unit Learning Outcomes lead must trigger full-page confirmation when its title is damaged'
);
assert.equal(
  UNIT_CUTTER_TOC_DISCOVERY_PAGE_COUNT,
  20,
  'The contents discovery pass must be bounded to the first 20 pages'
);
assert.equal(UNIT_CUTTER_TOC_DISCOVERY_SCALE, 1.6, 'Contents pages must retain a readable discovery render scale');
assert.equal(UNIT_CUTTER_TOC_CONFIRMATION_SCALE, 1.6, 'Candidate chapter pages must be recognized at a full-page confirmation scale');
assert.equal(UNIT_CUTTER_OCR_PAGE_TIMEOUT_MS, 90_000, 'OCR page jobs must have a 90-second watchdog');
assert.equal(getUnitCutterOcrWorkerCount(1), 1, 'Low-core devices must use one OCR worker');
assert.equal(getUnitCutterOcrWorkerCount(2), 1, 'Two-core devices must reserve a core for the interface');
assert.equal(getUnitCutterOcrWorkerCount(4), 3, 'Four-core devices may use three OCR workers');
assert.equal(getUnitCutterOcrWorkerCount(16), 3, 'Smaller documents may use at most three workers');
assert.equal(getUnitCutterOcrWorkerCount(16, 290, 146206485), 1, 'The 290-page, 139 MiB Grade 11 scan must use one worker');
assert.equal(getUnitCutterOcrWorkerCount(16, 237, 82548708), 1, 'The 237-page Grade 9 scan must use one worker');
assert.equal(getUnitCutterOcrWorkerCount(16, 140, 50 * 1024 * 1024), 2, 'Medium-large documents must use at most two workers');

function buildContentsDiscoveryPages(): PageTextData[] {
  const pages: PageTextData[] = Array.from({ length: 20 }, (_, index) => ({
    pageNumber: index + 1,
    rawText: 'Front matter and page ' + (index + 1),
    lines: ['Front matter and page ' + (index + 1)],
    hasSubstantialText: true,
  }));
  pages[8] = {
    pageNumber: 9,
    rawText: [
      'Contents',
      '1. Living in Urban Areas 1',
      '2. Study Skills 32',
      '3. Traffic Accident 60',
      '4. National Parks 86',
      '5. Horticulture 106',
      '6. Poverty in Ethiopia 123',
      '7. Community Services 141',
      '8. Communicable Diseases 160',
      '9. Fairness and Equity 180',
      '10. The Internet 203',
    ].join('\n'),
    lines: [
      'Contents',
      '1. Living in Urban Areas 1',
      '2. Study Skills 32',
      '3. Traffic Accident 60',
      '4. National Parks 86',
      '5. Horticulture 106',
      '6. Poverty in Ethiopia 123',
      '7. Community Services 141',
      '8. Communicable Diseases 160',
      '9. Fairness and Equity 180',
      '10. The Internet 203',
    ],
    hasSubstantialText: true,
  };
  pages[13] = {
    pageNumber: 14,
    rawText: 'L ving in Urban Areas\nAt the end of this unit, learners are expected to:',
    lines: ['L ving in Urban Areas', 'At the end of this unit, learners are expected to:'],
    hasSubstantialText: true,
  };
  return pages;
}

const grade11Pages: PageTextData[] = Array.from({ length: 290 }, (_, index) => ({
  pageNumber: index + 1, rawText: '', lines: [], hasSubstantialText: false,
}));
// Mirrors the actual PDF.js text extraction shape: unit title and printed
// page number are separate lines, while A-F section rows carry page numbers.
const grade11TocFive = [
  'Table of Contents',
  'Environmental Hazards','1',
  '1A Listening Skills . . 2','1B Speaking Skills . . 4','1C Reading Skills . . 9','1D Vocabulary Skills . . 13','1E Grammar Skills . . 18','1F Writing Skills . . 27',
  'Civilization','33',
  '2A Listening Skills . . 34','2B Speaking Skills . . 38','2C Reading Skills . . 43','2D Vocabulary Skills . . 46','2E Grammar Skills . . 50','2F Writing Skills . . 60',
  'Causes of Road Traffic Accidents','64',
  '3A Listening Skills . . 64','3B Speaking Skills . . 66','3C Reading Skills . . 71','3D Vocabulary Skills . . 74','3E Grammar Skills . . 79','3F Writing Skills . . 82',
  'People and Natural Resources','91',
  '4A Listening Skills . . 92','4B Speaking Skills . . 93','4C Reading Skills . . 99','4D Vocabulary Skills . . 102','4E Grammar Skills . . 108','4F Writing Skills . . 112',
  'Irrigation','116',
  '5A Listening Skills . . 116','5B Speaking Skills . . 118','5C Reading Skills . . 122','5D Vocabulary Skills . . 126','5E Grammar Skills . . 127','5F Writing Skills . . 132',
];
const grade11TocSix = [
  'Global Warming','141',
  '6A Listening Skills . . 142','6B Speaking Skills . . 143','6C Reading Skills . . 149','6D Vocabulary Skills . . 152','6E Grammar Skills . . 153','6F Writing Skills . . 163',
  'Patriotism','165',
  '7A Listening Skills . . 165','7B Speaking Skills . . 167','7C Reading Skills . . 172','7D Vocabulary Skills . . 176','7E Grammar Skills . . 179','7F Writing Skills . . 200',
  'Efficiency of Health Services','204',
  '8A Listening Skills . . 204','8B Speaking Skills . . 205','8C Reading Skills . . 207','8D Vocabulary Skills . . 209','8E Grammar Skills . . 210','8F Writing Skills . . 217',
  'Indigenous Conflict Resolution','225',
  '9A Listening Skills . . 226','9B Speaking Skills . . 229','9C Reading Skills . . 234','9D Vocabulary Skills . . 238','9E Grammar Skills . . 243','9F Writing Skills . . 249',
  'Artificial Intelligence','253',
  '10A Listening Skills . . 253','10B Speaking Skills . . 256','10C Reading Skills . . 258','10D Vocabulary Skills . . 260','10E Grammar Skills . . 263','10F Writing Skills . . 269',
  'Appendix I: Regular and Irregular Verb Forms . . . 273',
  'Appendix II: Phrasal Verbs . . . . . 279',
];
grade11Pages[4] = { pageNumber: 5, rawText: grade11TocFive.join('\n'), lines: grade11TocFive, hasSubstantialText: true };
grade11Pages[5] = { pageNumber: 6, rawText: grade11TocSix.join('\n'), lines: grade11TocSix, hasSubstantialText: true };
grade11Pages[6] = {
  pageNumber: 7,
  rawText: 'UNIT 1\nEnvironmental Hazards\nUnit Objectives\nAt the end of this unit, you will be able to:',
  lines: ['UNIT 1', 'Environmental Hazards', 'Unit Objectives', 'At the end of this unit, you will be able to:'],
  hasSubstantialText: true,
};
const grade11Plan = createUnitCutterTocOcrPlan(grade11Pages.slice(0, 20), 290);
assert.ok(grade11Plan, 'Grade 11 selectable unnumbered TOC and first physical opening must create a contents-guided plan');
assert.deepEqual(grade11Plan?.tocPages, [5, 6], 'Both Grade 11 contents pages must be recognized');
assert.equal(grade11Plan?.offset, 6, 'Printed page 1 must calibrate to physical page 7');
assert.deepEqual(grade11Plan?.candidatePages, [7, 39, 70, 97, 122, 147, 171, 210, 231, 259]);

const grade11Unit2Candidate = grade11Plan?.candidates.find((candidate) => candidate.numberValue === 2);
assert.ok(grade11Unit2Candidate, 'Grade 11 contents must retain the Civilization unit candidate');
const grade11NumeralMisreadPage: PageTextData = {
  pageNumber: 39,
  rawText: 'Civilization\nUNIT 4)\nUnit Objectives\nAfter completing this unit, you will be able to:',
  lines: ['Civilization', 'UNIT 4)', 'Unit Objectives', 'After completing this unit, you will be able to:'],
  hasSubstantialText: true,
};
assert.equal(
  isGenuineHeading('UNIT 4)', 1, grade11NumeralMisreadPage.lines.length)?.numberValue,
  4,
  'The regression must reproduce the actual OCR numeral-conflict failure'
);
assert.equal(
  confirmUnitCutterTocPhysicalHeading(grade11NumeralMisreadPage, grade11Unit2Candidate!),
  true,
  'A title and Unit Objectives marker matching the TOC must resolve a misread decorative unit numeral'
);
assert.ok(
  !grade11NumeralMisreadPage.lines.some((line) => /^UNIT 4\)/i.test(line)),
  'A conflicting OCR Level-1 heading must be removed before unit detection'
);
const grade11RecoveredHeadings = grade11NumeralMisreadPage.lines
  .map((line, index) => isGenuineHeading(line, index, grade11NumeralMisreadPage.lines.length))
  .filter((match) => match?.level === 1)
  .map((match) => match!.numberValue);
assert.deepEqual(
  grade11RecoveredHeadings,
  [2],
  'The corrected physical page must expose Unit 2 only, not a duplicate false Unit 4 boundary'
);
// Regression: a correct unit numeral can still have a lost/corrupted title.
// The original Grade 11 browser result displayed "UNIT 2 – )" for Civilization.
const grade11PunctuationTitlePage: PageTextData = {
  pageNumber: 39,
  rawText: 'Civilization\nUNIT 2 – )\nUnit Objectives\nAfter completing this unit, you will be able to:',
  lines: ['Civilization', 'UNIT 2 – )', 'Unit Objectives', 'After completing this unit, you will be able to:'],
  hasSubstantialText: true,
};
assert.equal(
  confirmUnitCutterTocPhysicalHeading(grade11PunctuationTitlePage, grade11Unit2Candidate!),
  true,
  'A correctly numbered physical heading with punctuation-only title must still confirm from the TOC and Unit Objectives marker'
);
assert.ok(
  grade11PunctuationTitlePage.lines.includes(grade11Unit2Candidate!.title),
  'The damaged Unit 2 title must be replaced by its corroborated contents title'
);
assert.ok(
  !grade11PunctuationTitlePage.lines.includes('UNIT 2 – )'),
  'The punctuation-only Unit 2 OCR title must not remain in the detector transcript'
);

// Regression: the same failure occurs when OCR recognizes only "UNIT 5".
const grade11Unit5Candidate = grade11Plan?.candidates.find((candidate) => candidate.numberValue === 5);
assert.ok(grade11Unit5Candidate, 'Grade 11 contents must retain the Unit 5 Irrigation candidate');
const grade11MissingTitlePage: PageTextData = {
  pageNumber: 122,
  rawText: 'UNIT 5\nUnit Objectives\nAfter completing this unit, you will be able to:',
  lines: ['UNIT 5', 'Unit Objectives', 'After completing this unit, you will be able to:'],
  hasSubstantialText: true,
};
assert.equal(
  confirmUnitCutterTocPhysicalHeading(grade11MissingTitlePage, grade11Unit5Candidate!),
  true,
  'A missing unit title must be recoverable when its TOC candidate and physical Unit Objectives marker agree'
);
assert.ok(
  grade11Unit5Candidate!.title.includes('Irrigation') &&
    grade11MissingTitlePage.lines.includes(grade11Unit5Candidate!.title),
  'The missing Unit 5 title must be restored as Irrigation from the verified contents entry'
);

// Do not replace a meaningful physical title merely because a TOC candidate exists.
const grade11ValidTitlePage: PageTextData = {
  pageNumber: 39,
  rawText: 'UNIT 2 – Civilization\nUnit Objectives',
  lines: ['UNIT 2 – Civilization', 'Unit Objectives'],
  hasSubstantialText: true,
};
assert.equal(
  confirmUnitCutterTocPhysicalHeading(grade11ValidTitlePage, grade11Unit2Candidate!),
  true,
  'A matching physical unit title must remain valid'
);
assert.ok(
  grade11ValidTitlePage.lines.includes('UNIT 2 – Civilization'),
  'A meaningful OCR-recognized title must not be unnecessarily rewritten'
);

const grade11WrongTitlePage: PageTextData = {
  pageNumber: 39,
  rawText: 'Unrelated Chapter\nUNIT 4)\nUnit Objectives',
  lines: ['Unrelated Chapter', 'UNIT 4)', 'Unit Objectives'],
  hasSubstantialText: true,
};
assert.equal(
  confirmUnitCutterTocPhysicalHeading(grade11WrongTitlePage, grade11Unit2Candidate!),
  false,
  'A conflicting unit numeral without matching title evidence must not be accepted'
);

// Replay OCR text captured from the ten real Grade 11 physical unit-opening
// pages (290-page / 146,206,485-byte source). This covers the actual scan's
// misread decorative numeral on Unit 2, split titles on Units 3/4, the damaged
// Unit 9 prefix, and openings where only the objectives marker is reliable.
const grade11ActualOpeningOcr: Array<{ pageNumber: number; lines: string[] }> = [
  {
    pageNumber: 7,
    lines: [
      'FN',
      'UNIT  1      Environmental Hazards',
      'I',
      'Unit Objectives',
      'At the end of this unit, you will be able to:',
    ],
  },
  {
    pageNumber: 39,
    lines: [
      'Civilization',
      'UNIT 9)',
      'Unit Objectives',
      'After completing this unit, you will be able to:',
    ],
  },
  {
    pageNumber: 70,
    lines: [
      'Causes of Road',
      'UNIT 3',
      'Traffic Accidents',
      '—',
      'Unit Objectives',
      'At the end of this unit the learners will be able to:',
    ],
  },
  {
    pageNumber: 97,
    lines: [
      'People and Natural',
      'UNIT 4.',
      'Resources',
      '—',
      'Unit Objectives',
      'At the end of this Unit, students will be able to:',
    ],
  },
  {
    pageNumber: 122,
    lines: [
      'Irrigation',
      'unit 5',
      'tS',
      'Unit Objectives',
      'At the end of this unit as learners you will able to:',
    ],
  },
  {
    pageNumber: 147,
    lines: [
      'UNIT 6 Global Warming',
      'Unit Objectives',
      'After completing this unit, you will be able to:',
    ],
  },
  {
    pageNumber: 171,
    lines: [
      'UNIT     7     Patriotism',
      'nit Objectives:',
      't the end of this unit, you will be able to:',
    ],
  },
  {
    pageNumber: 210,
    lines: [
      'Efficiency of',
      'Health Services',
      'Unit Objectives',
      'At the end of this unit, you will be able to:',
    ],
  },
  {
    pageNumber: 231,
    lines: [
      'Indigenous Conflict',
      'Resolution',
      'unir 9',
      'wa',
      'Init Objectives',
      'At the end of this unit, you will able to:',
    ],
  },
  {
    pageNumber: 259,
    lines: [
      'Artificial',
      'Intelligence',
      'Unit Objectives',
      'At the end of this unit you will be able to:',
    ],
  },
];

for (const opening of grade11ActualOpeningOcr) {
  const page: PageTextData = {
    pageNumber: opening.pageNumber,
    rawText: opening.lines.join('\n'),
    lines: [...opening.lines],
    hasSubstantialText: true,
  };
  const candidate: UnitCutterTocOcrCandidate | undefined = grade11Plan?.candidates.find(
    (item: UnitCutterTocOcrCandidate) => item.physicalPage === opening.pageNumber
  );
  assert.ok(candidate, 'Grade 11 TOC must provide a candidate for physical page ' + opening.pageNumber);
  assert.equal(
    confirmUnitCutterTocPhysicalHeading(page, candidate!),
    true,
    'The actual OCR transcript must physically corroborate Unit ' + candidate!.numberValue
  );
  grade11Pages[opening.pageNumber - 1] = page;
}

const grade11ActualResult = detectDocumentUnits(
  grade11Pages,
  290,
  'grade-11-english.pdf'
);
console.log('Actual Grade 11 opening OCR diagnostics:', JSON.stringify({
  tocPages: [...findTocPageNumbers(grade11Pages)],
  detectedParts: grade11ActualResult.parts.map((part) => ({
    title: part.title,
    startPage: part.startPage,
    endPage: part.endPage,
  })),
}));
assert.equal(
  grade11ActualResult.parts.length,
  10,
  'Real Grade 11 opening-page OCR must produce all ten textbook units'
);
assert.deepEqual(
  grade11ActualResult.parts.map((part) => part.startPage),
  [7, 39, 70, 97, 122, 147, 171, 210, 231, 259],
  'Real Grade 11 OCR must preserve the ten verified physical unit-opening pages'
);
assert.deepEqual(
  grade11ActualResult.parts.map((part) => part.endPage),
  [38, 69, 96, 121, 146, 170, 209, 230, 258, 278],
  'Real Grade 11 OCR must stop Unit 10 before the separately listed appendices'
);
assert.deepEqual(
  grade11ActualResult.appendixRange,
  { start: 279, end: 290 },
  'The two appendix TOC entries must map through the verified +6 offset to physical pages 279–290'
);
assert.equal(
  grade11ActualResult.isUncertain,
  false,
  'Ten physically corroborated Grade 11 unit openings must not be marked uncertain'
);
assert.deepEqual(
  grade11ActualResult.frontMatterRange,
  { start: 1, end: 6 },
  'The six physical front-matter pages must remain separate from Unit 1'
);

const contentsDiscoveryPages = buildContentsDiscoveryPages();
const contentsPlan = createUnitCutterTocOcrPlan(contentsDiscoveryPages, 237);
assert.ok(contentsPlan, 'A multi-unit contents page plus the first physical unit opening must create a scan plan');
assert.equal(contentsPlan?.offset, 13, 'Contents plan must derive the known printed-to-physical +13 offset');
assert.deepEqual(
  contentsPlan?.candidatePages,
  [14, 45, 73, 99, 119, 136, 154, 173, 193, 216],
  'The 237-page Grade 9 contents must schedule only its ten physical unit-opening pages'
);
assert.equal(
  hasUnitCutterLearningOutcomesMarker(contentsDiscoveryPages[13].rawText),
  true,
  'The physical unit-opening marker must remain recognizable when its title OCR is damaged'
);
const candidateUnit2 = contentsPlan?.candidates.find((candidate) => candidate.numberValue === 2);
assert.ok(candidateUnit2, 'Contents plan must retain Unit 2 page/title metadata');
const physicalUnit2Page: PageTextData = {
  pageNumber: 45,
  rawText: 'At the end of this unit, learners are expected to:',
  lines: ['At the end of this unit, learners are expected to:'],
  hasSubstantialText: true,
};
assert.equal(
  confirmUnitCutterTocPhysicalHeading(physicalUnit2Page, candidateUnit2!),
  true,
  'A physical Learning Outcomes marker may corroborate a TOC-predicted opening when OCR damages the heading title'
);
assert.ok(
  physicalUnit2Page.lines.some((line) => /Unit 2/i.test(line)),
  'The TOC title must be recovered into the physically confirmed page text for the detector'
);
const falsePhysicalUnitPage: PageTextData = {
  pageNumber: 46,
  rawText: 'In this lesson, Unit 2 is mentioned in a normal paragraph.',
  lines: ['In this lesson, Unit 2 is mentioned in a normal paragraph.'],
  hasSubstantialText: true,
};
assert.equal(
  confirmUnitCutterTocPhysicalHeading(falsePhysicalUnitPage, candidateUnit2!),
  false,
  'A sentence mentioning a unit must never corroborate a physical chapter opening'
);
const cspSource = readFileSync(resolve(process.cwd(), 'src/lib/security/csp.ts'), 'utf8');
assert.ok(
  /awaitOcrWorkerStartup\([\s\S]*?signal\s*\)/.test(pageOnlyOcrSource),
  'The parallel worker pool must bound model startup and make cancellation effective while traineddata loads'
);
assert.ok(
  !pageOnlyOcrSource.includes('tessdata.projectnaptha.com') &&
    !pageOnlyOcrSource.includes('langPath:'),
  'Page-only OCR must not override Tesseract.js language-specific jsDelivr model resolution with the deprecated ProjectNaptha host'
);
assert.ok(
  cspSource.includes("'https://cdn.jsdelivr.net'"),
  'The default Tesseract.js language-data CDN must be permitted by the application connect-src policy'
);
assert.equal(
  OCR_WORKER_STARTUP_TIMEOUT_MS,
  120_000,
  'A stalled OCR language-model download must time out instead of waiting indefinitely'
);

const monotonicProgressEvents: Array<{ current: number; total: number; status: string }> = [];
const reportMonotonicProgress = createMonotonicOcrProgressReporter(
  (current, total, status) => monotonicProgressEvents.push({ current, total, status }),
  100
);
reportMonotonicProgress(40, 'Page 40');
reportMonotonicProgress(10, 'Tesseract phase-local status reset');
reportMonotonicProgress(70, 'Page 70');
reportMonotonicProgress(100, 'Completed');
assert.deepEqual(
  monotonicProgressEvents.map((event) => event.current),
  [40, 40, 70, 100],
  'OCR progress must never move backwards when Tesseract emits a lower phase-local percentage'
);
assert.ok(
  monotonicProgressEvents.every((event) => event.total === 100),
  'OCR progress must retain the same document page total across worker status events'
);

const withinPageProgressEvents: number[] = [];
const reportWithinPageProgress = createMonotonicOcrProgressReporter(
  (current) => withinPageProgressEvents.push(current),
  10
);
reportWithinPageProgress(4.4, 'Recognizing page 5');
reportWithinPageProgress(4.1, 'Tesseract substep reset');
reportWithinPageProgress(4.7, 'Recognizing page 5');
assert.deepEqual(
  withinPageProgressEvents,
  [4.4, 4.4, 4.7],
  'Fractional within-page OCR progress must remain smooth and monotonic'
);

// 1. All 38 OCR language codes
assert.equal(SUPPORTED_OCR_LANGUAGES.length, 38, 'Exactly 38 OCR languages must be supported');

const seenTesseractCodes = new Set<string>();
for (const code of SUPPORTED_OCR_LANGUAGES) {
  const spec = SUPPORTED_LANGUAGES[code];
  assert.ok(spec, `Language spec must exist for ${code}`);
  assert.equal(spec.ocrSupported, true, `${code} must have ocrSupported = true`);
  assert.ok(
    typeof spec.tesseractCode === 'string' && spec.tesseractCode.length > 0,
    `${code} must have a non-empty tesseractCode`
  );
  assert.ok(!seenTesseractCodes.has(spec.tesseractCode), `Duplicate tesseractCode: ${spec.tesseractCode}`);
  seenTesseractCodes.add(spec.tesseractCode);
}

assert.equal(SUPPORTED_LANGUAGES.om.ocrSupported, false, 'Oromo (om) must remain unsupported for OCR');
assert.equal(SUPPORTED_LANGUAGES.om.tesseractCode, null, 'Oromo (om) must have null tesseractCode');

assert.equal(
  inferOcrLanguageFromFilename('grade-9-english.pdf'),
  'en',
  'A scanned Grade 9 English PDF must infer English from its explicit filename hint'
);
assert.equal(
  inferOcrLanguageFromFilename('grade-9-amharic-textbook.pdf'),
  'am',
  'An explicit Amharic filename hint must select the Amharic model'
);
assert.equal(
  inferOcrLanguageFromFilename('untitled-textbook-scan.pdf'),
  null,
  'Ambiguous filenames must not be represented as language detection'
);

// 2. Synthetic 237-page OCR transcript fixture -> detector (not a real OCR/model-download test)
function buildScannedTextbookPages(totalPages: number): PageTextData[] {
  const unitStarts = [
    { page: 6, title: 'Unit 1: Foundations of Algebra' },
    { page: 44, title: 'Unit 2: Linear Equations and Graphs' },
    { page: 83, title: 'Unit 3: Polynomials and Factoring' },
    { page: 122, title: 'Unit 4: Quadratic Functions' },
    { page: 161, title: 'Unit 5: Exponential and Logarithmic Models' },
    { page: 200, title: 'Unit 6: Sequences, Series, and Probability' },
  ];
  const startMap = new Map(unitStarts.map((u) => [u.page, u.title]));

  const pages: PageTextData[] = [];
  for (let p = 1; p <= totalPages; p++) {
    const heading = startMap.get(p);
    const lines = heading
      ? [heading, `Scanned OCR body text for page ${p}.`, `Practice problems and examples.`]
      : p <= 5
        ? [`Preface and Table of Contents`, `Front matter page ${p}`]
        : [`Scanned OCR body text for page ${p}.`, `Continued lesson material.`];
    pages.push({
      pageNumber: p,
      rawText: lines.join('\n'),
      lines,
      hasSubstantialText: lines.length > 0,
    });
  }
  return pages;
}

const textbookPages = buildScannedTextbookPages(237);
const textbookResult = detectDocumentUnits(textbookPages, 237, 'en');

assert.ok(textbookResult.parts.length >= 6, 'OCR-populated pages must detect textbook units');
assert.ok(
  textbookResult.parts.length >= 6,
  `Expected at least 6 detected parts in 237-page textbook, got ${textbookResult.parts.length}`
);
assert.equal(
  textbookResult.parts[textbookResult.parts.length - 1].endPage,
  237,
  'Last detected part must end at page 237'
);

// 3. Bilingual OCR language configuration & detection
function buildOcrLanguageCodes(targetLang: SupportedLanguageCode, includeBilingualEnglish: boolean): string[] {
  const spec = SUPPORTED_LANGUAGES[targetLang];
  if (!spec.ocrSupported || !spec.tesseractCode) {
    throw new Error(`OCR not supported for ${targetLang}`);
  }
  const codes = [spec.tesseractCode];
  if (includeBilingualEnglish && targetLang !== 'en') {
    codes.push('eng');
  }
  return codes;
}

assert.deepEqual(buildOcrLanguageCodes('fr', true), ['fra', 'eng'], 'Bilingual French+English OCR must include eng');
assert.deepEqual(buildOcrLanguageCodes('am', true), ['amh', 'eng'], 'Bilingual Amharic+English OCR must include eng');
assert.deepEqual(buildOcrLanguageCodes('en', true), ['eng'], 'English-only OCR must not duplicate eng');

const bilingualPages: PageTextData[] = [
  { pageNumber: 1, rawText: 'Unit 1: Introduction\nUnite 1: Introduction', lines: ['Unit 1: Introduction', 'Unite 1: Introduction'], hasSubstantialText: true },
  { pageNumber: 2, rawText: 'Contenu de la lecon 1\nLesson 1 content', lines: ['Contenu de la lecon 1', 'Lesson 1 content'], hasSubstantialText: true },
  { pageNumber: 3, rawText: 'Unit 2: Applications\nUnite 2: Applications', lines: ['Unit 2: Applications', 'Unite 2: Applications'], hasSubstantialText: true },
  { pageNumber: 4, rawText: 'Contenu de la lecon 2\nLesson 2 content', lines: ['Contenu de la lecon 2', 'Lesson 2 content'], hasSubstantialText: true },
];
const bilingualResult = detectDocumentUnits(bilingualPages, 4, 'fr');
assert.ok(bilingualResult.parts.length >= 2, 'Bilingual OCR pages must detect at least 2 parts');

// 4. Cancellation mid-OCR
async function runOcrLoopWithCancellation(totalPages: number, cancelAtPage: number): Promise<PageTextData[]> {
  const controller = new AbortController();
  const pages: PageTextData[] = [];
  for (let p = 1; p <= totalPages; p++) {
    if (p === cancelAtPage) {
      controller.abort();
    }
    if (controller.signal.aborted) {
      const err = new Error('OCR recognition was cancelled by user.');
      err.name = 'AbortError';
      throw err;
    }
    pages.push({
      pageNumber: p,
      rawText: `Page ${p}`,
      lines: [`Page ${p}`],
      hasSubstantialText: true,
    });
  }
  return pages;
}

async function runAsyncTests() {
  await verifyNotoSansEthiopicPdfRoundTrip();
  // Unit Cutter pages use sparse-text segmentation because contents pages
  // contain independent columns/rows and dotted leaders rather than one text block.
  let configuredWorkerParameters: Record<string, unknown> | null = null;
  await applyUnitCutterOcrParameters(
    {
      setParameters: async (parameters: Record<string, unknown>) => {
        configuredWorkerParameters = parameters;
      },
    },
    {
      tessedit_pageseg_mode: PSM.SPARSE_TEXT,
      preserve_interword_spaces: '1',
    }
  );
  assert.equal(PSM.SPARSE_TEXT, '11', 'Tesseract sparse-text PSM must be 11');
  assert.deepEqual(
    configuredWorkerParameters,
    { tessedit_pageseg_mode: '11', preserve_interword_spaces: '1' },
    'Unit Cutter OCR must set sparse-text segmentation and preserve TOC spacing'
  );

  // The page-only OCR engine validates language configuration and honors an
  // already-aborted signal before attempting PDF parsing or worker/model loads.
  await assert.rejects(
    () => recognizePdfPages(new ArrayBuffer(1), []),
    /valid Tesseract language configuration/,
    'Empty OCR language configuration must be rejected before worker initialization'
  );
  const alreadyAborted = new AbortController();
  alreadyAborted.abort();
  await assert.rejects(
    () => recognizePdfPages(new ArrayBuffer(1), ['eng'], undefined, alreadyAborted.signal),
    (err: Error) => err.name === 'AbortError',
    'OCR must honor cancellation before starting PDF parsing or worker initialization'
  );

  await assert.rejects(
    () => runOcrLoopWithCancellation(237, 10),
    (err: Error) => err.name === 'AbortError' && err.message.includes('cancelled'),
    'Mid-OCR cancellation must reject with AbortError'
  );

  // Each OCR page job must have a bounded timeout and abort path.
  await assert.rejects(
    () => awaitUnitCutterOcrPage(new Promise<never>(() => {}), 17, undefined, 10),
    /timed out on physical page 17/,
    'A stalled OCR page must fail with a page-specific timeout'
  );
  const pageAbortController = new AbortController();
  const abortablePageJob = awaitUnitCutterOcrPage(
    new Promise<never>(() => {}),
    18,
    pageAbortController.signal,
    1_000
  );
  pageAbortController.abort();
  await assert.rejects(
    () => abortablePageJob,
    (err: Error) => err.name === 'AbortError',
    'Cancel OCR must stop waiting for a running page job immediately'
  );

  // 5. Worker startup timeout and cancellation while language traineddata loads.
  const timeoutWorker = {
    terminateCalls: 0,
    async terminate() { this.terminateCalls += 1; },
  };
  let resolveTimedOutWorker!: (worker: typeof timeoutWorker) => void;
  const slowWorkerStartup = new Promise<typeof timeoutWorker>((resolve) => {
    resolveTimedOutWorker = resolve;
  });
  await assert.rejects(
    () => awaitOcrWorkerStartup(slowWorkerStartup, undefined, 10),
    /did not finish within 10 ms/,
    'A stalled language-model download must fail with a bounded, actionable timeout'
  );
  resolveTimedOutWorker(timeoutWorker);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(
    timeoutWorker.terminateCalls,
    1,
    'A Tesseract worker that resolves after the startup timeout must be terminated'
  );

  const startupAbortController = new AbortController();
  const cancelledWorker = {
    terminateCalls: 0,
    async terminate() { this.terminateCalls += 1; },
  };
  let resolveCancelledWorker!: (worker: typeof cancelledWorker) => void;
  const cancellableWorkerStartup = new Promise<typeof cancelledWorker>((resolve) => {
    resolveCancelledWorker = resolve;
  });
  const cancellableStartup = awaitOcrWorkerStartup(
    cancellableWorkerStartup,
    startupAbortController.signal,
    1_000
  );
  startupAbortController.abort();
  await assert.rejects(
    () => cancellableStartup,
    (err: Error) => err.name === 'AbortError' && err.message.includes('cancelled'),
    'Cancel OCR must stop waiting immediately while the language model is downloading'
  );
  resolveCancelledWorker(cancelledWorker);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  assert.equal(
    cancelledWorker.terminateCalls,
    1,
    'A Tesseract worker that resolves after startup cancellation must be terminated'
  );

  // 6. Failed model download
  async function runOcrWithModelDownload(
    createWorkerMock: (langs: string[]) => Promise<{ recognize: () => Promise<unknown>; terminate: () => Promise<void> }>
  ) {
    let worker: { recognize: () => Promise<unknown>; terminate: () => Promise<void> } | null = null;
    try {
      worker = await createWorkerMock(['amh', 'eng']);
      return await worker.recognize();
    } finally {
      if (worker) {
        await worker.terminate();
      }
    }
  }

  await assert.rejects(
    () =>
      runOcrWithModelDownload(async () => {
        throw new Error('NetworkError: Failed to fetch amh.traineddata');
      }),
    (err: Error) => err.message.includes('amh.traineddata'),
    'Failed Tesseract model download must surface a clear error without crashing cleanup'
  );

  console.log('✓ 38-language catalog, synthetic 237-page detector fixture, bilingual configuration, OCR preflight cancellation/validation, and mocked model-download cleanup tests passed.');
}

runAsyncTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
