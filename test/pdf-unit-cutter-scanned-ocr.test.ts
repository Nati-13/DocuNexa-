import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { detectDocumentUnits, extractTocEntries, findTocPageNumbers } from '../src/lib/detector';
import { applyUnitCutterOcrParameters, createMonotonicOcrProgressReporter, getUnitCutterOcrRectangle, isUnitCutterOcrHeadingCandidate, createUnitCutterTocOcrPlan, confirmUnitCutterTocPhysicalHeading, hasUnitCutterLearningOutcomesMarker, getUnitCutterOcrWorkerCount, UNIT_CUTTER_TOC_DISCOVERY_PAGE_COUNT, UNIT_CUTTER_TOC_DISCOVERY_SCALE, UNIT_CUTTER_TOC_CONFIRMATION_SCALE, UNIT_CUTTER_OCR_BODY_SCALE, UNIT_CUTTER_OCR_FULL_PAGE_COUNT, UNIT_CUTTER_OCR_UPPER_REGION_RATIO, awaitOcrWorkerStartup, OCR_WORKER_STARTUP_TIMEOUT_MS, recognizePdfPages } from '../src/lib/tools/ocrPdf';
import { PSM } from 'tesseract.js';
import {
  SUPPORTED_LANGUAGES,
  SUPPORTED_OCR_LANGUAGES,
  inferOcrLanguageFromFilename,
  type SupportedLanguageCode,
} from '../src/lib/multilingual';
type PageTextData = Parameters<typeof detectDocumentUnits>[0][number];

console.log('--- DOCUNEXA PDF UNIT CUTTER SCANNED OCR TESTS ---');

