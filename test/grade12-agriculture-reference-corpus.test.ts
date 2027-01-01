/**
 * Metadata-only Grade 12 Agriculture golden reference.
 * The copyrighted textbook binary is deliberately excluded from Git.
 * When an owner-provided local copy is available, the optional check verifies
 * its byte size, SHA-256 and 302-page physical structure.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { PDFDocument } from 'pdf-lib';

async function runGrade12AgricultureReferenceTest() {
  console.log('--- Grade 12 Agriculture 17-unit physical-page reference ---');
  const corpusPath = path.resolve(
    __dirname,
    'fixtures/reference-corpus/docunexa-grade12-agriculture-reference-corpus.json'
  );
  assert.ok(fs.existsSync(corpusPath), 'Grade 12 Agriculture reference corpus fixture must exist');

  const corpus = JSON.parse(fs.readFileSync(corpusPath, 'utf8'));
  assert.equal(corpus.schemaVersion, 1);
  assert.equal(corpus.datasetType, 'docunexa-reviewed-unit-boundary-reference');
  assert.match(corpus.pageIndexConvention, /1-based physical PDF page indexes/i);
  assert.equal(corpus.documentCount, 1);
  assert.equal(corpus.referenceUnitCount, 17);
  assert.equal(corpus.appendixSectionsAreUnits, false);

  const [doc] = corpus.documents;
  assert.equal(corpus.documents.length, 1);
  assert.equal(doc.id, 'et-grade12-agriculture-reference-001');
  assert.equal(doc.displayName, 'Agriculture Student Textbook Grade 12');
  assert.equal(doc.subject, 'Agriculture');
  assert.equal(doc.grade, 12);
  assert.equal(doc.validationStatus, 'pdf_inspected');
  assert.equal(doc.ownerApproval, 'pending');
  assert.equal(doc.physicalPageCount, 302);
  assert.equal(doc.sourceFileSizeBytes, 39698049);
  assert.equal(doc.sha256, 'e7aa7559e824916b9020a6e0da8366a8965748f78a0360cebfb575df48cd0836');
  assert.match(doc.sha256, /^[a-f0-9]{64}$/);
  assert.deepEqual(doc.frontMatterPages, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.deepEqual(doc.trailingBlankPages, []);
  assert.deepEqual(doc.units, [
  {
    "unit": 1,
    "title": "Vegetable Crops Production and Management",
    "startPage": 10,
    "endPage": 29
  },
  {
    "unit": 2,
    "title": "Fruit Crops Production and Management",
    "startPage": 30,
    "endPage": 53
  },
  {
    "unit": 3,
    "title": "Root and Tuber Crops Production and Management",
    "startPage": 54,
    "endPage": 68
  },
  {
    "unit": 4,
    "title": "Coffee, Tea and Spices",
    "startPage": 69,
    "endPage": 102
  },
  {
    "unit": 5,
    "title": "Introduction to Plant Biotechnology",
    "startPage": 103,
    "endPage": 112
  },
  {
    "unit": 6,
    "title": "Beef Cattle Production and Management",
    "startPage": 113,
    "endPage": 143
  },
  {
    "unit": 7,
    "title": "Sheep and Goat Production and Management",
    "startPage": 144,
    "endPage": 167
  },
  {
    "unit": 8,
    "title": "Camel Production and Management",
    "startPage": 168,
    "endPage": 183
  },
  {
    "unit": 9,
    "title": "Poultry Production and Management",
    "startPage": 184,
    "endPage": 199
  },
  {
    "unit": 10,
    "title": "Fishery Production and Management",
    "startPage": 200,
    "endPage": 218
  },
  {
    "unit": 11,
    "title": "Apiculture",
    "startPage": 219,
    "endPage": 234
  },
  {
    "unit": 12,
    "title": "Nursery and Plantation Technology",
    "startPage": 235,
    "endPage": 243
  },
  {
    "unit": 13,
    "title": "Basics of Agro-Forestry Systems and Practices",
    "startPage": 244,
    "endPage": 259
  },
  {
    "unit": 14,
    "title": "Soil and Water Conservation",
    "startPage": 260,
    "endPage": 272
  },
  {
    "unit": 15,
    "title": "Gender and Human Nutrition",
    "startPage": 273,
    "endPage": 280
  },
  {
    "unit": 16,
    "title": "Safe Food Production and Postharvest Handling",
    "startPage": 281,
    "endPage": 291
  },
  {
    "unit": 17,
    "title": "Application of ICT in Agriculture",
    "startPage": 292,
    "endPage": 302
  }
]);

  let expectedStart = 10;
  let assignedPages = 0;
  for (const [index, unit] of doc.units.entries()) {
    assert.equal(unit.unit, index + 1, 'Unit numbering must be sequential');
    assert.equal(unit.startPage, expectedStart, `No gap or overlap before Unit ${unit.unit}`);
    assert.ok(unit.endPage >= unit.startPage, `Unit ${unit.unit} range must be valid`);
    assignedPages += unit.endPage - unit.startPage + 1;
    expectedStart = unit.endPage + 1;
  }
  assert.equal(expectedStart, 303, 'Unit 17 must end on physical page 302');
  assert.equal(assignedPages, 293, 'Pages 10-302 must be assigned to 17 unit PDFs');
  assert.equal(assignedPages + doc.frontMatterPages.length, doc.physicalPageCount);

  assert.equal(doc.units[3].sourceHeadingTitle, 'Coffee, Tea And Spices Production and Management');
  assert.equal(doc.units[16].sourceHeadingTitle, 'Application of Information and Communication Technologies (ICT) in Agriculture');

  const localPdfPath = path.resolve(__dirname, 'grade-12-agriculure.pdf');
  if (fs.existsSync(localPdfPath)) {
    const bytes = fs.readFileSync(localPdfPath);
    const hash = crypto.createHash('sha256').update(bytes).digest('hex');
    assert.equal(bytes.byteLength, doc.sourceFileSizeBytes, 'Original PDF byte size');
    assert.equal(hash, doc.sha256, 'Original PDF SHA-256');
    const pdf = await PDFDocument.load(bytes);
    assert.equal(pdf.getPageCount(), doc.physicalPageCount, 'Original PDF physical page count');
    console.log('  PASS: source bytes, SHA-256 and physical page count match.');
  } else {
    console.log('  NOT TESTED: local copyrighted PDF is not bundled; metadata and boundary invariants were checked.');
  }

  console.log('  PASS: 17 units, 293 content pages, 9 front-matter pages; no gaps or overlaps.');
  console.log('  PENDING OWNER ACCEPTANCE: inspect actual detector output and all 17 exported PDFs.');
}

runGrade12AgricultureReferenceTest().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
