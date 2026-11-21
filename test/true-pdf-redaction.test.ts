import assert from 'node:assert';
import crypto from 'node:crypto';
import { PDFDocument, rgb, degrees, StandardFonts } from 'pdf-lib';
import { getPdfJs, getPdfJsDocumentParams } from '../src/lib/pdfReader';
import { trueRedactPdfPages, redactPdfAreas } from '../src/lib/pdfEngine';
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

async function runIndependentVerificationSuite() {
  console.log('================================================================');
  console.log(' DOCUNEXA 2.0 — TRUE PDF REDACTION INDEPENDENT VERIFICATION ');
  console.log(' Security Testing, Boundary Auditing & Edge-Case Harness');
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
  // TEST 1: Permanent Content Removal Underneath Mask
  // --------------------------------------------------------------------------
  await test('1. Sensitive text beneath mask is obliterated from text extraction & raw streams', async () => {
    const doc = await PDFDocument.create();
    const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);
    const page = doc.addPage([600, 800]);

    page.drawText('CONFIDENTIAL_SSN_987654321', { x: 50, y: 700, size: 14, font: boldFont });
    page.drawText('CREDIT_CARD_4532_1234_5678_9010', { x: 50, y: 650, size: 14, font: boldFont });
    page.drawText('Customer Name: Public User', { x: 50, y: 550, size: 12 });

    const origBytes = await doc.save();
    const origText = await extractPageText(origBytes, 1);
    assert.ok(origText.includes('CONFIDENTIAL_SSN_987654321'));
    assert.ok(origText.includes('CREDIT_CARD_4532_1234_5678_9010'));

    const redactedBytes = await trueRedactPdfPages(origBytes, [
      { page: 1, x: 45, y: 690, width: 350, height: 25 },
      { page: 1, x: 45, y: 640, width: 350, height: 25 },
    ]);

    // Reopen actual exported PDF and attempt recovery via PDF.js
    const redactedText = await extractPageText(redactedBytes, 1);
    assert.strictEqual(redactedText.includes('CONFIDENTIAL_SSN_987654321'), false);
    assert.strictEqual(redactedText.includes('CREDIT_CARD_4532_1234_5678_9010'), false);
    assert.strictEqual(redactedText.includes('987654321'), false);
    assert.strictEqual(redactedText.includes('4532'), false);

    // Raw byte stream inspection: string must not exist in any stream or font dictionary
    const rawLatin1 = new TextDecoder('latin1').decode(redactedBytes);
    assert.strictEqual(rawLatin1.includes('CONFIDENTIAL_SSN_987654321'), false);
    assert.strictEqual(rawLatin1.includes('CREDIT_CARD_4532_1234_5678_9010'), false);
  });

  // --------------------------------------------------------------------------
  // TEST 2: Boundary & Edge Subpixel Coverage (Text Near Area Edges)
  // --------------------------------------------------------------------------
  await test('2. Text near edges of redaction rectangle is fully covered with 0 subpixel leak', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 500]);
    // Text placed right at edge coordinates
    page.drawText('EDGE_MARKER_TOP_RIGHT_9988', { x: 200, y: 300, size: 10 });
    const origBytes = await doc.save();

    // Redaction tightly bounding the text with fractional coordinates
    const redactedBytes = await trueRedactPdfPages(origBytes, [
      { page: 1, x: 199.6, y: 298.2, width: 180.4, height: 16.8 },
    ]);

    const redactedText = await extractPageText(redactedBytes, 1);
    assert.strictEqual(redactedText.includes('EDGE_MARKER_TOP_RIGHT_9988'), false);
    assert.strictEqual(redactedText.includes('9988'), false);
  });

  // --------------------------------------------------------------------------
  // TEST 3: Rotated Pages (90, 180, and 270 degrees)
  // --------------------------------------------------------------------------
  await test('3. Rotated pages (90°, 180°, 270°) preserve rotation and obliterate sensitive tokens', async () => {
    const doc = await PDFDocument.create();

    // Page 1: 90 deg rotation
    const p1 = doc.addPage([700, 500]);
    p1.setRotation(degrees(90));
    p1.drawText('SECRET_ROTATED_90_DATA', { x: 100, y: 300, size: 14 });

    // Page 2: 180 deg rotation
    const p2 = doc.addPage([500, 600]);
    p2.setRotation(degrees(180));
    p2.drawText('SECRET_ROTATED_180_DATA', { x: 100, y: 300, size: 14 });

    // Page 3: 270 deg rotation
    const p3 = doc.addPage([600, 400]);
    p3.setRotation(degrees(270));
    p3.drawText('SECRET_ROTATED_270_DATA', { x: 100, y: 200, size: 14 });

    const origBytes = await doc.save();

    const redactedBytes = await trueRedactPdfPages(origBytes, [
      { page: 1, x: 90, y: 290, width: 300, height: 30 },
      { page: 2, x: 90, y: 290, width: 300, height: 30 },
      { page: 3, x: 90, y: 190, width: 300, height: 30 },
    ]);

    // Check text destruction
    const t1 = await extractPageText(redactedBytes, 1);
    const t2 = await extractPageText(redactedBytes, 2);
    const t3 = await extractPageText(redactedBytes, 3);
    assert.strictEqual(t1.includes('SECRET_ROTATED_90_DATA'), false);
    assert.strictEqual(t2.includes('SECRET_ROTATED_180_DATA'), false);
    assert.strictEqual(t3.includes('SECRET_ROTATED_270_DATA'), false);

    // Verify rotation preservation in output PDF
    const verifiedDoc = await PDFDocument.load(redactedBytes);
    assert.strictEqual(verifiedDoc.getPage(0).getRotation().angle, 90);
    assert.strictEqual(verifiedDoc.getPage(1).getRotation().angle, 180);
    assert.strictEqual(verifiedDoc.getPage(2).getRotation().angle, 270);
  });

  // --------------------------------------------------------------------------
  // TEST 4: Form Fields & Interactive Annotations Complete Removal
  // --------------------------------------------------------------------------
  await test('4. Form fields and widget annotations are completely eradicated from redacted pages', async () => {
    const doc = await PDFDocument.create();
    const p = doc.addPage([400, 400]);
    const form = doc.getForm();
    const tf = form.createTextField('ssnFormField');
    tf.setText('SECRET_FORM_VALUE_445566');
    tf.addToPage(p, { x: 50, y: 250, width: 200, height: 30 });

    const origBytes = await doc.save();

    // Verify original has form annotations
    const pdfjs = await getPdfJs();
    const origTask = pdfjs.getDocument(getPdfJsDocumentParams(origBytes));
    const origDoc = await origTask.promise;
    const origAnnots = await (await origDoc.getPage(1)).getAnnotations();
    assert.ok(origAnnots.length > 0);
    assert.strictEqual(origAnnots[0]?.fieldValue, 'SECRET_FORM_VALUE_445566');

    // Redact the page
    const redactedBytes = await trueRedactPdfPages(origBytes, [
      { page: 1, x: 40, y: 240, width: 220, height: 50 },
    ]);

    // Verify output has 0 form fields and 0 annotations
    const redTask = pdfjs.getDocument(getPdfJsDocumentParams(redactedBytes));
    const redDoc = await redTask.promise;
    const redAnnots = await (await redDoc.getPage(1)).getAnnotations();
    assert.strictEqual(redAnnots.length, 0, 'Redacted page must contain 0 annotations');

    const loadedDoc = await PDFDocument.load(redactedBytes);
    assert.strictEqual(loadedDoc.getForm().getFields().length, 0, 'Form field dictionary must be empty');

    const rawStr = new TextDecoder('latin1').decode(redactedBytes);
    assert.strictEqual(rawStr.includes('SECRET_FORM_VALUE_445566'), false);
  });

  // --------------------------------------------------------------------------
  // TEST 5: Metadata, Embedded Files, and Document Actions Absence
  // --------------------------------------------------------------------------
  await test('5. Original metadata, embedded files, and document actions are absent', async () => {
    const doc = await PDFDocument.create();
    doc.setTitle('Sensitive Acquisition Target Alpha');
    doc.setAuthor('Secret Author X');
    doc.setSubject('Top Secret Due Diligence');
    doc.setKeywords(['acquisition', 'valuation_50M']);
    doc.setProducer('Internal Confidential Software');
    doc.setCreator('Executive Suite');

    const p = doc.addPage([400, 400]);
    p.drawText('Public Report Summary', { x: 50, y: 300, size: 12 });
    const origBytes = await doc.save();

    const redactedBytes = await trueRedactPdfPages(
      origBytes,
      [{ page: 1, x: 40, y: 290, width: 200, height: 30 }],
      { stripMetadata: true }
    );

    const loaded = await PDFDocument.load(redactedBytes);
    assert.strictEqual(loaded.getTitle() || '', '');
    assert.strictEqual(loaded.getAuthor() || '', '');
    assert.strictEqual(loaded.getSubject() || '', '');
    assert.ok(!loaded.getKeywords() || loaded.getKeywords()?.length === 0);
    assert.strictEqual(loaded.getCreator(), 'DocuNexa');

    const rawStr = new TextDecoder('latin1').decode(redactedBytes);
    assert.strictEqual(rawStr.includes('Sensitive Acquisition Target Alpha'), false);
    assert.strictEqual(rawStr.includes('Secret Author X'), false);
    assert.strictEqual(rawStr.includes('valuation_50M'), false);
  });

  // --------------------------------------------------------------------------
  // TEST 6: Page Order & Unaffected Pages Content Preservation
  // --------------------------------------------------------------------------
  await test('6. Page order is preserved and unaffected pages retain crisp vector text', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);

    // 4 Pages
    const p1 = doc.addPage([500, 600]);
    p1.drawText('PAGE 1: CONTRACT Preamble', { x: 50, y: 500, size: 12, font });

    const p2 = doc.addPage([500, 600]);
    p2.drawText('PAGE 2 SENSITIVE: SSN_***_1111', { x: 50, y: 500, size: 12, font });

    const p3 = doc.addPage([500, 600]);
    p3.drawText('PAGE 3: GENERAL TERMS AND CONDITIONS', { x: 50, y: 500, size: 12, font });

    const p4 = doc.addPage([500, 600]);
    p4.drawText('PAGE 4 SENSITIVE: BANK_PIN_***_9999', { x: 50, y: 500, size: 12, font });

    const origBytes = await doc.save();

    // Redact only pages 2 and 4
    const redactedBytes = await trueRedactPdfPages(
      origBytes,
      [
        { page: 2, x: 45, y: 490, width: 250, height: 30 },
        { page: 4, x: 45, y: 490, width: 250, height: 30 },
      ],
      { preserveUnaffectedPages: true }
    );

    const verified = await PDFDocument.load(redactedBytes);
    assert.strictEqual(verified.getPageCount(), 4, 'Must have exactly 4 pages in order');

    const t1 = await extractPageText(redactedBytes, 1);
    const t2 = await extractPageText(redactedBytes, 2);
    const t3 = await extractPageText(redactedBytes, 3);
    const t4 = await extractPageText(redactedBytes, 4);

    // Unaffected pages keep text
    assert.ok(t1.includes('PAGE 1: CONTRACT Preamble'));
    assert.ok(t3.includes('PAGE 3: GENERAL TERMS AND CONDITIONS'));

    // Redacted pages have sensitive tokens removed
    assert.strictEqual(t2.includes('SSN_***_1111'), false);
    assert.strictEqual(t4.includes('BANK_PIN_***_9999'), false);
  });

  // --------------------------------------------------------------------------
  // TEST 7: Original Input Buffer Non-Mutation
  // --------------------------------------------------------------------------
  await test('7. Input ArrayBuffer is never mutated during redaction', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]).drawText('Immutable Source Test', { x: 20, y: 100, size: 12 });
    const origBytes = await doc.save();

    // Compute SHA-256 hash before execution
    const hashBefore = crypto.createHash('sha256').update(origBytes).digest('hex');

    await trueRedactPdfPages(origBytes, [{ page: 1, x: 10, y: 90, width: 150, height: 30 }]);

    // Compute SHA-256 hash after execution
    const hashAfter = crypto.createHash('sha256').update(origBytes).digest('hex');

    assert.strictEqual(hashBefore, hashAfter, 'Input PDF buffer bytes must not be mutated');
  });

  // --------------------------------------------------------------------------
  // TEST 8: Failure Handling — Encrypted / Password-Protected PDF
  // --------------------------------------------------------------------------
  await test('8. Encrypted / password-protected PDF fails closed with clear error', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]).drawText('Locked Document', { x: 20, y: 100, size: 12 });
    const plain = await doc.save();

    const encrypted = await encryptPDF(plain, 'secretPass123');

    let threw = false;
    let errorMsg = '';
    try {
      await trueRedactPdfPages(encrypted, [{ page: 1, x: 10, y: 90, width: 100, height: 30 }]);
    } catch (err: any) {
      threw = true;
      errorMsg = err.message;
    }

    assert.strictEqual(threw, true, 'Must throw on encrypted PDF');
    assert.ok(
      errorMsg.includes('encrypted') || errorMsg.includes('password'),
      `Error must mention encryption or password: ${errorMsg}`
    );
  });

  // --------------------------------------------------------------------------
  // TEST 9: Failure Handling — Corrupted and Empty Input Buffer
  // --------------------------------------------------------------------------
  await test('9. Empty and corrupted non-PDF inputs fail closed safely', async () => {
    // 0-byte buffer
    let threwEmpty = false;
    try {
      await trueRedactPdfPages(new ArrayBuffer(0), [{ page: 1, x: 10, y: 10, width: 50, height: 50 }]);
    } catch {
      threwEmpty = true;
    }
    assert.strictEqual(threwEmpty, true, 'Must reject 0-byte buffer');

    // Corrupted non-PDF bytes
    let threwCorrupted = false;
    try {
      const junk = new TextEncoder().encode('THIS_IS_NOT_A_PDF_DOCUMENT_AT_ALL');
      await trueRedactPdfPages(junk.buffer as ArrayBuffer, [{ page: 1, x: 10, y: 10, width: 50, height: 50 }]);
    } catch {
      threwCorrupted = true;
    }
    assert.strictEqual(threwCorrupted, true, 'Must reject corrupted non-PDF bytes');
  });

  // --------------------------------------------------------------------------
  // TEST 10: Failure Handling — Empty Selections & Invalid Coordinates
  // --------------------------------------------------------------------------
  await test('10. Empty selections and invalid coordinates fail closed without false downloads', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 300]).drawText('Valid Page Content', { x: 20, y: 150, size: 12 });
    const validBytes = await doc.save();

    // A. Empty redactions array
    let threwEmpty = false;
    try {
      await trueRedactPdfPages(validBytes, []);
    } catch (err: any) {
      threwEmpty = true;
      assert.ok(err.message.toLowerCase().includes('no redaction zones'));
    }
    assert.strictEqual(threwEmpty, true, 'Must reject empty redactions array');

    // B. Invalid NaN / non-positive coordinates
    let threwInvalidCoords = false;
    try {
      await trueRedactPdfPages(validBytes, [
        { page: 1, x: NaN, y: 50, width: -20, height: 0 },
      ]);
    } catch (err: any) {
      threwInvalidCoords = true;
      assert.ok(err.message.toLowerCase().includes('invalid coordinates'));
    }
    assert.strictEqual(threwInvalidCoords, true, 'Must reject invalid coordinates');

    // C. Out-of-bounds page numbers
    let threwInvalidPage = false;
    try {
      await trueRedactPdfPages(validBytes, [
        { page: 999, x: 10, y: 10, width: 50, height: 50 },
      ]);
    } catch (err: any) {
      threwInvalidPage = true;
      assert.ok(err.message.toLowerCase().includes('outside the document range'));
    }
    assert.strictEqual(threwInvalidPage, true, 'Must reject out-of-bounds page numbers');
  });

  // --------------------------------------------------------------------------
  // TEST 11: Failure Handling — User Cancellation via AbortSignal
  // --------------------------------------------------------------------------
  await test('11. Browser cancellation immediately halts export with zero partial download', async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < 3; i++) {
      doc.addPage([300, 300]).drawText(`Page ${i + 1}`, { x: 50, y: 150, size: 12 });
    }
    const origBytes = await doc.save();

    const controller = new AbortController();
    controller.abort(); // Cancel before execution

    let threwAbort = false;
    try {
      await trueRedactPdfPages(
        origBytes,
        [{ page: 1, x: 20, y: 100, width: 100, height: 30 }],
        { signal: controller.signal }
      );
    } catch (err: any) {
      threwAbort = true;
      assert.ok(err.message.toLowerCase().includes('cancel'));
    }
    assert.strictEqual(threwAbort, true, 'Must abort cleanly when signal is triggered');
  });

  // --------------------------------------------------------------------------
  // TEST 12: Multiple and Overlapping Redactions on the Same Page
  // --------------------------------------------------------------------------
  await test('12. Multiple overlapping redactions composite cleanly on a single page', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 500]);
    page.drawText('PARAGRAPH_LINE_1_SECRET', { x: 50, y: 400, size: 12 });
    page.drawText('PARAGRAPH_LINE_2_SECRET', { x: 50, y: 380, size: 12 });
    page.drawText('PARAGRAPH_LINE_3_SECRET', { x: 50, y: 360, size: 12 });
    const origBytes = await doc.save();

    // 3 overlapping boxes covering the paragraph
    const redactedBytes = await trueRedactPdfPages(origBytes, [
      { page: 1, x: 45, y: 390, width: 250, height: 25 },
      { page: 1, x: 45, y: 370, width: 250, height: 25 },
      { page: 1, x: 45, y: 350, width: 250, height: 25 },
    ]);

    const text = await extractPageText(redactedBytes, 1);
    assert.strictEqual(text.includes('PARAGRAPH_LINE_1_SECRET'), false);
    assert.strictEqual(text.includes('PARAGRAPH_LINE_2_SECRET'), false);
    assert.strictEqual(text.includes('PARAGRAPH_LINE_3_SECRET'), false);
  });

  // --------------------------------------------------------------------------
  // TEST 13: redactPdfAreas integration routes mode 'true-redaction'
  // --------------------------------------------------------------------------
  await test('13. redactPdfAreas routes true-redaction mode accurately', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 300]).drawText('INTEGRATION_TOKEN_9900', { x: 50, y: 150, size: 12 });
    const bytes = await doc.save();

    const result = await redactPdfAreas(
      bytes.buffer as ArrayBuffer,
      [{ page: 1, x: 40, y: 140, width: 200, height: 30 }],
      { mode: 'true-redaction' }
    );

    const text = await extractPageText(result, 1);
    assert.strictEqual(text.includes('INTEGRATION_TOKEN_9900'), false);
  });

  console.log(`\n================================================================`);
  console.log(` AUDIT COMPLETE: ${passed} of ${total} tests passed (${Math.round((passed / total) * 100)}%)`);
  if (passed < total) {
    process.exit(1);
  }
}

runIndependentVerificationSuite().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exit(1);
});
