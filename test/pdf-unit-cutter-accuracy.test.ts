import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { detectDocumentUnits, extractTocEntries, findTocPageNumbers } from '@/lib/detector';
import { executeCutPlan } from '@/lib/cutter';
import { createUnitCutterTocOcrPlan } from '@/lib/tools/ocrPdf';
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

  console.log('5. Testing scanned Grade 9 English textbook TOC + printed-page offset (+13)...');
  const grade9Pages: PageTextData[] = Array.from({ length: 237 }, (_, index) =>
    makePage(index + 1, [`Scanned textbook page ${index + 1}`])
  );

  grade9Pages[8] = makePage(9, [
    'Contents',
    // Sparse-text Tesseract output from the supplied scan: headings, child
    // rows and printed page numbers are frequently emitted as separate lines.
    '1. Living in Urban',
    '1.1 Listening Skills .',
    '2',
    '1.2 Reading Skills',
    '4',
    '1.3 Vocabulary Development',
    '8',
    '1.4 Grammar',
    '11',
    '1.5 Speaking Skills',
    '26',
    '1.6 Writing Skills',
    '30',
    '32',
    'Study Skills',
    '2.1 Listening Skills',
    '33',
    '2.2 Reading Skills',
    '34',
    '2.3 Vocabulary Development',
    '39',
    '2.4 Grammar',
    '41',
    '2.5 Speaking Skills',
    '53',
    '2.6 Writing Skills',
    '57',
    '3',
    'Traffic Accident',
    '60',
    '3.1 Listening Skills',
    '61',
    '3.2 Reading Skills',
    '63',
    'National Parks',
    '86',
    '4.1 Listening Skills',
    '87',
    '4.2 Reading Skills',
    '88',
  ]);
  grade9Pages[9] = makePage(10, [
    '5. Horticulture .................. 106',
    '5.1 Listening skills',
    '107',
    '5.2 Reading Skills',
    '109',
    // On this scan the parent printed page may precede the title line.
    '123',
    'Poverty in Ethiopia.',
    '6.1 Listening skills',
    '124',
    '6.2 Reading Skills',
    '126',
    // OCR loses the leading unit number on these two parent rows.
    'Communitity Services .............. 141',
    '7.1 Listening skills',
    '142',
    '7.2 Reading Skills',
    '144',
    'Communicable Diseases ........... 160',
    '8.1 Listening Skills',
    '161',
    '8.2 Reading Skills',
    '162',
  ]);
  grade9Pages[10] = makePage(11, [
    '9. Fairness and Equit:',
    '9.1 Listening Skills',
    '181',
    '9.2 Reading Skills',
    '183',
    // Tesseract separates the tenth unit number, title and printed page.
    '10.',
    'The Internet ..',
    '203',
    '10.1 Listening Skills',
    '204',
    '10.2 Reading Skills',
    '205',
  ]);

  // These selected opening-page strings intentionally preserve OCR artifacts
  // observed when the actual PDF was rendered and recognized locally.
  const grade9OpeningPages: Array<[number, string]> = [
    [14, '1, Living in Urban Areas'],
    [45, '5 2, Study Skills'],
    [73, '~v, Traffic Accident'],
    [99, '= 4, National Parks'],
    [119, '5 0, Horticulture'],
    [136, 'VU, overty in Ethiopia'],
    [154, 'Communitity services'],
    [173, 'COMMUNICADIE LSeases'],
    [193, 'Faimess and Equity'],
    [216, '5 1U, The Internet'],
  ];
  for (const [physicalPage, recognizedTitle] of grade9OpeningPages) {
    grade9Pages[physicalPage - 1] = makePage(physicalPage, [
      recognizedTitle,
      'Learning Outcomes',
      'At the end of this unit, learners are expected to:',
    ]);
  }

  const grade9Result = detectDocumentUnits(grade9Pages, 237, 'grade-9-english.pdf');
  console.log('Grade 9 OCR TOC diagnostics:', JSON.stringify({
    tocPages: [...findTocPageNumbers(grade9Pages)],
    parentEntries: extractTocEntries(grade9Pages).filter((entry) => entry.level === 1).map((entry) => ({
      number: entry.numberValue,
      title: entry.title,
      printedPage: entry.printedPage,
      inferred: Boolean(entry.pageNumberInferred),
    })),
    detectedParts: grade9Result.parts.map((part) => ({
      title: part.title,
      startPage: part.startPage,
      endPage: part.endPage,
    })),
  }));
  assert.equal(grade9Result.parts.length, 10, 'The Grade 9 scan must produce all 10 textbook units');
  assert.deepEqual(
    grade9Result.parts.map((part) => part.startPage),
    [14, 45, 73, 99, 119, 136, 154, 173, 193, 216],
    'Scanned TOC printed pages must calibrate to the verified physical unit-opening pages'
  );
  assert.deepEqual(
    grade9Result.parts.map((part) => part.endPage),
    [44, 72, 98, 118, 135, 153, 172, 192, 215, 237],
    'Each Grade 9 unit must end immediately before the next physical unit opening'
  );
  assert.equal(grade9Result.isUncertain, false, 'Nine independent printed-page matches must validate the +13 offset');
  assert.deepEqual(grade9Result.frontMatterRange, { start: 1, end: 13 });

  console.log('6. Replaying the verbatim Tesseract 5.5 sparse-text OCR lines from the actual Grade 9 contents pages...');
  const realGrade9Pages: PageTextData[] = Array.from({ length: 237 }, (_, index) =>
    makePage(index + 1, [`Scanned textbook page ${index + 1}`])
  );
  const actualTesseractOcr: Record<number, string[]> = {
    9: [
      'Contents',
      '1. Living in Urban Areas',
      'eocccccccccccccccccs',
      '1.1 Listening Skills',
      'ee ecccccccccccccccccccecceccccccccscccccccccceccees',
      '1.2 Reading Skills',
      'eeccccccccccccccccccccccecceccecccccescescesoees',
      '1.3 Vocabulary Development.',
      '1.4 Grammar',
      'ce ececccccccccccecceccecceccecceccecceccecceceecceccecceccees',
      '11',
      '1.5 Speaking Skills',
      'eee ccccccccccccccccccccecceccecceccecceccecceccees',
      '26',
      '1.6 Writing Skills.',
      '30',
      '32',
      '2. Study Skills ....',
      '2.1 Listening Skills',
      'Porrererrerrirrertierertirterterrerrerrrrrerrnny',
      '33',
      '2.2 Reading Skills',
      'Perrererrerr err rrr rrrerrrrrrrrrrrerrerrrrrrrrrrreyy',
      '34',
      'ererrrerrerrertrrrerrrrrerrnny',
      '39',
      '2.3. Vocabulary Development',
      '2.4 Grammar',
      'deececcccccccccccccccccccccccccccceccccccccecccccees',
      '41',
      '2.5 Speaking Skills',
      'le eeccccccccccccccccccccccccccccccccccccccccccees',
      '53',
      'dec cccccccccc ccc ccc cece cece cccccccccccccccccceccees',
      '57',
      '2.6 Writing Skills',
      '3. Traffic Accident',
      'ee coccccccccccccccccocs',
      '60',
      '3.1 Listening Skills',
      'eee cecccccccccccccccccecccccecsecsccsccseesceees',
      '61',
      '3.2 Reading Skills',
      'eecceccccccceccees,',
      '63',
      '3.3. Vocabulary Development',
      'eeececcccccccccccccccccccccccccsccees',
      '66',
      '3.4 Grammar',
      'ee ececcccccccscceccecceccsecsccecescescescessesceseeees',
      '67',
      '3.5 Speaking skills ..',
      '80',
      '3.6 Writing Skills',
      'cece ccc cccccccccccccccccceceececcsecsceseesecscoses',
      '82',
      '4. National Parks',
      'Pe ccccccccccccccccccccccccs',
      '86',
      '4.1 Listening Skills',
      'sec ccccccccccccccccccccccccccccccccccccccceccees',
      '87',
      'de ccccccccccccccecccccccccccccccccecccccescecceccees',
      '88',
      '4.2 Reading skills',
      '4.3 Vocabulary Development',
      'eee cccccccccccccccccccccccccccces',
      '95',
      '4.4 GramMiMal: .........ccccsssssseececcececssssssssecceceeseeseses 97',
      'oe cccccccccccccccccccccccccccccccccccccccccccoces',
      '102',
      '4.5 Speaking Skills',
      '4.6 Writing Skills',
      'de cccccccccccccccccccccccccccccccccccccccccccccces',
      '103',
    ],
    10: [
      '5. Horticulture ..................ceccececeeee 106',
      '107',
      '5.1 Listening skills',
      '5.2 Reading Skills',
      '109',
      '5.3. Vocabulary Development',
      '112',
      '5.4 Grammar .',
      '113',
      '118',
      '5.5 Speaking Skills',
      '5.6 Writing Skills',
      '121',
      '6.',
      'Poverty in Ethiopia... ................ 123',
      '6.1',
      'Listening skills..',
      '-124',
      '6.2',
      'eeecccccccccccccccccccccccccccccccsscsccssees',
      '126',
      'Reading Skills',
      '6.3',
      'Vocabulary Development',
      'cecccccccccccccccccccccccscces,',
      '129',
      '6.4',
      'Grammar',
      'eee cccccccccccccscccccccccceccccccccesceccssosces',
      '132',
      '6.5',
      'Speaking Skills',
      '-137',
      '6.6',
      'Writing Skills',
      'eeee:',
      'eeececccccccccccccccccccccccccccsoes:',
      '139',
      '7. Communitity Services .............. 141',
      '7.1 Listening skills',
      'Community Services',
      'deeceeee',
      '142',
      '7.2 Reading Skills',
      '144',
      '146',
      '7.3 Vocabulary Development',
      '7.4 Grammar',
      'deecccccccccccccccccccccccccccccccccccccccccccccceccs',
      '148',
      '7.5 Speaking Skills',
      'eee cccccccccccc ccc ccc ccc cccccccccccccccccecce',
      '155',
      '7.6 Writing Skills...',
      '. 156',
      '8. Communicable Diseases ........... 160',
      '8.1 Listening Skills',
      'eeccccccccccccccccccccccccccccccccccccccccc',
      '161',
      '8.2 Reading Skills',
      'eeecccccccccccccccccccccccsccsccsccsscsscees:',
      '162',
      '8.3 Vocabulary Development...',
      '- 166',
      '8.4 Grammar',
      'de ececccccecceccecceccsececceccsccsccees',
      '168',
      '8.5 Speaking Skills',
      'oe ee eccecceccecceccccecees',
      '176',
      '8.6 Writing Skills',
      'decccccccccccccccccccccccccccccccccccccccccccccces',
      '179',
    ],
    11: [
      '9. Fairness and Equity ................. 180',
      '181',
      '9.1 Listening Skills',
      '9.2 Reading Skills',
      '183',
      '9.3. Vocabulary Development',
      '189',
      '9.4 Grammar',
      'deccccccccccccccccccccccccccccccccccccccccccccccccccccs',
      '190',
      '9.5 Speaking Skills',
      'eeeccccccccccccccccccccccscccccccceccescees',
      '197',
      '9.6 Writing Skills',
      'eeeccccccccccccccccccccccccccsccccccccccccccc',
      '200',
      '10.',
      'The Internet',
      '203',
      '10.1 Listening Skills',
      'deccccccccccccccccccccscescccccscesccsoes.',
      '204',
      'de cccccccccccccccc ccc ccccccccccccccccccccccccecee',
      '205',
      '10.2 Reading Skills',
      '10.3 Vocabulary Development',
      'eee cccccccccccccccccccccccceee',
      '210',
      '10.4 Grammar',
      'deecccccecccccccccccceccecceccescssoesoes.',
      '212',
      'Peeereereerrrrrrrrrrrrrrrrrrrrrrrrrrrrrerty',
      '217',
      '10.5 Speaking Activity.',
      '10.6 Writing Activity',
      'Porerrirrirrirrirrirrnrtirrirrrrrrrrnnny',
      '219',
    ],
  };
  for (const [physicalPage, lines] of Object.entries(actualTesseractOcr)) {
    realGrade9Pages[Number(physicalPage) - 1] = makePage(Number(physicalPage), lines);
  }
  const actualTocPages = findTocPageNumbers(realGrade9Pages);
  assert.deepEqual([...actualTocPages].sort((a, b) => a - b), [9, 10, 11], 'All three actual OCR contents pages, including pages without a repeated Contents heading, must be retained');
  const realParentEntries = extractTocEntries(realGrade9Pages)
    .filter((entry) => entry.level === 1)
    .sort((left, right) => left.numberValue - right.numberValue);
  assert.deepEqual(realParentEntries.map((entry) => entry.numberValue), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 'Actual sparse OCR must recover all ten parent TOC rows across the three pages');
  assert.equal(realParentEntries[0].printedPage, undefined, 'Unit 1 printed page must remain unknown rather than being guessed');
  assert.deepEqual(realParentEntries.slice(1).map((entry) => entry.printedPage), [32, 60, 86, 106, 123, 141, 160, 180, 203], 'Recovered parent start pages must come from the correct parent row or first child subsection');
  assert.deepEqual(realParentEntries.slice(1, 4).map((entry) => entry.pageNumberInferred), [true, true, true], 'Units 2–4 must infer their parent print page from the first child row, never the preceding unit last-page number');
  assert.deepEqual(
    realParentEntries.filter((entry) => [1, 2, 3, 4, 9].includes(entry.numberValue)).map((entry) => entry.title),
    ['Unit 1 – Living in Urban Areas', 'Unit 2 – Study Skills', 'Unit 3 – Traffic Accident', 'Unit 4 – National Parks', 'Unit 9 – Fairness and Equity'],
    'OCR dotted-leader artifacts must be removed without truncating real title characters'
  );
  assert.ok(realParentEntries.every((entry) => !/(?:ccc{3,}|eoccccc|Porrererr|ceccecece)/i.test(entry.title)), 'Dotted-leader OCR artifacts must not remain in part titles');

  const realOpeningOcr: Array<[number, string]> = [
    [14, 'L, Living in Urban Areas'],
    [45, '), Study Skills'],
    [73, '4, Traffic Accident'],
    [99, '4 National Parks'],
    [119, 'o) Horticulture'],
    [136, '6 Poverty in Ethiopia'],
    [154, '/, Communitity Services'],
    [173, '5 Communicable Diseases'],
    [193, '9 Faimmess and Equity'],
    [216, '() The Internet'],
  ];
  for (const [physicalPage, recognizedTitle] of realOpeningOcr) {
    realGrade9Pages[physicalPage - 1] = makePage(physicalPage, [
      recognizedTitle,
      'Learning Outcomes',
      'At the end of this unit, learners are expected to:',
    ]);
  }
  const realParentEntriesAfterOpeningPages = extractTocEntries(realGrade9Pages).filter((entry) => entry.level === 1);
  const recoveredUnitOne = realParentEntriesAfterOpeningPages.find((entry) => entry.numberValue === 1);
  assert.ok(recoveredUnitOne, 'OCR must preserve Unit 1 from its parent title and child rows when its printed page number is missing');
  assert.equal(recoveredUnitOne.printedPage, undefined, 'A missing printed page number must remain unknown');
  assert.equal(recoveredUnitOne.pageNumberInferred, true, 'Title-only TOC evidence must be marked inferred');
  const realGrade9OcrPlan = createUnitCutterTocOcrPlan(realGrade9Pages, 237);
  assert.ok(realGrade9OcrPlan, 'The real scanned Grade 9 TOC and physically marked Unit 1 opening must activate contents-guided OCR');
  assert.equal(realGrade9OcrPlan?.offset, 13, 'The title-only Unit 1 anchor must calibrate the +13 offset provisionally');
  assert.deepEqual(
    realGrade9OcrPlan?.candidatePages,
    [14, 45, 73, 99, 119, 136, 154, 173, 193, 216],
    'Actual Grade 9 OCR must schedule only all ten verified physical unit-opening pages'
  );
  const realGrade9Result = detectDocumentUnits(realGrade9Pages, 237, 'grade-9-english-real-ocr.pdf');
  assert.equal(realGrade9Result.parts.length, 10, 'The actual Grade 9 OCR must produce ten units, not a partial four-unit result');
  assert.deepEqual(
    realGrade9Result.parts.map((part) => [part.startPage, part.endPage]),
    [[14, 44], [45, 72], [73, 98], [99, 118], [119, 135], [136, 153], [154, 172], [173, 192], [193, 215], [216, 237]],
    'OCR captured from the real Grade 9 pages must recover all physical unit boundaries despite the missing Unit 1 TOC page number'
  );
  assert.equal(realGrade9Result.isUncertain, false, 'Nine explicit TOC offsets must corroborate the +13 offset independently of inferred Unit 1');
  assert.deepEqual(realGrade9Result.frontMatterRange, { start: 1, end: 13 });


  console.log('7. Testing Grade 12 Agriculture with 17 graphic-banner unit openings and conflicting printed TOC pagination...');
  const grade12Units = [
    { unit: 1, title: 'Vegetable Crops Production and Management', start: 10, end: 29, printed: 1, section: '1.1.Importance, problems and prospects of vegetable crop production in Ethiopia' },
    { unit: 2, title: 'Fruit Crops Production and Management', start: 30, end: 53, printed: 22, section: '2.1.Definition of some common terms' },
    { unit: 3, title: 'Root and Tuber Crops Production and Management', start: 54, end: 68, printed: 45, section: '3.1. Definition of terms' },
    { unit: 4, title: 'Coffee, Tea And Spices Production and Management', start: 69, end: 102, printed: 62, section: '4.1. History, origin, production status and economic importance' },
    { unit: 5, title: 'Introduction to Plant Biotechnology', start: 103, end: 112, printed: 96, section: '5.1. Introduction to tissue culture', label: 'Section', outcome: 'Learning Outcomes' },
    { unit: 6, title: 'Beef Cattle Production and Management', start: 113, end: 143, printed: 106, section: '6.1. Beef cattle breeds and methods of selection' },
    { unit: 7, title: 'Sheep and Goat Production and Management', start: 144, end: 167, printed: 128, section: '7.1. Sheep and goat breeds and selection' },
    { unit: 8, title: 'Camel Production and Management', start: 168, end: 183, printed: 150, section: '8.1. Camel breeds and selection' },
    { unit: 9, title: 'Poultry Production and Management', start: 184, end: 199, printed: 166, section: '9.1. Poultry breeds, classification and selection' },
    { unit: 10, title: 'Fishery Production and Management', start: 200, end: 218, printed: 182, section: '10.1. Basic terms in aquaculture and farmed fish species in Ethiopia' },
    { unit: 11, title: 'Apiculture', start: 219, end: 234, printed: 201, section: '11.1. Introduction to honey bee management' },
    { unit: 12, title: 'Nursery and Plantation Technology', start: 235, end: 243, printed: 217, section: '12.1.Nursery establishment and management', label: 'Section', outcome: 'Learning Competencies' },
    { unit: 13, title: 'Basics of Agro-Forestry Systems and Practices', start: 244, end: 259, printed: 226, section: '13.1. Definition of agro-forestry, agro forestry systems, practices and technologies' },
    { unit: 14, title: 'Soil and Water Conservation', start: 260, end: 272, printed: 243, section: '14.1. Soil properties' },
    { unit: 15, title: 'Gender and Human Nutrition', start: 273, end: 280, printed: 257, section: '15.1. Basic gender-related terminologies', outcome: 'Learning Competencies' },
    { unit: 16, title: 'Safe Food Production and Postharvest Handling', start: 281, end: 291, printed: 268, section: '16.1. Food safety hazards and health risks' },
    { unit: 17, title: 'Application of Information and Communication Technologies (ICT) in Agriculture', start: 292, end: 302, printed: 281, section: '17.1. Roles of ICT in agriculture', outcome: 'Learning Competencies' },
  ];

  const grade12Pages: PageTextData[] = Array.from({ length: 302 }, (_, index) =>
    makePage(index + 1, ['Agriculture Grade 12', 'Body content for physical page ' + (index + 1)])
  );
  // The original Grade 12 contents pages contain printed page numbers that
  // do not consistently agree with the physical opening pages. They must not
  // override stronger physical opening evidence.
  const tocGroups = [
    grade12Units.slice(0, 4),
    grade12Units.slice(4, 7),
    grade12Units.slice(7, 10),
    grade12Units.slice(10, 15),
    grade12Units.slice(15, 17),
  ];
  tocGroups.forEach((group, index) => {
    grade12Pages[4 + index] = makePage(5 + index, [
      'Agriculture Grade 12',
      'CONTENTS',
      ...group.map((item) => 'Unit ' + item.unit + ' ' + item.title + ' ........ ' + item.printed),
      ...group.map((item) => item.section),
    ]);
  });

  for (const item of grade12Units) {
    const lines = [
      'Agriculture Grade 12',
      ...(item.unit === 16 ? ['Gender and Human Nutrition'] : []),
      String(item.printed),
      ...(item.unit === 17 ? ['Gender and Human Nutrition'] : []),
      item.title,
      ...(
        item.unit === 1
          ? ['Vegetable Crops Production', 'and Management']
          : item.unit === 2
            ? ['Fruit Crops Production and', 'Management']
            : item.unit === 4
              ? ['Coffee, Tea And Spices', 'Production and Management']
              : item.unit === 5
                ? ['Introduction to Plant', 'Biotechnology']
                : item.unit === 16
                  ? ['Safe Food Production and', 'Postharvest Handling']
                  : item.unit === 17
                    ? ['Application of Information and', 'Communication Technologies (ICT)', 'in Agriculture']
                    : []
      ),
      `${item.label || 'Contents'}                 ${item.outcome || 'Learning Outcomes'}`,
      item.section,
      'At the end of this unit, learners will be able to:',
    ];
    grade12Pages[item.start - 1] = makePage(item.start, lines);
  }

  const grade12TocPages = findTocPageNumbers(grade12Pages);
  assert.deepEqual(
    [5, 6, 7, 8, 9].filter((page) => grade12TocPages.has(page)),
    [5, 6, 7, 8, 9],
    'The five actual Contents pages must remain classified as TOC pages'
  );
  assert.ok(
    grade12Units.every((unit) => !grade12TocPages.has(unit.start)),
    'Two-column unit-opening pages with Contents + Learning Outcomes must not be misclassified as TOC pages'
  );

  const grade12Result = detectDocumentUnits(grade12Pages, 302, 'grade-12-agriculture.pdf');
  assert.equal(grade12Result.parts.length, 17, 'Grade 12 must detect all 17 physical textbook units');
  assert.deepEqual(
    grade12Result.parts.map((part) => [part.startPage, part.endPage]),
    grade12Units.map((item) => [item.start, item.end]),
    'Grade 12 physical unit openings must produce exact, contiguous, non-overlapping ranges'
  );
  assert.deepEqual(
    grade12Result.parts.map((part) => part.title.replace(/^Unit \d+ [–-]\s*/, '')),
    grade12Units.map((item) => item.title),
    'Physical opening structure must recover all complete unit titles, including split titles and stale running headers'
  );
  assert.deepEqual(
    grade12Result.frontMatterRange,
    { start: 1, end: 9 },
    'Grade 12 cover, publishing information and contents pages must be kept as front matter'
  );
  assert.equal(grade12Result.isUncertain, false, 'Verified physical opening markers must override conflicting TOC pagination');
  assert.equal(grade12Result.assignedPagesCount, 293, 'All pages from Unit 1 through Unit 17 must be assigned');
  assert.equal(grade12Result.unassignedPagesCount, 9, 'Only the nine recognized front-matter pages may remain outside the unit cuts');

  console.log('✅ All PDF Unit Cutter accuracy tests passed!');
}

run().catch((err) => {
  console.error('❌ Unit Cutter accuracy test failed:', err);
  process.exit(1);
});