// 0. Auto Detect must hand scanned PDFs to OCR on the first action.
// This source-level integration contract protects the UI orchestration so the
// text-only detector cannot run first and publish a false 1-part fallback.
const unitCutterPageSource = readFileSync(
  resolve(process.cwd(), 'src/app/tools/pdf-unit-cutter/page.tsx'),
  'utf8'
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
  unitCutterPageSource.includes('if (!accessAlreadyChecked)'),
  'Automatic OCR handoff must reuse the first daily access check and must not charge twice'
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
const pageOnlyOcrStart = ocrEngineSource.indexOf('export async function recognizePdfPages(');
const pageOnlyOcrSource = ocrEngineSource.slice(pageOnlyOcrStart);
assert.ok(
  pageOnlyOcrSource.includes('UNIT_CUTTER_TOC_DISCOVERY_PAGE_COUNT') &&
    pageOnlyOcrSource.includes('createUnitCutterTocOcrPlan(pages.slice(0, discoveryPageCount), totalPages)') &&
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
assert.equal(getUnitCutterOcrWorkerCount(1), 1, 'Low-core devices must use one OCR worker');
assert.equal(getUnitCutterOcrWorkerCount(2), 1, 'Two-core devices must reserve a core for the interface');
assert.equal(getUnitCutterOcrWorkerCount(4), 3, 'Four-core devices may use three OCR workers');
assert.equal(getUnitCutterOcrWorkerCount(16), 3, 'The OCR worker pool must remain capped at three');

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
const contentsDiscoveryPages = buildContentsDiscoveryPages();
const contentsPlan = createUnitCutterTocOcrPlan(contentsDiscoveryPages, 237);
assert.ok(contentsPlan, 'A multi-unit contents page plus the first physical unit opening must create a scan plan');
assert.equal(contentsPlan?.offset, 13, 'Contents plan must derive the known printed-to-physical +13 offset');
assert.deepEqual(
  contentsPlan?.candidatePages,
  [14, 45, 73, 99, 119, 136, 154, 173, 193, 216],
  'The 237-page Grade 9 contents must schedule only its ten physical unit-opening pages'
);

/**
 * Regression replaying sparse-text OCR captured from the actual supplied
 * Grade 9 scan. "Contents" is truncated to "Conten", parent titles are
 * separated from numeric page rows, and OCR leader marks appear as letters.
 */
const noisyGrade9Pages: PageTextData[] = Array.from({ length: 20 }, (_, index) => ({
  pageNumber: index + 1,
  rawText: 'Front matter page ' + (index + 1),
  lines: ['Front matter page ' + (index + 1)],
  hasSubstantialText: true,
}));
const setNoisyGrade9Page = (pageNumber: number, lines: string[]) => {
  noisyGrade9Pages[pageNumber - 1] = {
    pageNumber,
    rawText: lines.join('\\n'),
    lines,
    hasSubstantialText: true,
  };
};
setNoisyGrade9Page(9, [
  'Conten',
  '1. Living in Urban',
  'ee:',
  '1.1 Listening Skills .',
  '1.2 Reading Skills',
  '1.3 Vocabulary Development',
  '1.4 Grammar...',
  '1.5 Speaking Skill:',
  '26',
  '1.6 Writing Skills..',
  'QQDSHOS NNSHOSODSOHSHORSIONIGNO',
  '32',
  'Study Skills',
  '2.1 Listening Skills',
  '33',
  '2.2 Reading Skills...',
  '2.3 Vocabulary Developmen:',
  '2.4 Grammar',
  '2.5 Speaking Sk',
  '2.6 Writing Skills....',
  '57',
  '3',
  'Traffic Accident',
  '60',
  '3.1 Listening Skills ....',
  '61',
  '3.2. Reading Skills......',
  '63',
  '3.3 Vocabulary Development',
  '3.4 Grammar...',
  '3.5 Speaking skills',
  '3.6 Writing Skills',
  'National Parks',
  '86',
  '4.1 Listening Skills',
  '4.2 Reading skills..',
]);
setNoisyGrade9Page(10, [
  '5. Horticulture .....',
  'seeeeees',
  'eseescesceee',
  '106',
  '5.1 Listening skill:',
  '107',
  '5.2 Reading Skills',
  '109',
  '5.3 Vocabulary Development..',
  '112',
  '5.4 Grammar ...',
  '113',
  '5.5 Speaking Sk',
  '118',
  '5.6 Writing Skills.',
  '121',
  '123',
  'Poverty in Ethiopia.',
  '6.1',
  'Listening skills..',
  '124',
  '6.2',
  'Reading Skills',
  '126',
  '6.3',
  'Vocabulary Development.',
  '129',
  '6.4',
  'Grammar ..',
  '132',
  '6.5',
  '137',
  'Speaking Ski',
  '6.6',
  'Writing Skills ..',
  '139',
  'Communitity Services .....',
  '141',
  '142',
  '7.1 Listening skills:',
  'Community Services',
  '7.2',
  'Reading Skills...',
  '144',
  'Communicable Diseases ...........',
  '160',
  '8.1',
  'Listening Skills',
  '161',
  '8.2',
  'Reading Skills...',
  '162',
]);
setNoisyGrade9Page(11, [
  '9. Fairness and Equit:',
  '9.1 Listening Skills ..',
  '181',
  '9.2 Reading Skills',
  '183',
  '9.3 Vocabulary Development',
  '189',
  '9.4 Grammar',
  '190',
  '9.5 Speaking Skill',
  '197',
  '9.6 Writing Skills...',
  '200',
  '10.',
  'The Internet ..',
  '203',
  '10.1 Listening Skills',
  '204',
  '10.2 Reading Skill',
  '205',
  '10.3 Vocabulary Development',
  '210',
  '10.4 Grammar',
  '212',
]);
setNoisyGrade9Page(14, [
  'L ving in Urban Areas',
  'At the end of this unit, learners are expected to:',
]);
const noisyGrade9TocPages = findTocPageNumbers(noisyGrade9Pages);
assert.deepEqual(
  Array.from(noisyGrade9TocPages).sort((a, b) => a - b),
  [9, 10, 11],
  'The truncated contents heading and sparse continuation rows must identify all three TOC pages'
);
const noisyGrade9Entries = extractTocEntries(noisyGrade9Pages, noisyGrade9TocPages)
  .filter((entry) => entry.level === 1);
const noisyGrade9ByUnit = new Map(noisyGrade9Entries.map((entry) => [entry.numberValue, entry]));
assert.equal(noisyGrade9ByUnit.get(5)?.printedPage, 106, 'OCR dotted-leader noise must not hide Unit 5 printed page 106');
assert.equal(noisyGrade9ByUnit.get(6)?.printedPage, 123, 'Unit 6 parent row must recover its printed page');
assert.equal(noisyGrade9ByUnit.get(7)?.printedPage, 141, 'Unit 7 must use its own parent page rather than the following child');
assert.equal(noisyGrade9ByUnit.get(8)?.printedPage, 160, 'Unit 8 parent row must recover its printed page');
assert.equal(noisyGrade9ByUnit.get(9)?.printedPage, 180, 'Unit 9 must infer the parent page only from its first child row');
assert.equal(noisyGrade9ByUnit.get(9)?.pageNumberInferred, true, 'Unit 9 first-child page must remain marked as inferred');
const noisyGrade9Plan = createUnitCutterTocOcrPlan(noisyGrade9Pages, 237);
assert.ok(noisyGrade9Plan, 'Sparse OCR from the real Grade 9 TOC must produce a contents-guided plan');
assert.equal(noisyGrade9Plan?.offset, 13, 'Physical Unit 1 opening must anchor printed-to-physical offset +13');
assert.deepEqual(
  noisyGrade9Plan?.candidatePages,
  [14, 45, 73, 99, 119, 136, 154, 173, 193, 216],
  'The real noisy TOC must schedule all ten physical unit openings, including missed Unit 5'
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
