# DocuNexa 2.0 — Convert from PDF Large-File (300+ Pages) Fix Report

**Date:** 2026-11-27  
**Branch:** `feature/shared-support-ticket-system`  
**Scope:** `Convert from PDF` (`pdf-to-jpg`, `pdf-to-word`, `pdf-to-excel`, `pdf-to-powerpoint`)

---

## 1. Root Cause

In the browser, `Convert from PDF` tools (`pdf-to-jpg`, `pdf-to-powerpoint`, `pdf-to-word`, `pdf-to-excel`) executed page-by-page PDF.js rendering and extraction on the main thread without:
- Calling `page.cleanup()` or `pdfDoc.destroy()` after each page/document, leaking 300–500 PDF.js page objects in memory.
- Releasing `<canvas>` backing stores (`canvas.width = 0; canvas.height = 0;`) in `pdfToImages` and `convertPdfToPowerPoint`, exhausting GPU/RAM on 300+ pages.
- Yielding to the browser event loop (`setTimeout(resolve, 0)`), starving the main thread and causing the browser UI to freeze.
- Supporting `AbortSignal` cancellation.
- Skipping unnecessary base64 `dataUrl` generation in `pdfToImages` when `page.tsx` only consumes `img.blob`.

---

## 2. Files Changed

- `src/lib/pdfEngine.ts` (`pdfToImages`): Added `signal?: AbortSignal`, `skipDataUrl?: boolean`, `page.cleanup()`, `canvas.width = 0; canvas.height = 0;`, `await pdfDoc.destroy()`, and per-page event-loop yielding.
- `src/lib/tools/pdfToWord.ts` (`convertPdfToWord`): Added `signal?: AbortSignal`, `page.cleanup()`, `await doc.destroy()`, and event-loop yielding every 5 pages.
- `src/lib/tools/pdfToExcel.ts` (`convertPdfToExcel`): Added `signal?: AbortSignal`, `page.cleanup()`, `await doc.destroy()`, and event-loop yielding every 5 pages.
- `src/lib/tools/pdfToPowerPoint.ts` (`convertPdfToPowerPoint`): Added `signal?: AbortSignal`, `page.cleanup()`, `canvas.width = 0; canvas.height = 0;`, `await doc.destroy()`, and per-page event-loop yielding.
- `src/app/tools/[slug]/page.tsx` (`pdf-to-jpg`): Passed `skipDataUrl: true` and per-page status updates.
- `test/convert-from-pdf-large.test.ts`: Added regression test covering 301-, 350-, and 500-page PDFs for Word, Excel, and PowerPoint, plus `AbortSignal` cancellation.

---

## 3. Verification Results

- `test/convert-from-pdf-large.test.ts`: **PASS** (301, 350, and 500 pages for Word `.docx`, Excel `.xlsx`, and PowerPoint `.pptx`, verified with `JSZip`, plus `AbortSignal` cancellation).
- **Browser Preview Verification:** `UNVERIFIED` — Chrome remote debugging (`DevToolsActivePort`) was unavailable in this environment, so live browser upload against `https://docunexa-omreyln3i-nati-13s-projects.vercel.app` was not executed.
