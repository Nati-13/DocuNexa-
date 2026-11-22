import assert from 'node:assert';
import crypto from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { PDFDocument, rgb, degrees, StandardFonts, PDFName, PDFDict, PDFString, PDFArray } from 'pdf-lib';
import { getPdfJs, getPdfJsDocumentParams } from '../src/lib/pdfReader';
import { convertToPdfA } from '../src/lib/pdfa/pdfaEngine';
import { validatePdfA, PdfAValidationReport } from '../src/lib/pdfa/pdfaValidator';
import { getSRGBIccProfileBytes, validateIccProfile } from '../src/lib/pdfa/srgbIccProfile';
import { encryptPDF } from '@pdfsmaller/pdf-encrypt';

async function extractPageText(pdfBytes: Uint8Array, pageNumber: number): Promise<string> {
  const pdfjs = await getPdfJs();
  const task = pdfjs.getDocument(getPdfJsDocumentParams(pdfBytes));
  const doc = await task.promise;
  const page = await doc.getPage(pageNumber);
  const content = await page.getTextContent();
  const text = (content.items as any[]).map((i) => i.str || '').join(' ');
  if (typeof doc.destroy === 'function') {
    await doc.destroy();
  }
  return text;
}

function attachMockEmbeddedFont(doc: PDFDocument, page: any, fontName = 'DocuNexaArchiveFont') {
  const fontStream = doc.context.stream(new Uint8Array([0, 1, 0, 0, 0, 4]), { Length: 6 });
  const fontStreamRef = doc.context.register(fontStream);
  const descriptor = doc.context.obj({
    Type: 'FontDescriptor',
    FontName: PDFName.of(fontName),
    FontFile2: fontStreamRef,
  });
  const descRef = doc.context.register(descriptor);
  const fontDict = doc.context.obj({
    Type: 'Font',
    Subtype: 'TrueType',
    BaseFont: PDFName.of(fontName),
    FontDescriptor: descRef,
  });
  const fontRef = doc.context.register(fontDict);
  page.node.set(
    PDFName.of('Resources'),
    doc.context.obj({
      Font: doc.context.obj({ F1: fontRef }),
    })
  );
  const contentStream = doc.context.stream(
    new TextEncoder().encode(`BT /F1 12 Tf 50 700 Td (Verified Archival Content) Tj ET`)
  );
  page.node.set(PDFName.of('Contents'), doc.context.register(contentStream));
  return fontRef;
}

