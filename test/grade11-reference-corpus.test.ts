/**
 * DocuNexa — Grade 11 English physical-page reference verification
 *
 * The copyrighted source PDF is not committed. This test validates the
 * metadata-only golden reference and, when the original PDF is available
 * locally as test/grade-11-english.pdf, independently checks its size,
 * page count and SHA-256.
 *
 * Owner approval of the actual detector result and exported files remains
 * a separate acceptance gate.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PDFDocument } from 'pdf-lib';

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

async function runGrade11ReferenceCorpusTest() {
  console.log('--- Grade 11 English physical-page reference ---');

  const corpusPath = path.resolve(
    __dirname,
    'fixtures/reference-corpus/docunexa-grade11-reference-corpus.json'
  );
  assert.ok(fs.existsSync(corpusPath), 'Grade 11 reference corpus fixture must exist');

  const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
  assert.equal(corpus.schemaVersion, 1);
  assert.equal(corpus.datasetType, 'docunexa-reviewed-unit-boundary-reference');
  assert.match(corpus.pageIndexConvention, /1-based physical PDF page indexes/i);
  assert.equal(corpus.documentCount, 1);
  assert.equal(corpus.referenceUnitCount, 10);
  assert.equal(corpus.appendixSectionCount, 2);
  assert.equal(corpus.appendixSectionsAreUnits, false);

  const docs = corpus.documents;
  assert.ok(Array.isArray(docs));
  assert.equal(docs.length, 1);

  const doc = docs[0];
  assert.equal(doc.id, 'et-grade11-english-reference-001');
  assert.equal(doc.sourceFileName, 'grade-11-english.pdf');
  assert.equal(doc.displayName, 'English Student Textbook Grade 11');
  assert.equal(doc.subject, 'English');
  assert.equal(doc.grade, 11);
  assert.equal(doc.validationStatus, 'pdf_inspected');
  assert.equal(doc.ownerApproval, 'pending');
  assert.equal(doc.physicalPageCount, 290);
  assert.equal(doc.sourceFileSizeBytes, 146206485);
  assert.equal(doc.sha256, 'e4c2a0b2385ff013357c350d515ba62b482ee3c8cdddcbfd3db89ac29a6998ee');
  assert.match(doc.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(doc.frontMatterPages, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual(doc.trailingBlankPages, []);

  const expectedUnits: UnitRange[] = [
    { unit: 1, title: 'Environmental Hazards', startPage: 7, endPage: 38 },
    { unit: 2, title: 'Civilization', startPage: 39, endPage: 69 },
    { unit: 3, title: 'Causes of Road Traffic Accidents', startPage: 70, endPage: 96 },
    { unit: 4, title: 'People and Natural Resources', startPage: 97, endPage: 121 },
    { unit: 5, title: 'Irrigation', startPage: 122, endPage: 146 },
    { unit: 6, title: 'Global Warming', startPage: 147, endPage: 170 },
    { unit: 7, title: 'Patriotism', startPage: 171, endPage: 209 },
    { unit: 8, title: 'Efficiency of Health Services', startPage: 210, endPage: 230 },
    { unit: 9, title: 'Indigenous Conflict Resolution', startPage: 231, endPage: 258 },
    { unit: 10, title: 'Artificial Intelligence', startPage: 259, endPage: 278 },
  ];
  assert.deepEqual(doc.units, expectedUnits);

  let nextExpectedStart = 7;
  for (const [index, unit] of (doc.units as UnitRange[]).entries()) {
    assert.equal(unit.unit, index + 1, `Unit sequence at index ${index}`);
    assert.ok(unit.startPage >= 1 && unit.endPage >= unit.startPage);
    assert.equal(unit.startPage, nextExpectedStart, `No gap/overlap before Unit ${unit.unit}`);
    nextExpectedStart = unit.endPage + 1;
  }
  assert.equal(nextExpectedStart, 279, 'Appendices must begin immediately after Unit 10');

  const expectedAppendices: AppendixRange[] = [
    { title: 'Appendix I: Regular and Irregular Verb Forms', startPage: 279, endPage: 284 },
    { title: 'Appendix II: Phrasal Verbs', startPage: 285, endPage: 290 },
  ];
  assert.deepEqual(doc.appendices, expectedAppendices);
  assert.equal(doc.appendices[0].startPage, doc.units[9].endPage + 1);
  assert.equal(doc.appendices[1].startPage, doc.appendices[0].endPage + 1);
  assert.equal(doc.appendices[1].endPage, doc.physicalPageCount);
  assert.equal(doc.ownerApproval, 'pending', 'Metadata inspection must not imply owner-approved detector acceptance');

  // The PDF is deliberately absent from Git. If an owner supplies a local
  // copy beside this test, verify it against the inspected source fingerprint.
  const localPdfPath = path.resolve(__dirname, 'grade-11-english.pdf');
  if (fs.existsSync(localPdfPath)) {
    const bytes = fs.readFileSync(localPdfPath);
    const hash = crypto.createHash('sha256').update(bytes).digest('hex');
    assert.equal(bytes.byteLength, doc.sourceFileSizeBytes, 'Local source PDF byte size');
    assert.equal(hash, doc.sha256, 'Local source PDF SHA-256');
    const pdf = await PDFDocument.load(bytes);
    assert.equal(pdf.getPageCount(), doc.physicalPageCount, 'Local source PDF physical page count');
    console.log('  PASS: local original PDF size, SHA-256 and 290-page structure match.');
  } else {
    console.log('  NOT TESTED: original copyrighted PDF is not bundled; source metadata and boundary invariants were checked.');
  }

  console.log('  PASS: 10 contiguous units, 2 separate appendices, pages 1-290 accounted for.');
  console.log('  PENDING OWNER ACCEPTANCE: inspect detector output and exported unit PDFs.');
}

runGrade11ReferenceCorpusTest().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
