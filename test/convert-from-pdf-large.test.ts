import assert from 'node:assert/strict';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import { convertPdfToWord } from '../src/lib/tools/pdfToWord';
import { convertPdfToExcel } from '../src/lib/tools/pdfToExcel';
import { convertPdfToPowerPoint } from '../src/lib/tools/pdfToPowerPoint';
import { pdfToImages } from '../src/lib/pdfEngine';
import { normalizePdfInput } from '../src/lib/pdfInputNormalizer';

async function makeTestPdf(pageCount: number): Promise<ArrayBuffer> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= pageCount; i++) {
    const page = doc.addPage([612, 792]);
    page.drawText(`DocuNexa Test Page ${i} of ${pageCount}`, { x: 50, y: 740, size: 14, font });
    page.drawText(`Col1    Col2    Col3`, { x: 50, y: 700, size: 11, font });
    page.drawText(`Val${i}A  Val${i}B  Val${i}C`, { x: 50, y: 680, size: 11, font });
    page.drawRectangle({ x: 50, y: 640, width: 100, height: 20, color: rgb(0.2, 0.4, 0.8) });
  }
  const bytes = await doc.save();
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

async function run() {
  for (const pages of [301, 350, 500]) {
    const buf = await makeTestPdf(pages);

    const wordRes = await convertPdfToWord(buf.slice(0), `large-${pages}`);
    assert.ok(wordRes.bytes.length > 0, `Word output should be non-empty for ${pages} pages`);
    assert.equal(wordRes.paragraphCount, pages * 3);
    const wordZip = await JSZip.loadAsync(wordRes.bytes);
    assert.ok(wordZip.file('word/document.xml'), 'Word output must contain word/document.xml');

    const excelRes = await convertPdfToExcel(buf.slice(0), `large-${pages}`);
    assert.equal(excelRes.success, true);
    assert.ok(excelRes.bytes && excelRes.bytes.length > 0, `Excel output should be non-empty for ${pages} pages`);
    assert.equal(excelRes.sheetCount, pages);
    assert.equal(excelRes.rowCount, pages * 3);
    const excelZip = await JSZip.loadAsync(excelRes.bytes);
    assert.ok(excelZip.file('xl/workbook.xml'), 'Excel output must contain xl/workbook.xml');

    const pptRes = await convertPdfToPowerPoint(buf.slice(0), `large-${pages}`);
    assert.ok(pptRes.bytes.length > 0, `PPTX output should be non-empty for ${pages} pages`);
    assert.equal(pptRes.slideCount, pages);
    const pptZip = await JSZip.loadAsync(pptRes.bytes);
    assert.ok(pptZip.file('ppt/presentation.xml'), 'PPTX output must contain ppt/presentation.xml');
  }

  // Verify AbortSignal cancellation
  const smallBuf = await makeTestPdf(10);
  const ac = new AbortController();
  ac.abort();
  await assert.rejects(
    () => convertPdfToWord(smallBuf.slice(0), 'abort-test', undefined, { signal: ac.signal }),
    (err: any) => err?.name === 'AbortError'
  );
  await assert.rejects(
    () => convertPdfToExcel(smallBuf.slice(0), 'abort-test', undefined, { signal: ac.signal }),
    (err: any) => err?.name === 'AbortError'
  );
  await assert.rejects(
    () => convertPdfToPowerPoint(smallBuf.slice(0), 'abort-test', undefined, { signal: ac.signal }),
    (err: any) => err?.name === 'AbortError'
  );

  // Verify pdfToImages (PDF to JPG) on 301, 350, and 500 pages with mocked canvas
  const createdCanvases: { width: number; height: number }[] = [];
  const origDocument = (globalThis as any).document;
  (globalThis as any).document = {
    createElement: (tag: string) => {
      if (tag !== 'canvas') throw new Error(`Unexpected tag: ${tag}`);
      const c: any = {
        width: 0,
        height: 0,
        getContext: () =>
          new Proxy(
            {
              canvas: c,
              getTransform: () => ({ a: 1, b: 0, c: 0, d: 1, e: 0, f: 0 }),
              measureText: () => ({ width: 10 }),
              createImageData: () => ({ data: new Uint8ClampedArray(4) }),
            },
            {
              get(target: any, prop: string) {
                if (prop in target) return target[prop];
                return () => {};
              },
            }
          ),
        toDataURL: () => 'data:image/jpeg;base64,MOCK',
        toBlob: (cb: (b: Blob | null) => void, type?: string) => {
          cb(new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])], { type: type || 'image/jpeg' }));
        },
      };
      createdCanvases.push(c);
      return c;
    },
  };

  try {
    for (const pages of [301, 350, 500]) {
      createdCanvases.length = 0;
      const buf = await makeTestPdf(pages);
      const imgs = await pdfToImages(buf.slice(0), {
        scale: 1,
        format: 'image/jpeg',
        skipDataUrl: true,
      });
      assert.equal(imgs.length, pages, `pdfToImages must return ${pages} images`);
      assert.equal(imgs[0].pageNumber, 1);
      assert.equal(imgs[pages - 1].pageNumber, pages);
      assert.equal(imgs[0].dataUrl, '', 'skipDataUrl: true must omit dataUrl');
      assert.ok(imgs[0].blob.size > 0, 'Image blob must be non-empty');
      assert.ok(
        createdCanvases.every((c) => c.width === 0 && c.height === 0),
        'All canvases must be released (width=0, height=0)'
      );
    }

    await assert.rejects(
      () => pdfToImages(smallBuf.slice(0), { signal: ac.signal, skipDataUrl: true }),
      (err: any) => err?.name === 'AbortError'
    );
  } finally {
    (globalThis as any).document = origDocument;
  }

  // Verify normalizePdfInput on >2MB PDF payload (guards against String.fromCharCode spread stack overflow)
  const bigBytes = new Uint8Array(2 * 1024 * 1024 + 512);
  bigBytes.set([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37], 0); // %PDF-1.7
  const bigAb = bigBytes.buffer.slice(0);
  const bigBlob = new Blob([bigBytes], { type: 'application/pdf' });
  for (const input of [bigBytes, bigAb, bigBlob]) {
    const norm = await normalizePdfInput(input, { requirePdfHeader: true, toolName: 'PDF to Word' });
    assert.equal(norm.hasPdfHeader, true);
    assert.equal(norm.uint8Array.byteLength, bigBytes.byteLength);
  }

  console.log('✅ convert-from-pdf-large.test.ts PASSED (301, 350, 500 pages for Word/Excel/PPTX/JPG + AbortSignal + >2MB normalizePdfInput)');
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