async function runPdfAValidationSuite() {
  console.log('================================================================');
  console.log(' DOCUNEXA 2.0 — PDF/A-2b ARCHIVAL PREPARATION & PREFLIGHT AUDIT');
  console.log(' ISO 19005-2 Preflight Verification, Font & Security Test Suite ');
  console.log('================================================================\n');

  let passed = 0;
  let total = 0;

  async function test(name: string, fn: () => Promise<void>) {
    total++;
    try {
      await fn();
      console.log(`✅ PASS: ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`❌ FAIL: ${name}`);
      console.error('   ', err.message || err);
      if (err.stack) {
        console.error('   ', err.stack.split('\n').slice(1, 4).join('\n    '));
      }
    }
  }

  // --------------------------------------------------------------------------
  // TEST 1: Valid PDF/A-2b Document Passes Preflight
  // --------------------------------------------------------------------------
  await test('1. Converted PDF/A-2b document passes all structural preflight clauses', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([595, 842]);
    attachMockEmbeddedFont(doc, page, 'ArchivalPreservationFont');
    const origBytes = await doc.save();

    const result = await convertToPdfA(origBytes, { baseName: 'Archival_Test_01' });
    assert.strictEqual(result.preflightPassed, true, 'Preflight must pass on standard document');

    const report = await validatePdfA(result.bytes, 'PDF/A-2b');
    assert.strictEqual(report.overallStatus, 'PREFLIGHT_PASSED_UNVERIFIED');
    assert.strictEqual(report.rulesFailed, 0, 'Must have 0 failed mandatory rules');
    assert.ok(report.rulesPassed >= 10, 'Must pass core structural rules');
    assert.strictEqual(report.externalCertificationStatus, 'UNVERIFIED_BETA');

    // Verify OutputIntent details
    const oiRule = report.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.2.2');
    assert.strictEqual(oiRule?.status, 'PASS');

    // Verify ICC Profile rule with authentic piecewise curve
    const iccRule = report.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.2.2.2');
    assert.strictEqual(iccRule?.status, 'PASS');
    assert.ok(iccRule?.message.includes('piecewise curve: true'));

    // Verify Effective Version rule (1.7)
    const verRule = report.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.1.2-Version');
    assert.strictEqual(verRule?.status, 'PASS');

    // Verify XMP Identification rule
    const xmpRule = report.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.7.3');
    assert.strictEqual(xmpRule?.status, 'PASS');
  });

  // --------------------------------------------------------------------------
  // TEST 2: Normal PDF Conversion Lifecycle
  // --------------------------------------------------------------------------
  await test('2. Normal unconverted PDF fails preflight initially and passes after conversion', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 500]);
    attachMockEmbeddedFont(doc, page, 'StandardContractFont');
    const rawUnconverted = await doc.save();

    // 1. Initial document must fail ISO 19005-2 preflight (lacks OutputIntent and XMP)
    const initialReport = await validatePdfA(rawUnconverted, 'PDF/A-2b');
    assert.strictEqual(initialReport.overallStatus, 'FAILED');
    assert.ok(initialReport.rulesFailed >= 2, 'Unconverted PDF must fail OutputIntent & XMP rules');

    // 2. Convert to PDF/A-2b
    const conversion = await convertToPdfA(rawUnconverted, { baseName: 'Contract_Archive' });
    assert.strictEqual(conversion.preflightPassed, true);

    // 3. Post-conversion document must pass preflight
    const postReport = await validatePdfA(conversion.bytes, 'PDF/A-2b');
    assert.strictEqual(postReport.overallStatus, 'PREFLIGHT_PASSED_UNVERIFIED');
    assert.strictEqual(postReport.rulesFailed, 0);
  });

  // --------------------------------------------------------------------------
  // TEST 3: PDF with Unembedded Visible Fonts Fails Mandatorily
  // --------------------------------------------------------------------------
  await test('3. PDF with visibly unembedded standard font FAILS mandatory ISO 19005-2:6.2.11 rule', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const p = doc.addPage([400, 400]);
    p.drawText('Sample text with standard Helvetica font', { x: 50, y: 200, size: 12, font });
    const rawBytes = await doc.save();

    const report = await validatePdfA(rawBytes, 'PDF/A-2b');
    const fontRule = report.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.2.11');
    assert.ok(fontRule, 'Font embedding rule must exist in report');
    // Visibly unembedded font MUST FAIL under ISO 19005-2 Clause 6.2.11
    assert.strictEqual(fontRule.status, 'FAIL', 'Visibly unembedded font must fail rule');
    assert.strictEqual(report.overallStatus, 'FAILED', 'Document with unembedded visible font must fail overall');
    assert.ok(fontRule.message.toLowerCase().includes('visibly unembedded font'));
  });

  // --------------------------------------------------------------------------
  // TEST 3b: Embedded Fonts Pass Font Rule
  // --------------------------------------------------------------------------
  await test('3b. PDF with properly embedded font file (/FontFile2) passes ISO 19005-2:6.2.11', async () => {
    const doc = await PDFDocument.create();
    const p = doc.addPage([400, 400]);

    // Create a mock embedded TrueType font descriptor with /FontFile2
    const fontStream = doc.context.stream(new Uint8Array([0, 1, 0, 0, 0, 4]), { Length: 6 });
    const fontStreamRef = doc.context.register(fontStream);
    const descriptor = doc.context.obj({
      Type: 'FontDescriptor',
      FontName: PDFName.of('MockEmbeddedFont'),
      FontFile2: fontStreamRef,
    });
    const descRef = doc.context.register(descriptor);
    const fontDict = doc.context.obj({
      Type: 'Font',
      Subtype: 'TrueType',
      BaseFont: PDFName.of('MockEmbeddedFont'),
      FontDescriptor: descRef,
    });
    const fontRef = doc.context.register(fontDict);

    p.node.set(PDFName.of('Resources'), doc.context.obj({
      Font: doc.context.obj({ F1: fontRef }),
    }));

    const rawBytes = await doc.save();
    const report = await validatePdfA(rawBytes, 'PDF/A-2b');
    const fontRule = report.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.2.11');
    assert.strictEqual(fontRule?.status, 'PASS', 'Properly embedded font must pass');
  });

  // --------------------------------------------------------------------------
  // TEST 3c: Text Rendering Mode 3 Exception Permitted for Unembedded Fonts
  // --------------------------------------------------------------------------
  await test('3c. Unembedded font used exclusively with text rendering mode 3 (3 Tr) is permitted', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const p = doc.addPage([400, 400]);

    // Write content stream setting 3 Tr (invisible text mode for OCR overlays)
    const contentStream = doc.context.stream(
      new TextEncoder().encode('BT /F1 12 Tf 3 Tr 50 200 Td (Invisible OCR overlay) Tj ET')
    );
    const contentRef = doc.context.register(contentStream);
    p.node.set(PDFName.of('Contents'), contentRef);
    p.node.set(PDFName.of('Resources'), doc.context.obj({
      Font: doc.context.obj({ F1: font.ref }),
    }));

    const rawBytes = await doc.save();
    const report = await validatePdfA(rawBytes, 'PDF/A-2b');
    const fontRule = report.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.2.11');
    // Mode 3 invisible text is permitted under ISO 19005-2 Clause 6.2.11; does not FAIL
    assert.notStrictEqual(fontRule?.status, 'FAIL', 'Mode 3 invisible text must not fail');
    assert.ok(fontRule?.message.includes('mode 3'));
  });

  // --------------------------------------------------------------------------
  // TEST 3d: Form XObject with Unembedded Font Detected and Fails
  // --------------------------------------------------------------------------
  await test('3d. Unembedded font hidden in Form XObject is inspected and FAILS', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.TimesRoman);
    const p = doc.addPage([400, 400]);

    // Form XObject with unembedded font
    const formStream = doc.context.stream(
      new TextEncoder().encode('/F1 12 Tf 50 50 Td (Form XObject visible text) Tj'),
      {
        Type: PDFName.of('XObject'),
        Subtype: PDFName.of('Form'),
        BBox: [0, 0, 200, 100],
        Resources: doc.context.obj({
          Font: doc.context.obj({ F1: font.ref }),
        }),
      }
    );
    const formRef = doc.context.register(formStream);
    p.node.set(PDFName.of('Resources'), doc.context.obj({
      XObject: doc.context.obj({ Form1: formRef }),
    }));

    const rawBytes = await doc.save();
    const report = await validatePdfA(rawBytes, 'PDF/A-2b');
    const fontRule = report.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.2.11');
    assert.strictEqual(fontRule?.status, 'FAIL', 'Form XObject unembedded font must fail');
  });

  // --------------------------------------------------------------------------
  // TEST 4: Unsupported / Missing OutputIntent Fails Preflight
  // --------------------------------------------------------------------------
  await test('4. PDF lacking OutputIntent or valid ICC profile fails ISO 19005-2:6.2.2', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 300]).drawText('No Color Profile', { x: 50, y: 150, size: 12 });
    const rawBytes = await doc.save();

    const report = await validatePdfA(rawBytes, 'PDF/A-2b');
    const oiRule = report.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.2.2');
    assert.strictEqual(oiRule?.status, 'FAIL');
    assert.ok(oiRule?.message.includes('OutputIntents'));
  });

  // --------------------------------------------------------------------------
  // TEST 5: Encrypted PDFs Fail Closed
  // --------------------------------------------------------------------------
  await test('5. Encrypted / password-protected PDF fails closed with strict ISO prohibition error', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 300]).drawText('Confidential Encrypted Content', { x: 50, y: 150, size: 12 });
    const plain = await doc.save();
    const encrypted = await encryptPDF(plain, 'Secret1234!');

    // A. Conversion must throw and fail closed
    let threwConversion = false;
    let errMsg = '';
    try {
      await convertToPdfA(encrypted);
    } catch (err: any) {
      threwConversion = true;
      errMsg = err.message;
    }
    assert.strictEqual(threwConversion, true, 'Conversion must throw on encrypted PDF');
    assert.ok(errMsg.toLowerCase().includes('encrypted') || errMsg.toLowerCase().includes('forbids'));

    // B. Validator must flag Rule 6.1.3 as FAIL
    const valReport = await validatePdfA(encrypted, 'PDF/A-2b');
    const secRule = valReport.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.1.3');
    assert.strictEqual(secRule?.status, 'FAIL');
    assert.strictEqual(valReport.overallStatus, 'FAILED');
  });

  // --------------------------------------------------------------------------
  // TEST 6: PDFs with Prohibited Actions & /Next Action Chains are Sanitized
  // --------------------------------------------------------------------------
  await test('6. Prohibited JavaScript, Launch actions, and /Next action chains are sanitized', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 500]);
    attachMockEmbeddedFont(doc, page, 'SanitizationTestFont');

    // Inject prohibited /OpenAction with a /Next chained JavaScript action
    const chainedJsAction = doc.context.obj({
      Type: 'Action',
      S: 'JavaScript',
      JS: PDFString.of('app.alert("chained malicious script");'),
    });
    const chainedRef = doc.context.register(chainedJsAction);

    const openAction = doc.context.obj({
      Type: 'Action',
      S: 'GoTo',
      D: PDFString.of('destination'),
      Next: chainedRef,
    });
    doc.catalog.set(PDFName.of('OpenAction'), doc.context.register(openAction));

    // Inject prohibited page /AA
    const pageAA = doc.context.obj({
      O: doc.context.obj({ Type: 'Action', S: 'Launch' }),
    });
    page.node.set(PDFName.of('AA'), doc.context.register(pageAA));

    const dirtyBytes = await doc.save();

    // 1. Initial document must fail action rules (detected chained script)
    const dirtyReport = await validatePdfA(dirtyBytes, 'PDF/A-2b');
    const docActionRuleBefore = dirtyReport.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.6.1');
    assert.strictEqual(docActionRuleBefore?.status, 'FAIL');

    // 2. Convert with sanitization
    const converted = await convertToPdfA(dirtyBytes, { stripProhibitedContent: true });
    assert.strictEqual(converted.preflightPassed, true);

    // 3. Post-conversion must pass action rules
    const cleanReport = await validatePdfA(converted.bytes, 'PDF/A-2b');
    const docActionRuleAfter = cleanReport.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.6.1');
    const pageActionRuleAfter = cleanReport.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.6.2');
    assert.strictEqual(docActionRuleAfter?.status, 'PASS');
    assert.strictEqual(pageActionRuleAfter?.status, 'PASS');

    // Raw byte stream inspection: no executable scripts
    const rawStr = new TextDecoder('latin1').decode(converted.bytes);
    assert.strictEqual(rawStr.includes('app.alert'), false);
  });

  // --------------------------------------------------------------------------
  // TEST 7: Embedded Files and Attachment Handling (/AF Relationship)
  // --------------------------------------------------------------------------
  await test('7. Real attachment fixtures: Non-compliant /EmbeddedFiles FAILS; valid /AF PASSES', async () => {
    // A. Create document with /EmbeddedFiles but missing mandatory /AF array -> must FAIL
    const doc1 = await PDFDocument.create();
    doc1.addPage([400, 400]).drawText('Document with orphan attachment', { x: 50, y: 200, size: 12 });
    const fileStream1 = doc1.context.stream(new TextEncoder().encode('sample,csv,data'));
    const filespec1 = doc1.context.obj({
      Type: 'Filespec',
      F: PDFString.of('data.csv'),
      EF: doc1.context.obj({ F: doc1.context.register(fileStream1) }),
    });
    const efNames1 = doc1.context.obj({
      Names: [PDFString.of('data.csv'), doc1.context.register(filespec1)],
    });
    doc1.catalog.set(PDFName.of('Names'), doc1.context.obj({
      EmbeddedFiles: doc1.context.register(efNames1),
    }));

    const bytes1 = await doc1.save();
    const report1 = await validatePdfA(bytes1, 'PDF/A-2b');
    const fileRule1 = report1.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.8');
    assert.strictEqual(fileRule1?.status, 'FAIL', 'EmbeddedFiles without /AF must fail');

    // B. Create document with proper /AF array and /AFRelationship -> must PASS
    const doc2 = await PDFDocument.create();
    doc2.addPage([400, 400]).drawText('Document with compliant attachment', { x: 50, y: 200, size: 12 });
    const fileStream2 = doc2.context.stream(new TextEncoder().encode('sample,csv,data'));
    const filespec2 = doc2.context.obj({
      Type: 'Filespec',
      F: PDFString.of('data.csv'),
      UF: PDFString.of('data.csv'),
      AFRelationship: PDFName.of('Supplement'),
      EF: doc2.context.obj({ F: doc2.context.register(fileStream2) }),
    });
    const filespec2Ref = doc2.context.register(filespec2);
    const efNames2 = doc2.context.obj({
      Names: [PDFString.of('data.csv'), filespec2Ref],
    });
    doc2.catalog.set(PDFName.of('Names'), doc2.context.obj({
      EmbeddedFiles: doc2.context.register(efNames2),
    }));
    doc2.catalog.set(PDFName.of('AF'), doc2.context.obj([filespec2Ref]));

    const bytes2 = await doc2.save();
    const report2 = await validatePdfA(bytes2, 'PDF/A-2b');
    const fileRule2 = report2.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.8');
    assert.strictEqual(fileRule2?.status, 'PASS', 'Compliant attachment with /AF must pass');
  });

  // --------------------------------------------------------------------------
  // TEST 8: Effective PDF Version Conformance (Catalog /Version overrides header)
  // --------------------------------------------------------------------------
  await test('8. Effective PDF version (Catalog /Version) is inspected and enforced to 1.7', async () => {
    // Create doc with header 1.7 but Catalog /Version 2.0 -> Must FAIL
    const doc = await PDFDocument.create();
    doc.addPage([400, 400]).drawText('Version mismatch test', { x: 50, y: 200, size: 12 });
    doc.catalog.set(PDFName.of('Version'), PDFName.of('2.0'));
    const rawBytes = await doc.save();

    const report = await validatePdfA(rawBytes, 'PDF/A-2b');
    const verRule = report.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.1.2-Version');
    assert.strictEqual(verRule?.status, 'FAIL', 'Catalog /Version 2.0 must fail PDF/A-2b');

    // Converted document sets Catalog /Version to 1.7
    const converted = await convertToPdfA(rawBytes);
    const convertedReport = await validatePdfA(converted.bytes, 'PDF/A-2b');
    const convertedVerRule = convertedReport.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.1.2-Version');
    assert.strictEqual(convertedVerRule?.status, 'PASS', 'Converted document must have effective version 1.7');
  });

  // --------------------------------------------------------------------------
  // TEST 9: Binary ICC Profile Validator Verification
  // --------------------------------------------------------------------------
  await test('9. Binary ICC Profile Validator verifies authentic sRGB profile and rejects corrupted tables', async () => {
    const validProfile = getSRGBIccProfileBytes();
    const validRes = validateIccProfile(validProfile);
    assert.strictEqual(validRes.valid, true, 'Authentic sRGB profile must validate');
    assert.strictEqual(validRes.channels, 3);
    assert.strictEqual(validRes.colorSpace, 'RGB');
    assert.strictEqual(validRes.pcs, 'XYZ');
    assert.strictEqual(validRes.isPiecewiseCurve, true, 'Must have 1024-entry piecewise transfer curve');

    // Truncated bytes (< 128 bytes)
    const truncatedRes = validateIccProfile(validProfile.slice(0, 50));
    assert.strictEqual(truncatedRes.valid, false);
    assert.ok(truncatedRes.error?.includes('truncated'));

    // Corrupted magic signature (not 'acsp')
    const badMagicProfile = new Uint8Array(validProfile);
    badMagicProfile[36] = 0x58; // 'X'
    badMagicProfile[37] = 0x58; // 'X'
    const badMagicRes = validateIccProfile(badMagicProfile);
    assert.strictEqual(badMagicRes.valid, false);
    assert.ok(badMagicRes.error?.includes('acsp'));

    // Invalid tag table offset (out of bounds)
    const badTagProfile = new Uint8Array(validProfile);
    const view = new DataView(badTagProfile.buffer, badTagProfile.byteOffset, badTagProfile.byteLength);
    view.setUint32(132 + 4, 999999, false); // corrupt first tag offset
    const badTagRes = validateIccProfile(badTagProfile);
    assert.strictEqual(badTagRes.valid, false);
    assert.ok(badTagRes.error?.includes('boundary') || badTagRes.error?.includes('beyond'));
  });

  // --------------------------------------------------------------------------
  // TEST 10: Input Buffer Non-Mutation
  // --------------------------------------------------------------------------
  await test('10. Input ArrayBuffer is never mutated during conversion or validation', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 300]).drawText('Immutable Source Test', { x: 50, y: 150, size: 12 });
    const origBytes = await doc.save();

    const hashBefore = crypto.createHash('sha256').update(origBytes).digest('hex');
    await convertToPdfA(origBytes);
    await validatePdfA(origBytes, 'PDF/A-2b');
    const hashAfter = crypto.createHash('sha256').update(origBytes).digest('hex');

    assert.strictEqual(hashBefore, hashAfter, 'Source bytes must remain bitwise identical');
  });

  // --------------------------------------------------------------------------
  // TEST 11: Active Cancellation via AbortSignal at Async Progress Boundary
  // --------------------------------------------------------------------------
  await test('11. Cancellation during conversion aborts cleanly with AbortError and zero output', async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < 3; i++) {
      doc.addPage([400, 400]).drawText(`Page ${i + 1}`, { x: 50, y: 200, size: 12 });
    }
    const origBytes = await doc.save();

    const controller = new AbortController();

    let aborted = false;
    try {
      await convertToPdfA(origBytes, {
        signal: controller.signal,
        onProgress: (cur) => {
          if (cur >= 1) {
            controller.abort();
          }
        },
      });
    } catch (err: any) {
      aborted = true;
      assert.strictEqual(err.name, 'AbortError');
      assert.ok(err.message.includes('cancelled'));
    }

    assert.strictEqual(aborted, true, 'Processing must abort cleanly with AbortError');
  });

  // --------------------------------------------------------------------------
  // TEST 12: Content Integrity Preservation (Page Order, Dimensions, Text)
  // --------------------------------------------------------------------------
  await test('12. Page order, dimensions, rotation, and vector text are 100% preserved', async () => {
    const doc = await PDFDocument.create();

    const p1 = doc.addPage([500, 700]);
    p1.drawText('PAGE_1_UNIQUE_TOKEN_111', { x: 50, y: 600, size: 12 });

    const p2 = doc.addPage([600, 400]);
    p2.setRotation(degrees(90));
    p2.drawText('PAGE_2_UNIQUE_TOKEN_222', { x: 50, y: 300, size: 12 });

    const p3 = doc.addPage([300, 300]);
    p3.drawText('PAGE_3_UNIQUE_TOKEN_333', { x: 50, y: 200, size: 12 });

    const origBytes = await doc.save();

    const converted = await convertToPdfA(origBytes, { baseName: 'MultiPage_Integrity' });
    const verifiedDoc = await PDFDocument.load(converted.bytes);

    assert.strictEqual(verifiedDoc.getPageCount(), 3, 'Must have exactly 3 pages');

    // Page dimensions
    assert.strictEqual(verifiedDoc.getPage(0).getWidth(), 500);
    assert.strictEqual(verifiedDoc.getPage(0).getHeight(), 700);
    assert.strictEqual(verifiedDoc.getPage(1).getWidth(), 600);
    assert.strictEqual(verifiedDoc.getPage(1).getHeight(), 400);
    assert.strictEqual(verifiedDoc.getPage(1).getRotation().angle, 90);
    assert.strictEqual(verifiedDoc.getPage(2).getWidth(), 300);
    assert.strictEqual(verifiedDoc.getPage(2).getHeight(), 300);

    // Text searchability and selectable content preserved
    const t1 = await extractPageText(converted.bytes, 1);
    const t2 = await extractPageText(converted.bytes, 2);
    const t3 = await extractPageText(converted.bytes, 3);
    assert.ok(t1.includes('PAGE_1_UNIQUE_TOKEN_111'));
    assert.ok(t2.includes('PAGE_2_UNIQUE_TOKEN_222'));
    assert.ok(t3.includes('PAGE_3_UNIQUE_TOKEN_333'));
  });

  // --------------------------------------------------------------------------
  // TEST 13: Failed Validation Never Produces False Compliance Claim
  // --------------------------------------------------------------------------
  await test('13. Failed validation never claims compliance (honest reporting guarantee)', async () => {
    // Construct document claiming PDF/A-2b in XMP metadata but missing OutputIntent
    const doc = await PDFDocument.create();
    doc.addPage([400, 400]).drawText('False Metadata Test', { x: 50, y: 200, size: 12 });

    const fakeXmp = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
      <pdfaid:part>2</pdfaid:part>
      <pdfaid:conformance>B</pdfaid:conformance>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;

    const metaStream = doc.context.stream(fakeXmp, {
      Type: PDFName.of('Metadata'),
      Subtype: PDFName.of('XML'),
    });
    doc.catalog.set(PDFName.of('Metadata'), doc.context.register(metaStream));

    const fakePdfBytes = await doc.save();

    // Independent validator must detect that OutputIntent is missing and flag as FAILED
    const report = await validatePdfA(fakePdfBytes, 'PDF/A-2b');
    assert.strictEqual(report.overallStatus, 'FAILED', 'Must NOT claim compliance based on metadata alone');
    assert.ok(report.rulesFailed > 0, 'Must record at least 1 rule failure');
  });

  // --------------------------------------------------------------------------
  // TEST 14: Privacy Verification (Real Network Interception Proving 0 Calls)
  // --------------------------------------------------------------------------
  await test('14. Complete conversion and validation execute 100% locally with zero external network traffic', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([300, 300]);
    attachMockEmbeddedFont(doc, page, 'PrivateOfflineFont');
    const bytes = await doc.save();

    let networkAttempts = 0;
    const origHttpRequest = http.request;
    const origHttpsRequest = https.request;
    const origFetch = globalThis.fetch;

    http.request = function (...args: any[]) {
      networkAttempts++;
      throw new Error('Network request blocked by privacy audit');
    } as any;
    https.request = function (...args: any[]) {
      networkAttempts++;
      throw new Error('Network request blocked by privacy audit');
    } as any;
    if (typeof origFetch === 'function') {
      globalThis.fetch = function (...args: any[]) {
        networkAttempts++;
        return Promise.reject(new Error('Fetch call blocked by privacy audit'));
      } as any;
    }

    try {
      // Execute conversion and validation
      const result = await convertToPdfA(bytes, { baseName: 'Confidential_Audit' });
      const report = await validatePdfA(result.bytes, 'PDF/A-2b');

      assert.strictEqual(networkAttempts, 0, 'Zero network calls must be executed');
      assert.ok(result.bytes.length > 0);
      assert.ok(report.ruleResults.length >= 10);
      assert.strictEqual(report.externalCertificationStatus, 'UNVERIFIED_BETA');
      assert.strictEqual(report.overallStatus, 'PREFLIGHT_PASSED_UNVERIFIED');
    } finally {
      http.request = origHttpRequest;
      https.request = origHttpsRequest;
      if (typeof origFetch === 'function') {
        globalThis.fetch = origFetch;
      }
    }
  });

  // --------------------------------------------------------------------------
  // TEST 15: Shared Action Indirect References (Non-Destructive In-Place Sanitization)
  // --------------------------------------------------------------------------
  await test('15. Multiple annotations sharing an indirect action object are sanitized without dangling references', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 500]);
    attachMockEmbeddedFont(doc, page, 'SharedActionFont');

    // Create a single shared executable action
    const sharedJsAction = doc.context.obj({
      Type: 'Action',
      S: 'JavaScript',
      JS: PDFString.of('app.alert("shared malicious action");'),
    });
    const sharedActionRef = doc.context.register(sharedJsAction);

    // Annot 1 references shared action
    const annot1 = doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [10, 10, 50, 50],
      A: sharedActionRef,
    });
    const annot1Ref = doc.context.register(annot1);

    // Annot 2 references the EXACT SAME shared action
    const annot2 = doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [60, 60, 100, 100],
      A: sharedActionRef,
    });
    const annot2Ref = doc.context.register(annot2);

    page.node.set(PDFName.of('Annots'), doc.context.obj([annot1Ref, annot2Ref]));

    const dirtyBytes = await doc.save();

    // Must convert cleanly without crashing or dangling references
    const converted = await convertToPdfA(dirtyBytes, { stripProhibitedContent: true });
    assert.strictEqual(converted.preflightPassed, true);

    const verifiedDoc = await PDFDocument.load(converted.bytes);
    const verifiedPage = verifiedDoc.getPage(0);
    const annotsRef = verifiedPage.node.get(PDFName.of('Annots'));
    assert.ok(annotsRef, 'Annotations array must remain');
    const annots = verifiedDoc.context.lookup(annotsRef) as PDFArray;
    assert.strictEqual(annots.size(), 2, 'Both annotations must be present');

    // Neither annotation should point to an executable script
    for (let i = 0; i < annots.size(); i++) {
      const a = verifiedDoc.context.lookup(annots.get(i)) as PDFDict;
      const aAction = a.get(PDFName.of('A'));
      if (aAction) {
        const actDict = verifiedDoc.context.lookup(aAction) as PDFDict;
        assert.notStrictEqual(actDict.get(PDFName.of('S'))?.toString(), '/JavaScript');
      }
    }

    const rawStr = new TextDecoder('latin1').decode(converted.bytes);
    assert.strictEqual(rawStr.includes('shared malicious action'), false);
  });

  // --------------------------------------------------------------------------
  // TEST 16: Circular /Next Action Chains Terminate Safely
  // --------------------------------------------------------------------------
  await test('16. Circular /Next action chains terminate safely without infinite loops or stack overflow', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 500]);
    attachMockEmbeddedFont(doc, page, 'CircularFont');

    // Action A
    const actionA = doc.context.obj({
      Type: 'Action',
      S: 'GoTo',
      D: PDFString.of('destA'),
    });
    const refA = doc.context.register(actionA);

    // Action B
    const actionB = doc.context.obj({
      Type: 'Action',
      S: 'GoTo',
      D: PDFString.of('destB'),
      Next: refA, // B points to A
    });
    const refB = doc.context.register(actionB);

    // Now A points to B -> Cycle!
    actionA.set(PDFName.of('Next'), refB);

    doc.catalog.set(PDFName.of('OpenAction'), refA);

    const circularBytes = await doc.save();

    // Preflight validator must detect cycle and not hang
    const reportBefore = await validatePdfA(circularBytes, 'PDF/A-2b');
    assert.ok(reportBefore, 'Validation of circular action must complete');

    // Conversion must terminate safely and strip or break cycle
    const converted = await convertToPdfA(circularBytes);
    assert.ok(converted.bytes.length > 0, 'Conversion must produce output');

    const reportAfter = await validatePdfA(converted.bytes, 'PDF/A-2b');
    assert.ok(reportAfter, 'Post-conversion validation must complete');
  });

  // --------------------------------------------------------------------------
  // TEST 17: Safe Link Preservation (/S /URI and /S /GoTo)
  // --------------------------------------------------------------------------
  await test('17. Compliant /URI and /GoTo navigational links are strictly preserved during conversion', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 500]);
    attachMockEmbeddedFont(doc, page, 'LinkPreserveFont');

    // Web URL link
    const uriAction = doc.context.obj({
      Type: 'Action',
      S: 'URI',
      URI: PDFString.of('https://docunexa.pro.et/documentation'),
    });
    const uriAnnot = doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [50, 50, 150, 70],
      A: doc.context.register(uriAction),
    });

    // Internal GoTo link
    const gotoAction = doc.context.obj({
      Type: 'Action',
      S: 'GoTo',
      D: PDFString.of('Section2'),
    });
    const gotoAnnot = doc.context.obj({
      Type: 'Annot',
      Subtype: 'Link',
      Rect: [50, 100, 150, 120],
      A: doc.context.register(gotoAction),
    });

    page.node.set(
      PDFName.of('Annots'),
      doc.context.obj([doc.context.register(uriAnnot), doc.context.register(gotoAnnot)])
    );

    const inputBytes = await doc.save();

    const converted = await convertToPdfA(inputBytes, { stripProhibitedContent: true });
    assert.strictEqual(converted.preflightPassed, true);

    // Verify links in converted output
    const cleanDoc = await PDFDocument.load(converted.bytes);
    const cleanPage = cleanDoc.getPage(0);
    const annotsRef = cleanPage.node.get(PDFName.of('Annots'));
    assert.ok(annotsRef);
    const annots = cleanDoc.context.lookup(annotsRef) as PDFArray;
    assert.strictEqual(annots.size(), 2);

    let foundUri = false;
    let foundGoTo = false;
    for (let i = 0; i < annots.size(); i++) {
      const annot = cleanDoc.context.lookup(annots.get(i)) as PDFDict;
      const a = annot.get(PDFName.of('A'));
      if (a) {
        const action = cleanDoc.context.lookup(a) as PDFDict;
        const s = action.get(PDFName.of('S'))?.toString();
        if (s === '/URI') {
          const uriStr = action.get(PDFName.of('URI'))?.toString();
          assert.ok(uriStr?.includes('docunexa.pro.et'));
          foundUri = true;
        } else if (s === '/GoTo') {
          foundGoTo = true;
        }
      }
    }
    assert.strictEqual(foundUri, true, 'URI action must be preserved');
    assert.strictEqual(foundGoTo, true, 'GoTo action must be preserved');
  });

  // --------------------------------------------------------------------------
  // TEST 18: AcroForm Field Script Sanitization
  // --------------------------------------------------------------------------
  await test('18. AcroForm field-level /AA format/keystroke scripts and action dictionaries are sanitized', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 500]);
    attachMockEmbeddedFont(doc, page, 'AcroFormFieldFont');

    // Create a form field with malicious /AA format calculation script
    const calcAction = doc.context.obj({
      Type: 'Action',
      S: 'JavaScript',
      JS: PDFString.of('event.value = "hacked_acroform";'),
    });
    const fieldAA = doc.context.obj({
      F: doc.context.register(calcAction),
      K: doc.context.register(calcAction),
    });

    const textField = doc.context.obj({
      FT: 'Tx',
      T: PDFString.of('UserSalaryField'),
      V: PDFString.of('$100,000'),
      AA: doc.context.register(fieldAA),
    });
    const fieldRef = doc.context.register(textField);

    const acroForm = doc.context.obj({
      Fields: doc.context.obj([fieldRef]),
    });
    doc.catalog.set(PDFName.of('AcroForm'), doc.context.register(acroForm));

    const dirtyBytes = await doc.save();

    // 1. Must fail preflight initially
    const reportBefore = await validatePdfA(dirtyBytes, 'PDF/A-2b');
    const actRule = reportBefore.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.6.1');
    assert.strictEqual(actRule?.status, 'FAIL', 'AcroForm field script must fail ISO-19005-2:6.6.1');

    // 2. Convert and sanitize
    const converted = await convertToPdfA(dirtyBytes, { stripProhibitedContent: true });
    assert.strictEqual(converted.preflightPassed, true);

    // 3. Post-conversion check: field /AA is eliminated
    const cleanDoc = await PDFDocument.load(converted.bytes);
    const cleanAcroFormRef = cleanDoc.catalog.get(PDFName.of('AcroForm'));
    assert.ok(cleanAcroFormRef);
    const cleanAcroForm = cleanDoc.context.lookup(cleanAcroFormRef) as PDFDict;
    const cleanFields = cleanDoc.context.lookup(cleanAcroForm.get(PDFName.of('Fields'))) as PDFArray;
    const cleanField = cleanDoc.context.lookup(cleanFields.get(0)) as PDFDict;
    assert.strictEqual(cleanField.has(PDFName.of('AA')), false, 'Field /AA must be deleted');

    const rawStr = new TextDecoder('latin1').decode(converted.bytes);
    assert.strictEqual(rawStr.includes('hacked_acroform'), false);
  });

  // --------------------------------------------------------------------------
  // TEST 19: Inherited Page Resources Resolution
  // --------------------------------------------------------------------------
  await test('19. Fonts defined on parent /Pages dictionary are resolved via inheritance and pass preflight', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 500]);

    // Attach font to Pages (parent) node instead of page node
    const fontStream = doc.context.stream(new Uint8Array([0, 1, 0, 0, 0, 8]), { Length: 6 });
    const fontStreamRef = doc.context.register(fontStream);
    const descriptor = doc.context.obj({
      Type: 'FontDescriptor',
      FontName: PDFName.of('InheritedPagesFont'),
      FontFile2: fontStreamRef,
    });
    const descRef = doc.context.register(descriptor);
    const fontDict = doc.context.obj({
      Type: 'Font',
      Subtype: 'TrueType',
      BaseFont: PDFName.of('InheritedPagesFont'),
      FontDescriptor: descRef,
    });
    const fontRef = doc.context.register(fontDict);

    // Set Resources on Pages parent dictionary
    const pagesDict = doc.catalog.get(PDFName.of('Pages'));
    const pagesObj = doc.context.lookup(pagesDict) as PDFDict;
    pagesObj.set(
      PDFName.of('Resources'),
      doc.context.obj({
        Font: doc.context.obj({ FInherited: fontRef }),
      })
    );

    // Ensure page.node has NO /Resources dictionary
    page.node.delete(PDFName.of('Resources'));

    // Add content stream referencing /FInherited
    const contentStream = doc.context.stream(
      new TextEncoder().encode(`BT /FInherited 12 Tf 50 400 Td (Inherited font text) Tj ET`)
    );
    page.node.set(PDFName.of('Contents'), doc.context.register(contentStream));

    const inheritedBytes = await doc.save();

    // Convert to PDF/A
    const converted = await convertToPdfA(inheritedBytes);
    assert.strictEqual(converted.preflightPassed, true);

    // Validate: Clause 6.2.11 must pass because font is resolved through page hierarchy
    const report = await validatePdfA(converted.bytes, 'PDF/A-2b');
    const fontRule = report.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.2.11');
    assert.strictEqual(fontRule?.status, 'PASS', 'Inherited font must be validated and pass');
  });

  // --------------------------------------------------------------------------
  // TEST 20: 0-Byte Corrupt Font Program Stream Rejection
  // --------------------------------------------------------------------------
  await test('20. Font descriptor referencing a 0-byte font program stream fails ISO 19005-2:6.2.11', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 500]);

    // Attach font with 0-byte stream (corrupt / dummy font descriptor)
    const emptyFontStream = doc.context.stream(new Uint8Array(0), { Length: 0 });
    const emptyStreamRef = doc.context.register(emptyFontStream);
    const descriptor = doc.context.obj({
      Type: 'FontDescriptor',
      FontName: PDFName.of('ZeroByteDummyFont'),
      FontFile2: emptyStreamRef,
    });
    const descRef = doc.context.register(descriptor);
    const fontDict = doc.context.obj({
      Type: 'Font',
      Subtype: 'TrueType',
      BaseFont: PDFName.of('ZeroByteDummyFont'),
      FontDescriptor: descRef,
    });
    const fontRef = doc.context.register(fontDict);
    page.node.set(
      PDFName.of('Resources'),
      doc.context.obj({
        Font: doc.context.obj({ FZero: fontRef }),
      })
    );

    const contentStream = doc.context.stream(
      new TextEncoder().encode(`BT /FZero 12 Tf 50 400 Td (Visible text using 0-byte font) Tj ET`)
    );
    page.node.set(PDFName.of('Contents'), doc.context.register(contentStream));

    const zeroFontBytes = await doc.save();

    // Validator must detect 0-byte font stream and report FAIL
    const report = await validatePdfA(zeroFontBytes, 'PDF/A-2b');
    const fontRule = report.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.2.11');
    assert.strictEqual(fontRule?.status, 'FAIL', '0-byte font stream must fail embedding validation');
    assert.strictEqual(report.overallStatus, 'FAILED');
  });

  console.log(`\n================================================================`);
  console.log(` AUDIT COMPLETE: ${passed} of ${total} tests passed (${Math.round((passed / total) * 100)}%)`);
  if (passed < total) {
    process.exit(1);
  }
}

runPdfAValidationSuite().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
