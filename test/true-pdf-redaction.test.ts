import assert from 'node:assert';
import { PDFDocument, rgb, degrees, StandardFonts } from 'pdf-lib';
import { getPdfJs, getPdfJsDocumentParams } from '../src/lib/pdfReader';
import { trueRedactPdfPages, redactPdfAreas } from '../src/lib/pdfEngine';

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

async function runTests() {
  console.log('=== TEST SUITE: TRUE PDF REDACTION ENGINE ===\n');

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
  // TEST 1: Permanent Text Obliteration Proof
  // --------------------------------------------------------------------------
  await test('Sensitive text is permanently destroyed and completely unextractable', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);
    const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);

    const page = doc.addPage([595.28, 841.89]); // A4
    page.drawText('CONFIDENTIAL_TAX_ID: 998-12-4433-SECRET', {
      x: 60,
      y: 750,
      size: 14,
      font: boldFont,
      color: rgb(0.8, 0.1, 0.1),
    });
    page.drawText('Customer Name: John Doe', {
      x: 60,
      y: 680,
      size: 12,
      font,
      color: rgb(0.2, 0.2, 0.2),
    });

    const origBytes = await doc.save();
    const origText = await extractPageText(origBytes, 1);
    assert.ok(
      origText.includes('998-12-4433-SECRET'),
      'Original PDF must contain sensitive tax ID token before redaction'
    );

    // Apply true redaction over the confidential tax ID coordinate box
    const redactedBytes = await trueRedactPdfPages(origBytes, [
      {
        page: 1,
        x: 55,
        y: 740,
        width: 400,
        height: 30,
      },
    ]);

    // Verify through PDF.js extraction on the redacted PDF
    const redactedText = await extractPageText(redactedBytes, 1);
    assert.strictEqual(
      redactedText.includes('998-12-4433-SECRET'),
      false,
      'Sensitive tax ID must be completely absent from extracted text'
    );
    assert.strictEqual(
      redactedText.includes('CONFIDENTIAL_TAX_ID'),
      false,
      'Sensitive label must be completely absent'
    );

    // Verify raw byte inspection: string must not appear anywhere in raw PDF bytes
    const rawString = new TextDecoder('latin1').decode(redactedBytes);
    assert.strictEqual(
      rawString.includes('998-12-4433-SECRET'),
      false,
      'Sensitive token must not exist anywhere in raw stream or object bytes'
    );
  });

  // --------------------------------------------------------------------------
  // TEST 2: Preservation of Unaffected Pages
  // --------------------------------------------------------------------------
  await test('Unaffected pages retain original vector text and quality', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);

    // Page 1: Unaffected
    const p1 = doc.addPage([500, 700]);
    p1.drawText('PAGE 1: CONTRACT AGREEMENT CLAUSE A', { x: 50, y: 600, size: 12, font });

    // Page 2: Contains sensitive data to be redacted
    const p2 = doc.addPage([500, 700]);
    p2.drawText('PAGE 2 SENSITIVE: BANK_ACCOUNT_987654321', { x: 50, y: 600, size: 12, font });

    // Page 3: Unaffected
    const p3 = doc.addPage([500, 700]);
    p3.drawText('PAGE 3: SIGNATURE AND NOTARY STAMP', { x: 50, y: 600, size: 12, font });

    const origBytes = await doc.save();

    // Redact only page 2
    const redactedBytes = await trueRedactPdfPages(
      origBytes,
      [
        {
          page: 2,
          x: 40,
          y: 580,
          width: 350,
          height: 40,
        },
      ],
      { preserveUnaffectedPages: true }
    );

    const p1Text = await extractPageText(redactedBytes, 1);
    const p2Text = await extractPageText(redactedBytes, 2);
    const p3Text = await extractPageText(redactedBytes, 3);

    // Page 1 unaffected
    assert.ok(
      p1Text.includes('CONTRACT AGREEMENT CLAUSE A'),
      'Page 1 vector text must remain completely intact'
    );

    // Page 2 sensitive text obliterated
    assert.strictEqual(
      p2Text.includes('BANK_ACCOUNT_987654321'),
      false,
      'Page 2 sensitive bank account must be eradicated'
    );

    // Page 3 unaffected
    assert.ok(
      p3Text.includes('SIGNATURE AND NOTARY STAMP'),
      'Page 3 vector text must remain completely intact'
    );
  });

  // --------------------------------------------------------------------------
  // TEST 3: Preservation of Page Dimensions, Rotation, and Page Count
  // --------------------------------------------------------------------------
  await test('Document page count, dimensions, and rotation angles are preserved', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);

    // Page 1: Standard Portrait (612 x 792)
    const p1 = doc.addPage([612, 792]);
    p1.drawText('Normal Portrait Page', { x: 50, y: 700, size: 14, font });

    // Page 2: Rotated Landscape (792 x 612, rotated 90 degrees)
    const p2 = doc.addPage([792, 612]);
    p2.setRotation(degrees(90));
    p2.drawText('Rotated Page Sensitive: TOP_SECRET_BLUEPRINT_999', { x: 50, y: 500, size: 14, font });

    // Page 3: Custom Square (400 x 400, rotated 180 degrees)
    const p3 = doc.addPage([400, 400]);
    p3.setRotation(degrees(180));
    p3.drawText('Square Inverted Page', { x: 50, y: 300, size: 12, font });

    const origBytes = await doc.save();

    // Redact sensitive area on rotated page 2
    const redactedBytes = await trueRedactPdfPages(origBytes, [
      {
        page: 2,
        x: 45,
        y: 480,
        width: 400,
        height: 40,
      },
    ]);

    const verifiedDoc = await PDFDocument.load(redactedBytes);
    assert.strictEqual(verifiedDoc.getPageCount(), 3, 'Output PDF must have exactly 3 pages');

    const vp1 = verifiedDoc.getPage(0);
    assert.strictEqual(Math.round(vp1.getWidth()), 612, 'Page 1 width preserved');
    assert.strictEqual(Math.round(vp1.getHeight()), 792, 'Page 1 height preserved');
    assert.strictEqual(vp1.getRotation().angle, 0, 'Page 1 rotation preserved');

    const vp2 = verifiedDoc.getPage(1);
    assert.strictEqual(Math.round(vp2.getWidth()), 792, 'Page 2 width preserved');
    assert.strictEqual(Math.round(vp2.getHeight()), 612, 'Page 2 height preserved');
    assert.strictEqual(vp2.getRotation().angle, 90, 'Page 2 90-degree rotation preserved');

    const vp3 = verifiedDoc.getPage(2);
    assert.strictEqual(Math.round(vp3.getWidth()), 400, 'Page 3 width preserved');
    assert.strictEqual(Math.round(vp3.getHeight()), 400, 'Page 3 height preserved');
    assert.strictEqual(vp3.getRotation().angle, 180, 'Page 3 180-degree rotation preserved');

    // Page 2 secret text eradicated
    const p2Text = await extractPageText(redactedBytes, 2);
    assert.strictEqual(
      p2Text.includes('TOP_SECRET_BLUEPRINT_999'),
      false,
      'Sensitive text on rotated page must be eradicated'
    );
  });

  // --------------------------------------------------------------------------
  // TEST 4: Overlapping Redaction Boxes
  // --------------------------------------------------------------------------
  await test('Multiple overlapping redaction boxes composite without errors', async () => {
    const doc = await PDFDocument.create();
    const font = await doc.embedFont(StandardFonts.Helvetica);

    const page = doc.addPage([500, 600]);
    page.drawText('Line 1: SENSITIVE_TOKEN_AAA', { x: 50, y: 500, size: 12, font });
    page.drawText('Line 2: SENSITIVE_TOKEN_BBB', { x: 50, y: 480, size: 12, font });
    page.drawText('Line 3: SENSITIVE_TOKEN_CCC', { x: 50, y: 460, size: 12, font });

    const origBytes = await doc.save();

    // Two overlapping boxes covering lines 1-3
    const redactedBytes = await trueRedactPdfPages(origBytes, [
      { page: 1, x: 40, y: 470, width: 250, height: 50 },
      { page: 1, x: 45, y: 440, width: 260, height: 45 },
    ]);

    const text = await extractPageText(redactedBytes, 1);
    assert.strictEqual(text.includes('SENSITIVE_TOKEN_AAA'), false);
    assert.strictEqual(text.includes('SENSITIVE_TOKEN_BBB'), false);
    assert.strictEqual(text.includes('SENSITIVE_TOKEN_CCC'), false);
  });

  // --------------------------------------------------------------------------
  // TEST 5: Metadata Scrubbing
  // --------------------------------------------------------------------------
  await test('Document metadata is thoroughly scrubbed', async () => {
    const doc = await PDFDocument.create();
    doc.setTitle('Sensitive Company Financials 2026');
    doc.setAuthor('Jane Auditor');
    doc.setSubject('Top Secret M&A Evaluation');
    doc.setKeywords(['merger', 'acquisition', 'target_company_x']);
    doc.setProducer('Internal Proprietary Tool v9');
    doc.setCreator('Internal Executive System');

    const page = doc.addPage([400, 400]);
    page.drawText('Financial Overview', { x: 50, y: 300, size: 12 });

    const origBytes = await doc.save();

    const redactedBytes = await trueRedactPdfPages(
      origBytes,
      [{ page: 1, x: 40, y: 280, width: 200, height: 40 }],
      { stripMetadata: true }
    );

    const verifiedDoc = await PDFDocument.load(redactedBytes);
    assert.strictEqual(verifiedDoc.getTitle() || '', '');
    assert.strictEqual(verifiedDoc.getAuthor() || '', '');
    assert.strictEqual(verifiedDoc.getSubject() || '', '');
    assert.ok(!verifiedDoc.getKeywords() || verifiedDoc.getKeywords()?.length === 0);
    assert.strictEqual(verifiedDoc.getCreator(), 'DocuNexa');
    assert.ok(verifiedDoc.getProducer()?.includes('pdf-lib') || verifiedDoc.getProducer()?.includes('DocuNexa'));

    const rawStr = new TextDecoder('latin1').decode(redactedBytes);
    assert.strictEqual(rawStr.includes('Sensitive Company Financials 2026'), false);
    assert.strictEqual(rawStr.includes('Jane Auditor'), false);
    assert.strictEqual(rawStr.includes('target_company_x'), false);
  });

  // --------------------------------------------------------------------------
  // TEST 6: User Cancellation Support (AbortSignal)
  // --------------------------------------------------------------------------
  await test('AbortSignal halts redaction cleanly without corrupting state', async () => {
    const doc = await PDFDocument.create();
    for (let i = 0; i < 5; i++) {
      const p = doc.addPage([400, 400]);
      p.drawText(`Page ${i + 1}`, { x: 50, y: 200, size: 12 });
    }
    const origBytes = await doc.save();

    const controller = new AbortController();
    // Cancel immediately before / at start
    controller.abort();

    let threwExpected = false;
    try {
      await trueRedactPdfPages(
        origBytes,
        [{ page: 1, x: 10, y: 10, width: 50, height: 50 }],
        { signal: controller.signal }
      );
    } catch (err: any) {
      threwExpected = true;
      assert.ok(
        err.message.toLowerCase().includes('cancel'),
        `Error must indicate cancellation: ${err.message}`
      );
    }
    assert.strictEqual(threwExpected, true, 'Must reject when aborted');
  });

  // --------------------------------------------------------------------------
  // TEST 7: Integration via redactPdfAreas(..., { mode: 'true-redaction' })
  // --------------------------------------------------------------------------
  await test('redactPdfAreas routes mode true-redaction properly', async () => {
    const doc = await PDFDocument.create();
    const page = doc.addPage([400, 400]);
    page.drawText('INTEGRATION_TEST_SECRET_7788', { x: 50, y: 300, size: 12 });
    const origBytes = await doc.save();

    const redactedBytes = await redactPdfAreas(
      origBytes.buffer as ArrayBuffer,
      [{ page: 1, x: 45, y: 290, width: 300, height: 25 }],
      { mode: 'true-redaction' }
    );

    const text = await extractPageText(redactedBytes, 1);
    assert.strictEqual(text.includes('INTEGRATION_TEST_SECRET_7788'), false);
  });

  console.log(`\n================================================================`);
  console.log(` AUDIT COMPLETE: ${passed} of ${total} tests passed (${Math.round((passed / total) * 100)}%)`);
  if (passed < total) {
    process.exit(1);
  }
}

runTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
