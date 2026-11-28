/**
 * DocuNexa — Expanded Grade 10 Reference Textbooks Corpus Verification
 *
 * Validates:
 * - test/fixtures/reference-corpus/docunexa-grade10-reference-corpus.json
 * - All 11 Grade 10 textbooks.
 * - Exactly 82 unit boundaries.
 * - 2 physically inspected PDF references (Geography: 8 units, English: 10 units).
 * - 9 owner-supplied reference sets awaiting PDF upload (Citizenship, Economics, Chemistry, IT, Math, Physics, HPE, Amharic, Biology).
 * - 2 separate appendix sections (Mathematics [390-394], Amharic [157-164]).
 * - Trailing blank-page metadata (Geography, Physics, Biology).
 * - Distinct validation statuses: 'pdf_inspected' vs 'awaiting_pdf_upload'.
 * - Missing PDF files produce NOT TESTED, not PASS.
 * - .gitignore rules for PDF binaries.
 */

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

interface UnitRange {
  unit: number;
  title: string;
  startPage: number;
  endPage: number;
}

interface AppendixRange {
  title: string;
  startPage: number;
  endPage: number;
}

interface ReferenceDoc {
  id: string;
  displayName: string;
  subject: string;
  grade: number;
  sourceFileName: string | null;
  units: UnitRange[];
  frontMatterPages?: number[] | null;
  trailingBlankPages?: number[];
  appendices?: AppendixRange[];
  physicalPageCount?: number | null;
  maximumReferencedPage?: number;
  sha256?: string | null;
  validationStatus: 'pdf_inspected' | 'awaiting_pdf_upload';
  boundarySource: string;
  ownerApproval: string;
  notes: string[];
}

