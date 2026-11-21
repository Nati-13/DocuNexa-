import assert from 'node:assert';
import crypto from 'node:crypto';
import { PDFDocument, rgb, degrees, StandardFonts } from 'pdf-lib';
import { getPdfJs, getPdfJsDocumentParams } from '../src/lib/pdfReader';
import {
  trueRedactPdfPages,
  redactPdfAreas,
  createPlatformCanvas,
  MAX_CANVAS_DIMENSION,
  MAX_CANVAS_PIXELS,
} from '../src/lib/pdfEngine';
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

async function renderExportedPageToCanvas(pdfBytes: Uint8Array, pageNumber: number, scale = 2.0) {
  const pdfjs = await getPdfJs();
  const task = pdfjs.getDocument(getPdfJsDocumentParams(pdfBytes));
  const doc = await task.promise;
  const page = await doc.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const platform = await createPlatformCanvas(viewport.width, viewport.height);
  const ctx = platform.ctx;

  await page.render({
    canvasContext: ctx,
    viewport,
  }).promise;

  return { platform, viewport, doc };
}

async function runIndependentVerificationSuite() {
  console.log('================================================================');
  console.log(' DOCUNEXA 2.0 — TRUE PDF REDACTION CRITICAL SECURITY AUDIT ');
  console.log(' Fail-Closed Validation, Pixel Integrity & Edge-Case Harness');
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
    page.drawText('EDGE_MARKER_TOP_RIGHT_9988', { x: 200, y: 300, size: 10 });
    const origBytes = await doc.save();

    const redactedBytes = await trueRedactPdfPages(origBytes, [
      { page: 1, x: 199.6, y: 298.2, width: 180.4, height: 16.8 },
    ]);

    const redactedText = await extractPageText(redactedBytes, 1);
    assert.strictEqual(redactedText.includes('EDGE_MARKER_TOP_RIGHT_9988'), false);
    assert.strictEqual(redactedText.includes('9988'), false);
  });

  // --------------------------------------------------------------------------
  // TEST 3: CRITICAL FAIL-CLOSED VALIDATION: Mixed Valid + Invalid Zones in Different Orders
  // --------------------------------------------------------------------------
  await test('3. One valid + one invalid zone rejects the entire operation (All-or-Nothing Fail-Closed)', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([500, 500]).drawText('Confidential Token 12345', { x: 50, y: 250, size: 12 });
    doc.addPage([500, 500]).drawText('Confidential Token 67890', { x: 50, y: 250, size: 12 });
    const origBytes = await doc.save();

    const validZoneA = { page: 1, x: 45, y: 240, width: 200, height: 30 };
    const validZoneB = { page: 2, x: 45, y: 240, width: 200, height: 30 };
    const invalidZoneOutOfBounds = { page: 1, x: 450, y: 240, width: 200, height: 30 }; // extends to 650 > 500

    // Order 1: Valid first, then invalid
    let threwOrder1 = false;
    let errOrder1 = '';
    try {
      await trueRedactPdfPages(origBytes, [validZoneA, invalidZoneOutOfBounds]);
    } catch (err: any) {
      threwOrder1 = true;
      errOrder1 = err.message;
    }
    assert.strictEqual(threwOrder1, true, 'Must reject [valid, invalid] array');
    assert.ok(errOrder1.includes('index 1'), `Error must mention invalid index 1: ${errOrder1}`);

    // Order 2: Invalid first, then valid
    let threwOrder2 = false;
    let errOrder2 = '';
    try {
      await trueRedactPdfPages(origBytes, [invalidZoneOutOfBounds, validZoneA]);
    } catch (err: any) {
      threwOrder2 = true;
      errOrder2 = err.message;
    }
    assert.strictEqual(threwOrder2, true, 'Must reject [invalid, valid] array');
    assert.ok(errOrder2.includes('index 0'), `Error must mention invalid index 0: ${errOrder2}`);

    // Order 3: Valid, invalid, valid
    let threwOrder3 = false;
    let errOrder3 = '';
    try {
      await trueRedactPdfPages(origBytes, [validZoneA, invalidZoneOutOfBounds, validZoneB]);
    } catch (err: any) {
      threwOrder3 = true;
      errOrder3 = err.message;
    }
    assert.strictEqual(threwOrder3, true, 'Must reject [valid, invalid, valid] array');
    assert.ok(errOrder3.includes('index 1'), `Error must mention invalid index 1: ${errOrder3}`);
  });

  // --------------------------------------------------------------------------
  // TEST 4: Null, NaN, Infinity, Non-Positive Dimensions, and Overflow Rejection
  // --------------------------------------------------------------------------
  await test('4. Null, NaN, Infinity, non-positive dimensions, and overflowing coordinates are rejected', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([400, 400]).drawText('Data', { x: 50, y: 200, size: 12 });
    const bytes = await doc.save();

    // A. Null entry
    await assert.rejects(
      async () => {
        await trueRedactPdfPages(bytes, [null as any]);
      },
      /null, undefined/i,
      'Must reject null zone'
    );

    // B. NaN coordinate
    await assert.rejects(
      async () => {
        await trueRedactPdfPages(bytes, [{ page: 1, x: NaN, y: 100, width: 50, height: 50 }]);
      },
      /finite numbers/i,
      'Must reject NaN coordinate'
    );

    // C. Infinity coordinate
    await assert.rejects(
      async () => {
        await trueRedactPdfPages(bytes, [{ page: 1, x: 50, y: Infinity, width: 50, height: 50 }]);
      },
      /finite numbers/i,
      'Must reject Infinity coordinate'
    );

    // D. Non-positive width
    await assert.rejects(
      async () => {
        await trueRedactPdfPages(bytes, [{ page: 1, x: 50, y: 50, width: 0, height: 50 }]);
      },
      /strictly positive/i,
      'Must reject zero width'
    );

    // E. Negative height
    await assert.rejects(
      async () => {
        await trueRedactPdfPages(bytes, [{ page: 1, x: 50, y: 50, width: 50, height: -10 }]);
      },
      /strictly positive/i,
      'Must reject negative height'
    );

    // F. Coordinate overflow (e.g. 500,000 pt)
    await assert.rejects(
      async () => {
        await trueRedactPdfPages(bytes, [{ page: 1, x: 500000, y: 50, width: 50, height: 50 }]);
      },
      /exceed maximum allowable limit/i,
      'Must reject coordinate overflow'
    );
  });

  // --------------------------------------------------------------------------
  // TEST 5: Out-of-Page and Non-Intersecting Rectangles Rejection
  // --------------------------------------------------------------------------
  await test('5. Out-of-page and non-intersecting rectangles are strictly rejected', async () => {
    const doc = await PDFDocument.create();
    // 500 x 500 pt page
    doc.addPage([500, 500]).drawText('Boundary Test', { x: 50, y: 250, size: 12 });
    const bytes = await doc.save();

    // A. Non-intersecting (completely to the right of the page: x=600..700 on 500pt page)
    await assert.rejects(
      async () => {
        await trueRedactPdfPages(bytes, [{ page: 1, x: 600, y: 100, width: 100, height: 50 }]);
      },
      /does not intersect/i,
      'Must reject non-intersecting rectangle'
    );

    // B. Slightly oversized (x=450, width=80 -> x+w=530 > 500)
    await assert.rejects(
      async () => {
        await trueRedactPdfPages(bytes, [{ page: 1, x: 450, y: 100, width: 80, height: 50 }]);
      },
      /extends beyond page/i,
      'Must reject rectangle overflowing right page boundary'
    );

    // C. Extending below bottom edge (y = -10)
    await assert.rejects(
      async () => {
        await trueRedactPdfPages(bytes, [{ page: 1, x: 50, y: -10, width: 100, height: 50 }]);
      },
      /extends beyond page/i,
      'Must reject rectangle below bottom page boundary'
    );

    // D. Extending above top edge (y = 480, height = 50 -> y+h=530 > 500)
    await assert.rejects(
      async () => {
        await trueRedactPdfPages(bytes, [{ page: 1, x: 50, y: 480, width: 100, height: 50 }]);
      },
      /extends beyond page/i,
      'Must reject rectangle above top page boundary'
    );
  });

  // --------------------------------------------------------------------------
  // TEST 6: Encryption Detection Failure & Encrypted PDFs Fail Closed
  // --------------------------------------------------------------------------
  await test('6. Encrypted PDFs and encryption detector failures abort processing safely', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 300]).drawText('Secret Content', { x: 50, y: 150, size: 12 });
    const plainBytes = await doc.save();

    // A. Real AES encrypted PDF fails closed
    const encrypted = await encryptPDF(plainBytes, 'PassWord_1234');
    let threwRealEnc = false;
    let msgRealEnc = '';
    try {
      await trueRedactPdfPages(encrypted, [{ page: 1, x: 20, y: 100, width: 100, height: 30 }]);
    } catch (err: any) {
      threwRealEnc = true;
      msgRealEnc = err.message;
    }
    assert.strictEqual(threwRealEnc, true, 'Encrypted PDF must fail closed');
    assert.ok(msgRealEnc.includes('encrypted') || msgRealEnc.includes('password'));

    // B. Simulated encryption subsystem failure aborts processing
    let threwDetFail = false;
    let msgDetFail = '';
    try {
      await trueRedactPdfPages(
        plainBytes,
        [{ page: 1, x: 20, y: 100, width: 100, height: 30 }],
        {
          _encryptionChecker: async () => {
            throw new Error('Simulated crypto detector hardware failure');
          },
        }
      );
    } catch (err: any) {
      threwDetFail = true;
      msgDetFail = err.message;
    }
    assert.strictEqual(threwDetFail, true, 'Detector failure must abort processing');
    assert.ok(msgDetFail.includes('Failed to verify PDF encryption status'), `Must have clear error: ${msgDetFail}`);
    assert.ok(msgDetFail.includes('Simulated crypto detector hardware failure'));
  });

  // --------------------------------------------------------------------------
  // TEST 7: Forensic Pixel Inspection: Exported PDF Contains 100% Opaque Black Pixels
  // --------------------------------------------------------------------------
  await test('7. Exported PDF contains actual opaque black pixels in redaction zone and white background outside', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([400, 400]);
    // Draw text inside the redaction area
    page.drawText('PRIVATE_TOKEN_PIXEL_INSPECT', { x: 50, y: 200, size: 12 });
    const origBytes = await doc.save();

    // Redact [x: 40, y: 190, width: 250, height: 30]
    const redactedBytes = await trueRedactPdfPages(origBytes, [
      { page: 1, x: 40, y: 190, width: 250, height: 30 },
    ]);

    // Render exported PDF back to canvas to sample output pixels directly
    const { platform, viewport, doc: loadedPdfJsDoc } = await renderExportedPageToCanvas(redactedBytes, 1, 2.0);

    try {
      const ctx = platform.ctx;

      // Sample center of redacted rectangle:
      // Redaction zone in PDF points: center is (40 + 125 = 165, 190 + 15 = 205)
      // Convert to viewport pixel coordinates
      const centerPixel = viewport.convertToViewportPoint(165, 205);
      const pxX = Math.round(centerPixel[0]);
      const pxY = Math.round(centerPixel[1]);

      const redactedPixel = ctx.getImageData(pxX, pxY, 1, 1).data;
      // Redaction mask must be solid black (r: 0, g: 0, b: 0, a: 255)
      assert.strictEqual(redactedPixel[0], 0, 'Redacted pixel red component must be 0');
      assert.strictEqual(redactedPixel[1], 0, 'Redacted pixel green component must be 0');
      assert.strictEqual(redactedPixel[2], 0, 'Redacted pixel blue component must be 0');
      assert.strictEqual(redactedPixel[3], 255, 'Redacted pixel alpha component must be 255 (fully opaque)');

      // Sample outside the redacted rectangle (e.g. top margin: PDF point (165, 380))
      const outsidePixelPoint = viewport.convertToViewportPoint(165, 380);
      const outPxX = Math.round(outsidePixelPoint[0]);
      const outPxY = Math.round(outsidePixelPoint[1]);
      const outsidePixel = ctx.getImageData(outPxX, outPxY, 1, 1).data;

      // Background outside should be white
      assert.ok(outsidePixel[0] >= 250, 'Background pixel red component must be white (~255)');
      assert.ok(outsidePixel[1] >= 250, 'Background pixel green component must be white (~255)');
      assert.ok(outsidePixel[2] >= 250, 'Background pixel blue component must be white (~255)');
    } finally {
      platform.dispose();
      if (typeof loadedPdfJsDoc.destroy === 'function') {
        await loadedPdfJsDoc.destroy();
      }
    }
  });

  // --------------------------------------------------------------------------
  // TEST 8: Form Fields & Interactive Annotations Complete Removal
  // --------------------------------------------------------------------------
  await test('8. Form fields and widget annotations are completely eradicated from redacted pages', async () => {
    const doc = await PDFDocument.create();
    const p = doc.addPage([400, 400]);
    const form = doc.getForm();
    const tf = form.createTextField('ssnFormField');
    tf.setText('SECRET_FORM_VALUE_445566');
    tf.addToPage(p, { x: 50, y: 250, width: 200, height: 30 });

    const origBytes = await doc.save();

    const redactedBytes = await trueRedactPdfPages(origBytes, [
      { page: 1, x: 40, y: 240, width: 220, height: 50 },
    ]);

    const pdfjs = await getPdfJs();
    const redTask = pdfjs.getDocument(getPdfJsDocumentParams(redactedBytes));
    const redDoc = await redTask.promise;
    const redAnnots = await (await redDoc.getPage(1)).getAnnotations();
    assert.strictEqual(redAnnots.length, 0, 'Redacted page must contain 0 annotations');
    if (typeof redDoc.destroy === 'function') {
      await redDoc.destroy();
    }

    const loadedDoc = await PDFDocument.load(redactedBytes);
    assert.strictEqual(loadedDoc.getForm().getFields().length, 0, 'Form field dictionary must be empty');

    const rawStr = new TextDecoder('latin1').decode(redactedBytes);
    assert.strictEqual(rawStr.includes('SECRET_FORM_VALUE_445566'), false);
  });

  // --------------------------------------------------------------------------
  // TEST 9: Metadata, Embedded Files, and Document Actions Absence
  // --------------------------------------------------------------------------
  await test('9. Original metadata, embedded files, and document actions are absent', async () => {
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
  // TEST 10: Page Order & Unaffected Pages Content Preservation
  // --------------------------------------------------------------------------
  await test('10. Page order is preserved and unaffected pages retain crisp vector text', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);

    const p1 = doc.addPage([500, 600]);
    p1.drawText('PAGE 1: CONTRACT Preamble', { x: 50, y: 500, size: 12, font });

    const p2 = doc.addPage([500, 600]);
    p2.drawText('PAGE 2 SENSITIVE: SSN_***_1111', { x: 50, y: 500, size: 12, font });

    const p3 = doc.addPage([500, 600]);
    p3.drawText('PAGE 3: GENERAL TERMS AND CONDITIONS', { x: 50, y: 500, size: 12, font });

    const p4 = doc.addPage([500, 600]);
    p4.drawText('PAGE 4 SENSITIVE: BANK_PIN_***_9999', { x: 50, y: 500, size: 12, font });

    const origBytes = await doc.save();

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

    assert.ok(t1.includes('PAGE 1: CONTRACT Preamble'));
    assert.ok(t3.includes('PAGE 3: GENERAL TERMS AND CONDITIONS'));
    assert.strictEqual(t2.includes('SSN_***_1111'), false);
    assert.strictEqual(t4.includes('BANK_PIN_***_9999'), false);
  });

  // --------------------------------------------------------------------------
  // TEST 11: Rotated Pages (90, 180, and 270 degrees)
  // --------------------------------------------------------------------------
  await test('11. Rotated pages (90°, 180°, 270°) preserve rotation and obliterate sensitive tokens', async () => {
    const doc = await PDFDocument.create();

    const p1 = doc.addPage([700, 500]);
    p1.setRotation(degrees(90));
    p1.drawText('SECRET_ROTATED_90_DATA', { x: 100, y: 300, size: 14 });

    const p2 = doc.addPage([500, 600]);
    p2.setRotation(degrees(180));
    p2.drawText('SECRET_ROTATED_180_DATA', { x: 100, y: 300, size: 14 });

    const p3 = doc.addPage([600, 400]);
    p3.setRotation(degrees(270));
    p3.drawText('SECRET_ROTATED_270_DATA', { x: 100, y: 200, size: 14 });

    const origBytes = await doc.save();

    const redactedBytes = await trueRedactPdfPages(origBytes, [
      { page: 1, x: 90, y: 290, width: 300, height: 30 },
      { page: 2, x: 90, y: 290, width: 300, height: 30 },
      { page: 3, x: 90, y: 190, width: 300, height: 30 },
    ]);

    const t1 = await extractPageText(redactedBytes, 1);
    const t2 = await extractPageText(redactedBytes, 2);
    const t3 = await extractPageText(redactedBytes, 3);
    assert.strictEqual(t1.includes('SECRET_ROTATED_90_DATA'), false);
    assert.strictEqual(t2.includes('SECRET_ROTATED_180_DATA'), false);
    assert.strictEqual(t3.includes('SECRET_ROTATED_270_DATA'), false);

    const verifiedDoc = await PDFDocument.load(redactedBytes);
    assert.strictEqual(verifiedDoc.getPage(0).getRotation().angle, 90);
    assert.strictEqual(verifiedDoc.getPage(1).getRotation().angle, 180);
    assert.strictEqual(verifiedDoc.getPage(2).getRotation().angle, 270);
  });

  // --------------------------------------------------------------------------
  // TEST 12: Cancellation During Active Processing Produces Zero Output
  // --------------------------------------------------------------------------
  await test('12. Cancellation during active processing aborts execution with zero partial output', async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < 4; i++) {
      doc.addPage([400, 400]).drawText(`Multi-page doc page ${i + 1}`, { x: 50, y: 200, size: 12 });
    }
    const origBytes = await doc.save();

    const controller = new AbortController();

    // Trigger abort while processing page 1
    let abortedDuringRun = false;
    try {
      await trueRedactPdfPages(
        origBytes,
        [
          { page: 1, x: 40, y: 190, width: 200, height: 30 },
          { page: 2, x: 40, y: 190, width: 200, height: 30 },
          { page: 3, x: 40, y: 190, width: 200, height: 30 },
          { page: 4, x: 40, y: 190, width: 200, height: 30 },
        ],
        {
          signal: controller.signal,
          onProgress: (current) => {
            if (current >= 1) {
              controller.abort();
            }
          },
        }
      );
    } catch (err: any) {
      abortedDuringRun = true;
      assert.strictEqual(err.name, 'AbortError');
      assert.ok(err.message.includes('cancelled'));
    }

    assert.strictEqual(abortedDuringRun, true, 'Processing must abort with AbortError and return zero output');
  });

  // --------------------------------------------------------------------------
  // TEST 13: Large Canvas Safe Limits Protection
  // --------------------------------------------------------------------------
  await test('13. Excessive canvas allocation requests fail safely with understandable limits message', async () => {
    // Test direct canvas allocation bounds
    await assert.rejects(
      async () => {
        await createPlatformCanvas(MAX_CANVAS_DIMENSION + 10, 100);
      },
      /exceeds safe limit/i,
      'Must reject width exceeding MAX_CANVAS_DIMENSION'
    );

    await assert.rejects(
      async () => {
        await createPlatformCanvas(100, MAX_CANVAS_DIMENSION + 10);
      },
      /exceeds safe limit/i,
      'Must reject height exceeding MAX_CANVAS_DIMENSION'
    );

    await assert.rejects(
      async () => {
        // 10,000 x 10,000 = 100,000,000 pixels > 67,108,864 MAX_CANVAS_PIXELS
        await createPlatformCanvas(10000, 10000);
      },
      /exceeds safe limit of 67,108,864 pixels/i,
      'Must reject total pixel count exceeding MAX_CANVAS_PIXELS'
    );
  });

  // --------------------------------------------------------------------------
  // TEST 14: Input Buffer Non-Mutation
  // --------------------------------------------------------------------------
  await test('14. Input ArrayBuffer is never mutated during redaction', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]).drawText('Immutable Source Test', { x: 20, y: 100, size: 12 });
    const origBytes = await doc.save();

    const hashBefore = crypto.createHash('sha256').update(origBytes).digest('hex');
    await trueRedactPdfPages(origBytes, [{ page: 1, x: 10, y: 90, width: 150, height: 30 }]);
    const hashAfter = crypto.createHash('sha256').update(origBytes).digest('hex');

    assert.strictEqual(hashBefore, hashAfter, 'Input PDF buffer bytes must not be mutated');
  });

  // --------------------------------------------------------------------------
  // TEST 15: Corrupted and Empty Input Buffer Fails Closed
  // --------------------------------------------------------------------------
  await test('15. Empty and corrupted non-PDF inputs fail closed safely', async () => {
    await assert.rejects(
      async () => {
        await trueRedactPdfPages(new ArrayBuffer(0), [{ page: 1, x: 10, y: 10, width: 50, height: 50 }]);
      },
      /empty or detached/i
    );

    const junk = new TextEncoder().encode('THIS_IS_NOT_A_PDF_DOCUMENT_AT_ALL');
    await assert.rejects(
      async () => {
        await trueRedactPdfPages(junk.buffer as ArrayBuffer, [{ page: 1, x: 10, y: 10, width: 50, height: 50 }]);
      },
      /Failed to parse PDF document/i
    );
  });

  // --------------------------------------------------------------------------
  // TEST 16: Multiple Overlapping Redactions Composite Cleanly
  // --------------------------------------------------------------------------
  await test('16. Multiple overlapping redactions composite cleanly on a single page', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([500, 500]);
    page.drawText('PARAGRAPH_LINE_1_SECRET', { x: 50, y: 400, size: 12 });
    page.drawText('PARAGRAPH_LINE_2_SECRET', { x: 50, y: 380, size: 12 });
    page.drawText('PARAGRAPH_LINE_3_SECRET', { x: 50, y: 360, size: 12 });
    const origBytes = await doc.save();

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
  // TEST 17: redactPdfAreas Defaults to Mode 'true-redaction'
  // --------------------------------------------------------------------------
  await test('17. redactPdfAreas defaults to true-redaction mode accurately', async () => {
    const doc = await PDFDocument.create();
    doc.addPage([300, 300]).drawText('INTEGRATION_TOKEN_9900', { x: 50, y: 150, size: 12 });
    const bytes = await doc.save();

    // Invoked without options: must default to true-redaction mode
    const result = await redactPdfAreas(bytes.buffer as ArrayBuffer, [
      { page: 1, x: 40, y: 140, width: 200, height: 30 },
    ]);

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
