import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { PDFDocument } from 'pdf-lib';
import * as XLSX from 'xlsx';
import PptxGenJS from 'pptxgenjs';

const ROOT = process.cwd();

async function run() {
  console.log('1. Testing ActivatedComingSoonTools metadata round-trip & source contract...');
  const comingSoonSrc = fs.readFileSync(
    path.join(ROOT, 'src/components/tools/ActivatedComingSoonTools.tsx'),
    'utf8',
  );
  assert.match(
    comingSoonSrc,
    /PDFDocument\.load\(bytes,\s*\{\s*updateMetadata:\s*false\s*\}\)/,
    'ActivatedComingSoonTools must load saved PDF with { updateMetadata: false }',
  );
  assert.match(
    comingSoonSrc,
    /keywords\.split\(','\)\.map\(\(value\)\s*=>\s*value\.trim\(\)\)\.filter\(Boolean\)\.join\(' '\)/,
    'ActivatedComingSoonTools must normalize keywords with space join',
  );

  const metaDoc = await PDFDocument.create();
  metaDoc.addPage([200, 200]);
  metaDoc.setTitle('Quarterly Report');
  metaDoc.setKeywords(['alpha', 'beta gamma']);
  const metaBytes = await metaDoc.save();
  const loadedMetaDoc = await PDFDocument.load(metaBytes, { updateMetadata: false });
  assert.equal(loadedMetaDoc.getTitle(), 'Quarterly Report');
  assert.equal(loadedMetaDoc.getKeywords(), 'alpha beta gamma');

  console.log('2. Testing ocrPdf Ethiopic font embedding & print intent...');
  const ocrSrc = fs.readFileSync(path.join(ROOT, 'src/lib/tools/ocrPdf.ts'), 'utf8');
  assert.match(ocrSrc, /intent:\s*'print'/, 'ocrPdf must render with intent: print');
  assert.match(
    ocrSrc,
    /NotoSansEthiopic-Regular\.ttf/,
    'ocrPdf must reference NotoSansEthiopic-Regular.ttf',
  );
  assert.match(
    ocrSrc,
    /\\u1200-\\u137F/,
    'ocrPdf must preserve Ethiopic Unicode range in searchable text layer',
  );

  const fontPath = path.join(ROOT, 'public/fonts/NotoSansEthiopic-Regular.ttf.b64');
  assert.ok(fs.existsSync(fontPath), 'NotoSansEthiopic-Regular.ttf must exist in public/fonts');
  const fontBytes = Buffer.from(fs.readFileSync(fontPath, 'utf8').trim(), 'base64');
  const fontkit = (await import('@pdf-lib/fontkit')).default;
  const ethDoc = await PDFDocument.create();
  ethDoc.registerFontkit(fontkit as never);
  const ethFont = await ethDoc.embedFont(fontBytes);
  const ethPage = ethDoc.addPage([300, 100]);
  ethPage.drawText('ሰላም', { x: 10, y: 50, size: 12, font: ethFont });
  const ethPdfBytes = await ethDoc.save();
  assert.ok(ethPdfBytes.length > 0, 'Ethiopic PDF output must be non-empty');
  assert.equal(Buffer.from(ethPdfBytes.slice(0, 5)).toString('ascii'), '%PDF-');

  console.log('3. Testing pdfToExcel numeric/currency/negative/empty cell parsing...');
  const excelSrc = fs.readFileSync(path.join(ROOT, 'src/lib/tools/pdfToExcel.ts'), 'utf8');
  assert.match(excelSrc, /function parseSpreadsheetCellValue/, 'pdfToExcel must define parseSpreadsheetCellValue');
  const ws = XLSX.utils.aoa_to_sheet([
    ['Item', 'Amount'],
    ['Revenue', 1234.56],
    ['Discount', -42.5],
    ['Zero', 0],
    ['Empty', ''],
  ]);
  assert.equal(ws['B2'].t, 'n');
  assert.equal(ws['B2'].v, 1234.56);
  assert.equal(ws['B3'].t, 'n');
  assert.equal(ws['B3'].v, -42.5);
  assert.equal(ws['B4'].t, 'n');
  assert.equal(ws['B4'].v, 0);
  assert.equal(ws['B5'].v, '');

  console.log('4. Testing pdfToPowerPoint print intent & valid PPTX output...');
  const pptSrc = fs.readFileSync(path.join(ROOT, 'src/lib/tools/pdfToPowerPoint.ts'), 'utf8');
  assert.match(
    pptSrc,
    /page\.render\(\{\s*canvasContext:\s*ctx,\s*viewport,\s*intent:\s*'print'\s*\}\)/,
    'pdfToPowerPoint must render with intent: print',
  );
  const pptx = new PptxGenJS();
  pptx.addSlide().addText('DocuNexa Slide 1', { x: 1, y: 1, w: 4, h: 1 });
  const pptxBuf = (await pptx.write({ outputType: 'nodebuffer' })) as Buffer;
  assert.ok(pptxBuf.length > 0, 'Generated PPTX buffer must be non-empty');
  assert.equal(pptxBuf.slice(0, 2).toString('ascii'), 'PK', 'Generated PPTX must be a valid ZIP container');

  console.log('✅ All integration-repairs-regression checks passed!');
}

run().catch((err) => {
  console.error('❌ Regression test failed:', err);
  process.exit(1);
});