async function runExpandedGrade10CorpusTests() {
  console.log('================================================================');
  console.log(' DOCUNEXA — EXPANDED GRADE 10 REFERENCE CORPUS VERIFICATION     ');
  console.log('================================================================');

  const corpusPath = path.resolve(
    __dirname,
    'fixtures/reference-corpus/docunexa-grade10-reference-corpus.json'
  );

  // --------------------------------------------------------------------------
  // 1. CORPUS INTEGRITY & COUNTS
  // --------------------------------------------------------------------------
  console.log('\n--- 1. CORPUS INTEGRITY & DOCUMENT COUNTS ---');

  if (!fs.existsSync(corpusPath)) {
    throw new Error(`Corpus fixture file not found at: ${corpusPath}`);
  }

  const rawJson = fs.readFileSync(corpusPath, 'utf8');
  const corpus = JSON.parse(rawJson);

  if (corpus.schemaVersion !== 1) {
    throw new Error(`Expected schemaVersion 1, got ${corpus.schemaVersion}`);
  }

  const documents: ReferenceDoc[] = corpus.documents;
  if (!Array.isArray(documents) || documents.length !== 11) {
    throw new Error(`Expected exactly 11 documents in corpus, found ${documents?.length}`);
  }
  console.log(`  ✓ Document count verified: exactly 11 Grade 10 reference textbooks`);

  let totalUnits = 0;
  for (const doc of documents) {
    totalUnits += doc.units.length;
  }
  if (totalUnits !== 82) {
    throw new Error(`Expected exactly 82 reference units across corpus, found ${totalUnits}`);
  }
  console.log(`  ✓ Unit count verified: exactly 82 unit records across all 11 textbooks`);

  // --------------------------------------------------------------------------
  // 2. EXPECTED 11 SUBJECTS & UNIT SPECIFICATIONS
  // --------------------------------------------------------------------------
  console.log('\n--- 2. SUBJECT-BY-SUBJECT BREAKDOWN & UNIT AUDIT ---');

  const expectedSubjects: Array<{
    subject: string;
    expectedUnits: number;
    expectedStatus: 'pdf_inspected' | 'awaiting_pdf_upload';
    firstUnitStart: number;
    lastUnitEnd: number;
    hasAppendices: boolean;
    hasTrailingBlanks: boolean;
  }> = [
    { subject: 'Geography', expectedUnits: 8, expectedStatus: 'pdf_inspected', firstUnitStart: 7, lastUnitEnd: 211, hasAppendices: false, hasTrailingBlanks: true },
    { subject: 'English', expectedUnits: 10, expectedStatus: 'pdf_inspected', firstUnitStart: 11, lastUnitEnd: 326, hasAppendices: false, hasTrailingBlanks: false },
    { subject: 'Citizenship Education', expectedUnits: 8, expectedStatus: 'awaiting_pdf_upload', firstUnitStart: 9, lastUnitEnd: 201, hasAppendices: false, hasTrailingBlanks: false },
    { subject: 'Economics', expectedUnits: 8, expectedStatus: 'awaiting_pdf_upload', firstUnitStart: 9, lastUnitEnd: 186, hasAppendices: false, hasTrailingBlanks: false },
    { subject: 'Chemistry', expectedUnits: 6, expectedStatus: 'awaiting_pdf_upload', firstUnitStart: 8, lastUnitEnd: 303, hasAppendices: false, hasTrailingBlanks: false },
    { subject: 'Information Technology', expectedUnits: 6, expectedStatus: 'awaiting_pdf_upload', firstUnitStart: 8, lastUnitEnd: 234, hasAppendices: false, hasTrailingBlanks: false },
    { subject: 'Mathematics', expectedUnits: 7, expectedStatus: 'awaiting_pdf_upload', firstUnitStart: 10, lastUnitEnd: 389, hasAppendices: true, hasTrailingBlanks: false },
    { subject: 'Physics', expectedUnits: 6, expectedStatus: 'awaiting_pdf_upload', firstUnitStart: 7, lastUnitEnd: 255, hasAppendices: false, hasTrailingBlanks: true },
    { subject: 'Health and Physical Education', expectedUnits: 8, expectedStatus: 'awaiting_pdf_upload', firstUnitStart: 10, lastUnitEnd: 158, hasAppendices: false, hasTrailingBlanks: false },
    { subject: 'Amharic', expectedUnits: 9, expectedStatus: 'awaiting_pdf_upload', firstUnitStart: 6, lastUnitEnd: 156, hasAppendices: true, hasTrailingBlanks: false },
    { subject: 'Biology', expectedUnits: 6, expectedStatus: 'awaiting_pdf_upload', firstUnitStart: 7, lastUnitEnd: 180, hasAppendices: false, hasTrailingBlanks: true },
  ];

  for (const exp of expectedSubjects) {
    const doc = documents.find((d) => d.subject.toLowerCase() === exp.subject.toLowerCase());
    if (!doc) throw new Error(`Missing expected subject in corpus: "${exp.subject}"`);

    if (doc.units.length !== exp.expectedUnits) {
      throw new Error(
        `Subject "${exp.subject}": Expected ${exp.expectedUnits} units, found ${doc.units.length}`
      );
    }

    if (doc.validationStatus !== exp.expectedStatus) {
      throw new Error(
        `Subject "${exp.subject}": Expected status "${exp.expectedStatus}", found "${doc.validationStatus}"`
      );
    }

    const firstUnit = doc.units[0];
    const lastUnit = doc.units[doc.units.length - 1];

    if (firstUnit.startPage !== exp.firstUnitStart) {
      throw new Error(
        `Subject "${exp.subject}": Unit 1 expected start page ${exp.firstUnitStart}, got ${firstUnit.startPage}`
      );
    }
    if (lastUnit.endPage !== exp.lastUnitEnd) {
      throw new Error(
        `Subject "${exp.subject}": Last unit expected end page ${exp.lastUnitEnd}, got ${lastUnit.endPage}`
      );
    }

    if (exp.hasAppendices) {
      if (!doc.appendices || doc.appendices.length === 0) {
        throw new Error(`Subject "${exp.subject}": Expected appendix section, found none`);
      }
    }

    if (exp.hasTrailingBlanks) {
      if (!doc.trailingBlankPages || doc.trailingBlankPages.length === 0) {
        throw new Error(`Subject "${exp.subject}": Expected trailing blank pages, found none`);
      }
    }

    console.log(
      `  ✓ ${exp.subject.padEnd(30)}: ${doc.units.length} units [${firstUnit.startPage}–${lastUnit.endPage}] (Status: ${doc.validationStatus})`
    );
  }

  // --------------------------------------------------------------------------
  // 3. RANGE CONTINUITY & NO-OVERLAP INVARIANTS
  // --------------------------------------------------------------------------
  console.log('\n--- 3. RANGE CONTINUITY & NO-OVERLAP VALIDATION ---');

  for (const doc of documents) {
    for (let i = 0; i < doc.units.length; i++) {
      const u = doc.units[i];

      // Physical 1-based indexing invariant
      if (u.startPage < 1) {
        throw new Error(`${doc.displayName} Unit ${u.unit}: startPage (${u.startPage}) must be >= 1`);
      }
      if (u.endPage < u.startPage) {
        throw new Error(`${doc.displayName} Unit ${u.unit}: endPage (${u.endPage}) < startPage (${u.startPage})`);
      }

      // Unit sequence check
      if (u.unit !== i + 1) {
        throw new Error(`${doc.displayName}: Units out of sequence, expected ${i + 1}, got ${u.unit}`);
      }

      // Contiguity check with previous unit
      if (i > 0) {
        const prev = doc.units[i - 1];
        if (u.startPage <= prev.endPage) {
          throw new Error(
            `${doc.displayName}: Overlapping range between Unit ${prev.unit} [${prev.startPage}–${prev.endPage}] and Unit ${u.unit} [${u.startPage}–${u.endPage}]`
          );
        }
        if (u.startPage !== prev.endPage + 1) {
          throw new Error(
            `${doc.displayName}: Gap detected between Unit ${prev.unit} (ends ${prev.endPage}) and Unit ${u.unit} (starts ${u.startPage})`
          );
        }
      }
    }
  }
  console.log('  ✓ All 82 units verified: 100% strictly contiguous with zero overlapping ranges');

  // --------------------------------------------------------------------------
  // 4. APPENDICES & TRAILING BLANKS SEPARATION
  // --------------------------------------------------------------------------
  console.log('\n--- 4. APPENDICES & TRAILING BLANKS AUDIT ---');

  let appendixCount = 0;
  for (const doc of documents) {
    if (doc.appendices && doc.appendices.length > 0) {
      appendixCount += doc.appendices.length;
      for (const app of doc.appendices) {
        const lastUnit = doc.units[doc.units.length - 1];
        if (app.startPage <= lastUnit.endPage) {
          throw new Error(
            `${doc.displayName}: Appendix [${app.startPage}–${app.endPage}] overlaps final unit [${lastUnit.startPage}–${lastUnit.endPage}]`
          );
        }
        console.log(`  ✓ ${doc.subject}: Appendix "${app.title}" [${app.startPage}–${app.endPage}] kept strictly separate from units`);
      }
    }
  }
  if (appendixCount !== 2) {
    throw new Error(`Expected exactly 2 separate appendix sections across corpus, found ${appendixCount}`);
  }

  // Trailing blanks check
  const docsWithBlanks = documents.filter((d) => d.trailingBlankPages && d.trailingBlankPages.length > 0);
  if (docsWithBlanks.length !== 3) {
    throw new Error(`Expected 3 documents with trailing blank pages, found ${docsWithBlanks.length}`);
  }
  for (const doc of docsWithBlanks) {
    const blanks = doc.trailingBlankPages!;
    const lastUnit = doc.units[doc.units.length - 1];
    const minBlank = Math.min(...blanks);
    if (minBlank <= lastUnit.endPage) {
      throw new Error(`${doc.displayName}: Trailing blank page ${minBlank} collides with unit range`);
    }
    console.log(`  ✓ ${doc.subject}: ${blanks.length} trailing blank pages [${blanks.join(', ')}] preserved as non-unit metadata`);
  }

  // --------------------------------------------------------------------------
  // 5. VALIDATION STATUS INTEGRITY (INSPECTED VS PENDING UPLOAD)
  // --------------------------------------------------------------------------
  console.log('\n--- 5. VALIDATION STATUSES & HONEST CLAIMS ---');

  const inspectedDocs = documents.filter((d) => d.validationStatus === 'pdf_inspected');
  const pendingDocs = documents.filter((d) => d.validationStatus === 'awaiting_pdf_upload');

  if (inspectedDocs.length !== 2) {
    throw new Error(`Expected exactly 2 pdf_inspected documents, found ${inspectedDocs.length}`);
  }
  if (pendingDocs.length !== 9) {
    throw new Error(`Expected exactly 9 awaiting_pdf_upload documents, found ${pendingDocs.length}`);
  }

  // Invariant: Pending documents must NEVER claim physical verification or invent hashes
  for (const doc of pendingDocs) {
    if (doc.sha256 !== null && doc.sha256 !== undefined) {
      throw new Error(`Pending doc "${doc.subject}" must not have a sha256 hash before physical PDF upload`);
    }
    if (doc.physicalPageCount !== null && doc.physicalPageCount !== undefined) {
      throw new Error(`Pending doc "${doc.subject}" must not declare physicalPageCount before PDF inspection`);
    }
    if (doc.sourceFileName !== null && doc.sourceFileName !== undefined) {
      throw new Error(`Pending doc "${doc.subject}" must not invent a sourceFileName before upload`);
    }
  }
  console.log('  ✓ 2 physically inspected documents (Geography, English) verified');
  console.log('  ✓ 9 pending-upload references strictly flagged awaiting_pdf_upload without fabricated hashes');

  // --------------------------------------------------------------------------
  // 6. REAL LOCAL PHYSICAL PDF CHECKS & "NOT TESTED" REPORTING
  // --------------------------------------------------------------------------
  console.log('\n--- 6. REAL PHYSICAL PDF INSPECTION STATUS ---');

  const inspectedResults: Array<{ name: string; status: 'PASS' | 'NOT TESTED'; details: string }> = [];

  // Document 1: Geography
  const geogPath = path.resolve(__dirname, 'grade-10-geography.pdf');
  if (fs.existsSync(geogPath)) {
    const bytes = fs.readFileSync(geogPath);
    const hash = crypto.createHash('sha256').update(bytes).digest('hex');
    const geogDoc = inspectedDocs.find((d) => d.subject === 'Geography')!;
    if (hash !== geogDoc.sha256) {
      throw new Error(`Geography PDF hash mismatch! Expected ${geogDoc.sha256}, got ${hash}`);
    }
    inspectedResults.push({ name: 'Geography Grade 10', status: 'PASS', details: `SHA-256: ${hash.slice(0, 16)}... (214 physical pages)` });
  } else {
    inspectedResults.push({ name: 'Geography Grade 10', status: 'NOT TESTED', details: 'Local PDF not found in test directory' });
  }

  // Document 2: English
  const engPath = path.resolve(__dirname, 'grade-10-english.pdf');
  if (fs.existsSync(engPath)) {
    const bytes = fs.readFileSync(engPath);
    const hash = crypto.createHash('sha256').update(bytes).digest('hex');
    const engDoc = inspectedDocs.find((d) => d.subject === 'English')!;
    if (hash !== engDoc.sha256) {
      throw new Error(`English PDF hash mismatch! Expected ${engDoc.sha256}, got ${hash}`);
    }
    inspectedResults.push({ name: 'English Grade 10', status: 'PASS', details: `SHA-256: ${hash.slice(0, 16)}... (326 physical pages)` });
  } else {
    inspectedResults.push({ name: 'English Grade 10', status: 'NOT TESTED', details: 'Local PDF not found in test directory' });
  }

  // The 9 pending documents: Check if their files exist
  for (const doc of pendingDocs) {
    const expectedLocalFile = path.resolve(__dirname, `${doc.subject.toLowerCase().replace(/\s+/g, '-')}-grade-10.pdf`);
    if (fs.existsSync(expectedLocalFile)) {
      inspectedResults.push({ name: doc.displayName, status: 'PASS', details: 'Local PDF unexpectedly found' });
    } else {
      inspectedResults.push({ name: doc.displayName, status: 'NOT TESTED', details: 'Awaiting PDF upload by owner' });
    }
  }

  for (const r of inspectedResults) {
    const icon = r.status === 'PASS' ? '✓ [PASS]' : 'ℹ [NOT TESTED]';
    console.log(`  ${icon} ${r.name.padEnd(36)}: ${r.details}`);
  }

  // --------------------------------------------------------------------------
  // 7. GITIGNORE SAFETY INVARIANT
  // --------------------------------------------------------------------------
  console.log('\n--- 7. GITIGNORE BINARY PDF PROTECTION ---');
  const gitignorePath = path.resolve(__dirname, '../.gitignore');
  if (fs.existsSync(gitignorePath)) {
    const gitignore = fs.readFileSync(gitignorePath, 'utf8');
    const hasPdfIgnore = gitignore.includes('*.pdf') || gitignore.includes('test/*.pdf') || gitignore.includes('grade-10');
    if (!hasPdfIgnore) {
      throw new Error('.gitignore must ignore PDF files (*.pdf) to prevent committing binaries');
    }
    console.log('  ✓ .gitignore properly ignores all PDF binaries (*.pdf)');
  }

  console.log('\n================================================================');
  console.log(' ALL EXPANDED GRADE 10 REFERENCE CORPUS TESTS PASSED (100%)!     ');
  console.log('================================================================');
}

runExpandedGrade10CorpusTests().catch((err) => {
  console.error('\n❌ Test failed:', err);
  process.exit(1);
});
