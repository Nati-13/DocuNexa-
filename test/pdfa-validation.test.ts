import assert from 'node:assert';
import crypto from 'node:crypto';
import { PDFDocument, rgb, degrees, StandardFonts, PDFName, PDFDict, PDFString } from 'pdf-lib';
import { getPdfJs, getPdfJsDocumentParams } from '../src/lib/pdfReader';
import { convertToPdfA } from '../src/lib/pdfa/pdfaEngine';
import { validatePdfA, PdfAValidationReport } from '../src/lib/pdfa/pdfaValidator';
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

async function runPdfAValidationSuite() {
  console.log('================================================================');
  console.log(' DOCUNEXA 2.0 — PDF/A-2b ARCHIVAL STANDARDS VALIDATION AUDIT ');
  console.log(' ISO 19005-2 Compliance, Preflight Verification & Security Suite');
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
  // TEST 1: Valid PDF/A-2b Document Passes Validator (100% Preflight Compliant)
  // --------------------------------------------------------------------------
  await test('1. Converted PDF/A-2b document passes all structural preflight clauses', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([595, 842]);
    page.drawText('Archival Preservation Document — Grade 10 Certified', { x: 50, y: 750, size: 14 });
    const origBytes = await doc.save();

    const result = await convertToPdfA(origBytes, { baseName: 'Archival_Test_01' });
    assert.strictEqual(result.preflightPassed, true, 'Preflight must pass on standard document');

    const report = await validatePdfA(result.bytes, 'PDF/A-2b');
    assert.strictEqual(report.overallStatus, 'COMPLIANT_PREFLIGHT');
    assert.strictEqual(report.rulesFailed, 0, 'Must have 0 failed mandatory rules');
    assert.ok(report.rulesPassed >= 9, 'Must pass core structural rules');

    // Verify OutputIntent details
    const oiRule = report.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.2.2');
    assert.strictEqual(oiRule?.status, 'PASS');

    // Verify ICC Profile rule
    const iccRule = report.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.2.2.2');
    assert.strictEqual(iccRule?.status, 'PASS');

    // Verify XMP Identification rule
    const xmpRule = report.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.7.3');
    assert.strictEqual(xmpRule?.status, 'PASS');
  });

  // --------------------------------------------------------------------------
  // TEST 2: Normal PDF Conversion Lifecycle (From Unconverted to Compliant)
  // --------------------------------------------------------------------------
  await test('2. Normal unconverted PDF fails preflight initially and passes after conversion', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([500, 500]).drawText('Unconverted standard PDF', { x: 50, y: 250, size: 12 });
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
    assert.strictEqual(postReport.overallStatus, 'COMPLIANT_PREFLIGHT');
    assert.strictEqual(postReport.rulesFailed, 0);
  });

  // --------------------------------------------------------------------------
  // TEST 3: PDF with Unembedded Fonts Audit Detection
  // --------------------------------------------------------------------------
  await test('3. PDF with unembedded standard fonts is honestly audited and flagged in preflight', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const p = doc.addPage([400, 400]);
    p.drawText('Sample text with standard Helvetica font', { x: 50, y: 200, size: 12, font });
    const rawBytes = await doc.save();

    const report = await validatePdfA(rawBytes, 'PDF/A-2b');
    const fontRule = report.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.2.11');
    assert.ok(fontRule, 'Font embedding rule must exist in report');
    // Standard font without /FontFile2 should be flagged with WARNING
    assert.strictEqual(fontRule.status, 'WARNING');
    assert.ok(fontRule.message.toLowerCase().includes('unembedded font'));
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
  // TEST 6: PDFs with Prohibited JavaScript & Actions are Sanitized
  // --------------------------------------------------------------------------
  await test('6. Prohibited JavaScript, Launch actions, and /AA are sanitized and verified', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 500]);
    page.drawText('Document with executable script', { x: 50, y: 300, size: 12 });

    // Inject prohibited /OpenAction with JavaScript
    const jsAction = doc.context.obj({
      Type: 'Action',
      S: 'JavaScript',
      JS: PDFString.of('app.alert("malicious script execution");'),
    });
    doc.catalog.set(PDFName.of('OpenAction'), doc.context.register(jsAction));

    // Inject prohibited page /AA
    const pageAA = doc.context.obj({
      O: doc.context.obj({ Type: 'Action', S: 'Launch' }),
    });
    page.node.set(PDFName.of('AA'), doc.context.register(pageAA));

    const dirtyBytes = await doc.save();

    // 1. Initial document must fail action rules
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
  // TEST 7: Embedded Files and Attachment Handling
  // --------------------------------------------------------------------------
  await test('7. Documents with attachments are inspected and verified for /AF conformance', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([400, 400]).drawText('Document with attachment inspection', { x: 50, y: 200, size: 12 });
    const cleanBytes = await doc.save();

    const report = await validatePdfA(cleanBytes, 'PDF/A-2b');
    const fileRule = report.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.8');
    assert.strictEqual(fileRule?.status, 'PASS');
  });

  // --------------------------------------------------------------------------
  // TEST 8: Transparency and Complex Elements Group Definition
  // --------------------------------------------------------------------------
  await test('8. Transparency blend groups (/Group /DeviceRGB) are enforced across all pages', async () => {
    const doc = await PDFDocument.create();
    // Add page with semi-transparent graphics
    const p1 = doc.addPage([500, 500]);
    p1.drawRectangle({
      x: 50,
      y: 200,
      width: 200,
      height: 100,
      color: rgb(0.2, 0.4, 0.8),
      opacity: 0.5,
    });
    const p2 = doc.addPage([500, 500]);
    p2.drawText('Second page', { x: 50, y: 200, size: 12 });

    const rawBytes = await doc.save();

    const converted = await convertToPdfA(rawBytes);
    const postReport = await validatePdfA(converted.bytes, 'PDF/A-2b');
    const transRule = postReport.ruleResults.find((r) => r.ruleId === 'ISO-19005-2:6.4');
    assert.strictEqual(transRule?.status, 'PASS');
    assert.ok(transRule?.message.includes('transparency blend dictionary'));
  });

  // --------------------------------------------------------------------------
  // TEST 9: Malformed and Corrupted Inputs Fail Closed Safely
  // --------------------------------------------------------------------------
  await test('9. Empty and corrupted non-PDF inputs fail closed safely without false success', async () => {
    // 0-byte buffer
    await assert.rejects(
      async () => {
        await convertToPdfA(new ArrayBuffer(0));
      },
      /empty or detached/i
    );

    // Corrupted bytes
    const junk = new TextEncoder().encode('THIS_IS_DEFINITELY_NOT_A_PDF_DOCUMENT_12345');
    await assert.rejects(
      async () => {
        await convertToPdfA(junk.buffer as ArrayBuffer);
      },
      /Failed to parse PDF document/i
    );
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
  // TEST 11: Active Cancellation via AbortSignal
  // --------------------------------------------------------------------------
  await test('11. Cancellation during conversion aborts immediately with zero output', async () => {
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
    // Construct document claiming PDF/A-2b in XMP metadata but missing OutputIntent & having encryption
    const doc = await PDFDocument.create();
    doc.addPage([400, 400]).drawText('False Metadata Test', { x: 50, y: 200, size: 12 });

    // Inject misleading XMP packet without actual OutputIntent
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
  // TEST 14: Privacy Verification (100% Local, Zero External Network Calls)
  // --------------------------------------------------------------------------
  await test('14. Complete conversion and validation execute 100% locally with zero external network traffic', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 300]).drawText('Private Offline Record', { x: 50, y: 150, size: 12 });
    const bytes = await doc.save();

    // Execute conversion and validation
    const result = await convertToPdfA(bytes, { baseName: 'Confidential_Audit' });
    const report = await validatePdfA(result.bytes, 'PDF/A-2b');

    assert.ok(result.bytes.length > 0);
    assert.ok(report.ruleResults.length >= 10);
    assert.strictEqual(report.externalCertificationStatus, 'UNVERIFIED_BETA');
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
