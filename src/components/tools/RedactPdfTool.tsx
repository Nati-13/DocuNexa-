'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { PdfDropzone } from '@/components/common/PdfDropzone';
import { ProcessingProgress } from '@/components/common/ProcessingProgress';
import { ResultPanel, ResultFileItem } from '@/components/common/ResultPanel';
import { getPdfJs, getPdfJsDocumentParams } from '@/lib/pdfReader';
import { normalizePdfInput } from '@/lib/pdfInputNormalizer';
import { trueRedactPdfPages, redactPdfAreas, RedactionArea } from '@/lib/pdfEngine';
import { sanitizeDownloadFilename } from '@/lib/downloadContract';
import { assertToolExecutionAccess } from '@/lib/tools/clientAccess';
import { PDFDocument } from 'pdf-lib';
import {
  ShieldAlert,
  ShieldCheck,
  FileText,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Plus,
  Trash2,
  ChevronLeft,
  ChevronRight,
  ZoomIn,
  ZoomOut,
  Eraser,
  Layers,
  Info,
} from 'lucide-react';

const MAX_REDACTION_PDF_BYTES = 25 * 1024 * 1024;
const MAX_REDACTION_PAGES = 120;

interface ExtendedRedactionItem extends RedactionArea {
  id: string;
  label: string;
}

export function RedactPdfTool({ toolId = 'redact-pdf' }: { toolId?: string }) {
  const [file, setFile] = useState<File | null>(null);
  const [fileBuffer, setFileBuffer] = useState<ArrayBuffer | null>(null);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [zoomScale, setZoomScale] = useState<number>(1.25);

  // Redaction boxes across all pages
  const [redactions, setRedactions] = useState<ExtendedRedactionItem[]>([]);
  const [preserveUnaffected, setPreserveUnaffected] = useState<boolean>(true);

  // Interactive drawing state on preview canvas
  const [isDrawing, setIsDrawing] = useState<boolean>(false);
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);
  const [dragCurrent, setDragCurrent] = useState<{ x: number; y: number } | null>(null);

  // Canvas refs and viewport cache
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const overlayRef = useRef<HTMLDivElement | null>(null);
  const currentViewportRef = useRef<any>(null);
  const renderTaskRef = useRef<any>(null);
  const pdfJsDocRef = useRef<any>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  // Canvas dimension tracking for overlay alignment
  const [canvasDims, setCanvasDims] = useState<{ width: number; height: number }>({ width: 0, height: 0 });
  const [isRenderingPage, setIsRenderingPage] = useState<boolean>(false);

  // Processing & Results
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [statusText, setStatusText] = useState<string>('Preparing document...');
  const [resultFiles, setResultFiles] = useState<ResultFileItem[] | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Clean up PDF.js document on unmount
  useEffect(() => {
    return () => {
      if (renderTaskRef.current && typeof renderTaskRef.current.cancel === 'function') {
        try {
          renderTaskRef.current.cancel();
        } catch {}
      }
      if (pdfJsDocRef.current && typeof pdfJsDocRef.current.destroy === 'function') {
        try {
          pdfJsDocRef.current.destroy();
        } catch {}
      }
    };
  }, []);

  const handleFileSelected = async (files: File[]) => {
    if (!files || files.length === 0) return;
    const selected = files[0];
    setErrorMessage(null);
    setResultFiles(null);
    setFile(null);
    setFileBuffer(null);
    setTotalPages(0);
    setCurrentPage(1);
    setRedactions([]);
    setIsDrawing(false);
    setDragStart(null);
    setDragCurrent(null);
    currentViewportRef.current = null;

    if (renderTaskRef.current && typeof renderTaskRef.current.cancel === 'function') {
      try { renderTaskRef.current.cancel(); } catch { /* best-effort cancellation */ }
      renderTaskRef.current = null;
    }
    if (pdfJsDocRef.current && typeof pdfJsDocRef.current.destroy === 'function') {
      try { await pdfJsDocRef.current.destroy(); } catch { /* best-effort cleanup */ }
      pdfJsDocRef.current = null;
    }

    try {
      if (!(selected.type === 'application/pdf' || selected.name.toLowerCase().endsWith('.pdf'))) {
        throw new Error('Choose a PDF document to redact.');
      }
      if (selected.size === 0 || selected.size > MAX_REDACTION_PDF_BYTES) {
        throw new Error('The secure redaction beta supports non-empty PDFs up to 25 MB.');
      }
      const normalized = await normalizePdfInput(selected, { toolName: 'Redact PDF' });
      const buffer = normalized.arrayBuffer;
      const pdfjs = await getPdfJs();
      const task = pdfjs.getDocument(getPdfJsDocumentParams(buffer.slice(0)));
      const doc = await task.promise;
      if (doc.numPages > MAX_REDACTION_PAGES) {
        await doc.destroy();
        await task.destroy();
        throw new Error('This in-browser redaction beta supports up to 120 pages per PDF. Split the file first so no pages are silently omitted.');
      }
      if (pdfJsDocRef.current && typeof pdfJsDocRef.current.destroy === 'function') {
        try { await pdfJsDocRef.current.destroy(); } catch { /* best-effort cleanup */ }
      }
      pdfJsDocRef.current = doc;

      setFile(selected);
      setFileBuffer(buffer);
      setTotalPages(doc.numPages);
      setCurrentPage(1);
    } catch (err: any) {
      console.error('Failed to load PDF for redaction:', err);
      if (
        err?.name === 'PasswordException' ||
        err?.message?.toLowerCase().includes('password') ||
        err?.message?.toLowerCase().includes('encrypted')
      ) {
        setErrorMessage(
          'This PDF document is encrypted or password-protected. Please unlock it using the Unlock PDF tool before redacting.'
        );
      } else {
        setErrorMessage('The selected file could not be read or is corrupted.');
      }
    }
  };

  // Render the current page onto the preview canvas
  const renderCurrentPage = useCallback(async () => {
    if (!fileBuffer || !canvasRef.current) return;
    setIsRenderingPage(true);

    if (renderTaskRef.current && typeof renderTaskRef.current.cancel === 'function') {
      try {
        renderTaskRef.current.cancel();
      } catch {}
    }

    try {
      let doc = pdfJsDocRef.current;
      if (!doc) {
        const pdfjs = await getPdfJs();
        const task = pdfjs.getDocument(getPdfJsDocumentParams(fileBuffer.slice(0)));
        doc = await task.promise;
        pdfJsDocRef.current = doc;
      }

      const page = await doc.getPage(currentPage);
      // Native rotation included in viewport
      const viewport = page.getViewport({ scale: zoomScale });
      currentViewportRef.current = viewport;

      const canvas = canvasRef.current;
      if (!canvas) return;

      canvas.width = viewport.width;
      canvas.height = viewport.height;
      setCanvasDims({ width: viewport.width, height: viewport.height });

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const renderContext = {
        canvasContext: ctx,
        viewport,
      };

      const task = page.render(renderContext);
      renderTaskRef.current = task;
      await task.promise;
    } catch (err: any) {
      if (err?.name !== 'RenderingCancelledException') {
        console.error('Page render error:', err);
      }
    } finally {
      setIsRenderingPage(false);
    }
  }, [fileBuffer, currentPage, zoomScale]);

  useEffect(() => {
    if (fileBuffer) {
      renderCurrentPage();
    }
  }, [fileBuffer, currentPage, zoomScale, renderCurrentPage]);

  // Pointer event handlers for drawing redaction boxes directly on the canvas overlay
  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isProcessing) return;
    const overlay = overlayRef.current;
    if (!overlay) return;

    const rect = overlay.getBoundingClientRect();
    const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
    const y = Math.max(0, Math.min(e.clientY - rect.top, rect.height));

    setIsDrawing(true);
    setDragStart({ x, y });
    setDragCurrent({ x, y });
    overlay.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDrawing || !dragStart || !overlayRef.current) return;
    const rect = overlayRef.current.getBoundingClientRect();
    const x = Math.max(0, Math.min(e.clientX - rect.left, rect.width));
    const y = Math.max(0, Math.min(e.clientY - rect.top, rect.height));
    setDragCurrent({ x, y });
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isDrawing || !dragStart || !dragCurrent || !currentViewportRef.current) {
      setIsDrawing(false);
      setDragStart(null);
      setDragCurrent(null);
      return;
    }

    try {
      overlayRef.current?.releasePointerCapture(e.pointerId);
    } catch {}

    setIsDrawing(false);

    const minCanvasX = Math.min(dragStart.x, dragCurrent.x);
    const maxCanvasX = Math.max(dragStart.x, dragCurrent.x);
    const minCanvasY = Math.min(dragStart.y, dragCurrent.y);
    const maxCanvasY = Math.max(dragStart.y, dragCurrent.y);

    const widthPx = maxCanvasX - minCanvasX;
    const heightPx = maxCanvasY - minCanvasY;

    // Minimum drag threshold to prevent accidental clicks
    if (widthPx >= 8 && heightPx >= 8) {
      const viewport = currentViewportRef.current;
      const pageW = viewport.viewBox ? viewport.viewBox[2] - viewport.viewBox[0] : 600;
      const pageH = viewport.viewBox ? viewport.viewBox[3] - viewport.viewBox[1] : 800;

      // Convert canvas viewport pixels into standard PDF points
      const pt1 = viewport.convertToPdfPoint(minCanvasX, minCanvasY);
      const pt2 = viewport.convertToPdfPoint(maxCanvasX, maxCanvasY);

      let pdfX = Math.min(pt1[0], pt2[0]);
      let pdfY = Math.min(pt1[1], pt2[1]);
      let pdfW = Math.abs(pt2[0] - pt1[0]);
      let pdfH = Math.abs(pt2[1] - pt1[1]);

      // Strictly clamp within page dimensions to prevent invalid coordinates
      pdfX = Math.max(0, Math.min(pdfX, pageW - 1));
      pdfY = Math.max(0, Math.min(pdfY, pageH - 1));
      pdfW = Math.max(1, Math.min(pdfW, pageW - pdfX));
      pdfH = Math.max(1, Math.min(pdfH, pageH - pdfY));

      const newBox: ExtendedRedactionItem = {
        id: `box-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
        page: currentPage,
        x: Math.round(pdfX),
        y: Math.round(pdfY),
        width: Math.round(pdfW),
        height: Math.round(pdfH),
        label: `Zone #${redactions.length + 1} (Page ${currentPage})`,
      };

      setRedactions((prev) => [...prev, newBox]);
    }

    setDragStart(null);
    setDragCurrent(null);
  };

  const removeRedaction = (id: string) => {
    setRedactions((prev) => prev.filter((r) => r.id !== id));
  };

  const clearCurrentPageRedactions = () => {
    setRedactions((prev) => prev.filter((r) => r.page !== currentPage));
  };

  const clearAllRedactions = () => {
    setRedactions([]);
  };

  // Preset additions for current page
  const addPresetRedaction = (type: 'header' | 'footer') => {
    if (!currentViewportRef.current) return;
    const viewport = currentViewportRef.current;
    const pageW = viewport.viewBox ? viewport.viewBox[2] - viewport.viewBox[0] : 600;
    const pageH = viewport.viewBox ? viewport.viewBox[3] - viewport.viewBox[1] : 800;

    let newBox: ExtendedRedactionItem;
    if (type === 'header') {
      newBox = {
        id: `box-${Date.now()}`,
        page: currentPage,
        x: Math.round(pageW * 0.05),
        y: Math.round(pageH * 0.88),
        width: Math.round(pageW * 0.9),
        height: Math.round(pageH * 0.09),
        label: `Header Zone (Page ${currentPage})`,
      };
    } else {
      newBox = {
        id: `box-${Date.now()}`,
        page: currentPage,
        x: Math.round(pageW * 0.05),
        y: Math.round(pageH * 0.03),
        width: Math.round(pageW * 0.9),
        height: Math.round(pageH * 0.08),
        label: `Footer Zone (Page ${currentPage})`,
      };
    }

    setRedactions((prev) => [...prev, newBox]);
  };

  const isFormValid = Boolean(file && fileBuffer && redactions.length > 0);

  // Cancellation handler
  const handleCancelProcessing = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsProcessing(false);
      setStatusText('Redaction cancelled.');
      setErrorMessage('Redaction operation was cancelled. No modifications were saved.');
    }
  };

  // Main execution
  const handleRedactPdf = async () => {
    if (!isFormValid || !file || !fileBuffer) return;

    // Enforce tool execution access
    const access = await assertToolExecutionAccess(toolId);
    if (!access.allowed) {
      setErrorMessage(access.error || 'Authentication required. Please sign in or create an account to use this tool.');
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsProcessing(true);
    setProgress(5);
    setStatusText('Initializing genuine redaction engine...');
    setErrorMessage(null);

    try {
      const outputBytes = await trueRedactPdfPages(
        fileBuffer.slice(0),
        redactions.map((r) => ({
          page: r.page,
          x: r.x,
          y: r.y,
          width: r.width,
          height: r.height,
        })),
        {
          scale: 2.0, // High-resolution 144 DPI rasterization
          imageFormat: 'png', // Lossless crisp text reproduction
          stripMetadata: true,
          preserveUnaffectedPages: preserveUnaffected,
          signal: controller.signal,
          onProgress: (cur, tot, msg) => {
            const pct = Math.round((cur / tot) * 85);
            setProgress(pct);
            setStatusText(msg);
          },
        }
      );

      setProgress(92);
      setStatusText('Verifying output document integrity...');

      // Verify output opens, preserves the full page count, and contains no
      // selectable text on pages that were rasterized for redaction.
      const verifiedDoc = await PDFDocument.load(outputBytes);
      if (verifiedDoc.getPageCount() !== totalPages) {
        throw new Error(`Verification failed: output contains ${verifiedDoc.getPageCount()} page(s), expected ${totalPages}.`);
      }

      const pagesToVerify = preserveUnaffected
        ? [...new Set(redactions.map((item) => item.page))].sort((a, b) => a - b)
        : Array.from({ length: totalPages }, (_, index) => index + 1);
      const verifyPdfJs = await getPdfJs();
      const verifyTask = verifyPdfJs.getDocument(getPdfJsDocumentParams(outputBytes.slice()));
      const verifyDoc = await verifyTask.promise;
      try {
        if (verifyDoc.numPages !== totalPages) {
          throw new Error('PDF.js verification failed: output page count does not match the original.');
        }
        for (const pageNumber of pagesToVerify) {
          const page = await verifyDoc.getPage(pageNumber);
          try {
            const textContent = await page.getTextContent();
            const remainingText = (textContent.items || []).map((item: any) => item.str || '').join('').trim();
            if (remainingText.length > 0) {
              throw new Error(`Redaction verification failed: page ${pageNumber} still exposes selectable text after rasterization.`);
            }
          } finally {
            if (typeof page.cleanup === 'function') page.cleanup();
          }
        }
      } finally {
        await verifyDoc.destroy();
        if (typeof verifyTask.destroy === 'function') await verifyTask.destroy();
      }

      setProgress(100);
      setStatusText('Complete!');
      await new Promise((r) => setTimeout(r, 120));

      const outputFilename = sanitizeDownloadFilename(file.name, 'pdf', 'redacted');

      setResultFiles([
        {
          name: outputFilename,
          bytes: outputBytes,
          size: outputBytes.byteLength,
        },
      ]);
    } catch (err: any) {
      if (err?.message?.includes('cancelled')) {
        setErrorMessage('Redaction process was cancelled by the user.');
      } else {
        console.error('Redaction error:', err);
        setErrorMessage(err.message || 'Failed to redact PDF document.');
      }
    } finally {
      setIsProcessing(false);
      abortControllerRef.current = null;
    }
  };

  const resetAll = () => {
    setFile(null);
    setFileBuffer(null);
    setRedactions([]);
    setResultFiles(null);
    setErrorMessage(null);
    if (pdfJsDocRef.current && typeof pdfJsDocRef.current.destroy === 'function') {
      try {
        pdfJsDocRef.current.destroy();
      } catch {}
      pdfJsDocRef.current = null;
    }
  };

  // Helper to convert PDF rectangle back to canvas CSS coordinates for preview rendering
  const getCanvasRectForRedaction = (r: ExtendedRedactionItem) => {
    if (!currentViewportRef.current) return null;
    const viewport = currentViewportRef.current;
    const rect = viewport.convertToViewportRectangle([r.x, r.y, r.x + r.width, r.y + r.height]);
    const minX = Math.min(rect[0], rect[2]);
    const minY = Math.min(rect[1], rect[3]);
    const w = Math.abs(rect[2] - rect[0]);
    const h = Math.abs(rect[3] - rect[1]);
    return { left: minX, top: minY, width: w, height: h };
  };

  const currentPageRedactions = redactions.filter((r) => r.page === currentPage);

  return (
    <div className="space-y-8">
      {resultFiles ? (
        <div className="space-y-6">
          <div className="p-5 rounded-md bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 flex items-start gap-3.5 text-emerald-900 dark:text-emerald-200">
            <CheckCircle2 size={24} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <h4 className="font-bold text-sm sm:text-base">
                Permanent Content Redaction Complete!
              </h4>
              <p className="text-xs text-emerald-800 dark:text-emerald-300">
                Redacted pages were completely rasterized into high-resolution pixels with blackout zones composited directly onto the image. Underneath the masks, all original text streams, font descriptors, and vector objects have been permanently obliterated. Document metadata has been thoroughly scrubbed.
              </p>
            </div>
          </div>
          <ResultPanel files={resultFiles} onReset={resetAll} />
        </div>
      ) : isProcessing ? (
        <ProcessingProgress
          progress={progress}
          statusText={statusText}
          title="Applying permanent content redaction..."
          subtitle="Rendering sanitized pages and permanently obliterating sensitive content in-browser..."
          onCancel={handleCancelProcessing}
        />
      ) : (
        <div className="space-y-8">
          {!file ? (
            <PdfDropzone
              onFilesSelected={handleFileSelected}
              accept=".pdf,application/pdf"
              multiple={false}
              title="Select PDF to Redact"
              subtitle="Drag & drop or select a PDF to permanently eradicate sensitive text and regions"
            />
          ) : (
            <div className="space-y-6">
              {/* Document Overview Bar */}
              <div className="p-4 rounded-md bg-surface border border-border shadow-sm flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-md bg-brand-50 dark:bg-brand-950/60 text-brand flex items-center justify-center font-bold">
                    <FileText size={20} />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-ink line-clamp-1">{file.name}</h3>
                    <div className="flex items-center gap-2.5 text-xs text-muted mt-0.5">
                      <span>{(file.size / (1024 * 1024)).toFixed(2)} MB</span>
                      <span>•</span>
                      <span>{totalPages} {totalPages === 1 ? 'page' : 'pages'}</span>
                      <span>•</span>
                      <span className="font-semibold text-brand">
                        {redactions.length} {redactions.length === 1 ? 'zone' : 'zones'} configured
                      </span>
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={resetAll}
                  className="px-3 py-1.5 rounded-lg text-xs font-semibold text-muted hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-surface transition-colors flex items-center gap-1.5"
                >
                  <RefreshCw size={13} />
                  Change PDF
                </button>
              </div>

              {/* Security Advisory & Integrity Guarantee */}
              <div className="p-5 rounded-md bg-slate-50 dark:bg-surface border border-border space-y-4">
                <div className="flex items-start gap-3">
                  <ShieldCheck size={20} className="text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-ink">
                        True Redaction Guarantee
                      </span>
                      <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300">
                        100% Client-Side
                      </span>
                    </div>
                    <p className="text-xs text-ink">
                      DocuNexa permanently eliminates content by rasterizing target pages into clean canvas pixels with solid blackout rectangles composited directly onto the image. The exported PDF contains <strong>zero extractable text</strong> underneath redacted zones.
                    </p>
                  </div>
                </div>

                {/* Honest Disclosure Box */}
                <div className="p-3.5 rounded bg-amber-50/70 dark:bg-amber-950/20 border border-amber-200/60 dark:border-amber-800/40 text-xs space-y-1.5 text-amber-900 dark:text-amber-200">
                  <div className="flex items-center gap-1.5 font-bold">
                    <Info size={14} className="text-amber-600 shrink-0" />
                    Important Security &amp; Formatting Notice:
                  </div>
                  <ul className="list-disc list-inside space-y-0.5 text-[11px] text-amber-800 dark:text-amber-300">
                    <li>
                      <strong>Permanent Destruction:</strong> Redacted pages are rasterized into high-resolution pixels with blackout zones permanently composited. Text on redacted pages will no longer be selectable or searchable.
                    </li>
                    <li>
                      <strong>Form Fields &amp; Annotations:</strong> Interactive form fields and annotations on redacted pages are permanently flattened to guarantee data cannot be recovered.
                    </li>
                    <li>
                      <strong>Vector Quality Preserved:</strong> Pages without any redaction zones retain 100% of their original crisp vector sharpness and searchable text.
                    </li>
                  </ul>
                </div>
              </div>

              {/* Main Redaction Workspace: Interactive Canvas & Sidebar */}
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                {/* Left 2 Cols: Interactive PDF Canvas Preview */}
                <div className="lg:col-span-2 space-y-3">
                  {/* Canvas Toolbar */}
                  <div className="p-3 rounded-md bg-surface border border-border flex flex-wrap items-center justify-between gap-3 text-xs">
                    {/* Page Navigation */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={currentPage <= 1 || isRenderingPage}
                        onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                        className="p-1.5 rounded border border-border bg-paper hover:bg-slate-100 dark:hover:bg-surface disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        title="Previous Page"
                      >
                        <ChevronLeft size={16} />
                      </button>

                      <span className="font-semibold text-ink px-1">
                        Page {currentPage} of {totalPages}
                      </span>

                      <button
                        type="button"
                        disabled={currentPage >= totalPages || isRenderingPage}
                        onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))}
                        className="p-1.5 rounded border border-border bg-paper hover:bg-slate-100 dark:hover:bg-surface disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        title="Next Page"
                      >
                        <ChevronRight size={16} />
                      </button>
                    </div>

                    {/* Zoom Controls */}
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={zoomScale <= 0.75}
                        onClick={() => setZoomScale((s) => Math.max(0.75, Math.round((s - 0.25) * 100) / 100))}
                        className="p-1.5 rounded border border-border bg-paper hover:bg-slate-100 dark:hover:bg-surface disabled:opacity-40 transition-colors"
                        title="Zoom Out"
                      >
                        <ZoomOut size={15} />
                      </button>
                      <span className="text-[11px] font-bold text-muted w-12 text-center">
                        {Math.round(zoomScale * 100)}%
                      </span>
                      <button
                        type="button"
                        disabled={zoomScale >= 2.0}
                        onClick={() => setZoomScale((s) => Math.min(2.0, Math.round((s + 0.25) * 100) / 100))}
                        className="p-1.5 rounded border border-border bg-paper hover:bg-slate-100 dark:hover:bg-surface disabled:opacity-40 transition-colors"
                        title="Zoom In"
                      >
                        <ZoomIn size={15} />
                      </button>
                    </div>

                    {/* Presets */}
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => addPresetRedaction('header')}
                        className="px-2 py-1 rounded border border-border bg-paper hover:bg-brand-50 hover:text-brand text-[11px] font-medium transition-colors"
                      >
                        + Header
                      </button>
                      <button
                        type="button"
                        onClick={() => addPresetRedaction('footer')}
                        className="px-2 py-1 rounded border border-border bg-paper hover:bg-brand-50 hover:text-brand text-[11px] font-medium transition-colors"
                      >
                        + Footer
                      </button>
                      {currentPageRedactions.length > 0 && (
                        <button
                          type="button"
                          onClick={clearCurrentPageRedactions}
                          className="px-2 py-1 rounded border border-rose-200 dark:border-rose-900 bg-rose-50/50 dark:bg-rose-950/20 text-rose-600 hover:bg-rose-100 text-[11px] font-medium transition-colors flex items-center gap-1"
                        >
                          <Eraser size={12} /> Clear Page
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Canvas Container with Crosshair Drawing Overlay */}
                  <div className="relative rounded-md border border-border bg-slate-200 dark:bg-slate-900/60 p-4 flex items-center justify-center overflow-auto min-h-[460px]">
                    <div
                      className="relative bg-white shadow-md select-none"
                      style={{
                        width: canvasDims.width || 'auto',
                        height: canvasDims.height || 'auto',
                      }}
                    >
                      {/* The Underlying Rendered Page Canvas */}
                      <canvas ref={canvasRef} className="block pointer-events-none" />

                      {/* Interactive Selection Overlay */}
                      <div
                        ref={overlayRef}
                        onPointerDown={handlePointerDown}
                        onPointerMove={handlePointerMove}
                        onPointerUp={handlePointerUp}
                        className="absolute inset-0 cursor-crosshair touch-none"
                        style={{ width: canvasDims.width, height: canvasDims.height }}
                      >
                        {/* Render Existing Redaction Boxes on Current Page */}
                        {currentPageRedactions.map((r, idx) => {
                          const box = getCanvasRectForRedaction(r);
                          if (!box) return null;

                          return (
                            <div
                              key={r.id}
                              style={{
                                position: 'absolute',
                                left: `${box.left}px`,
                                top: `${box.top}px`,
                                width: `${box.width}px`,
                                height: `${box.height}px`,
                              }}
                              className="group bg-black/90 hover:bg-black text-white border border-rose-500 shadow-sm transition-all flex items-start justify-between p-1 overflow-hidden"
                            >
                              <span className="text-[10px] font-bold tracking-tight bg-rose-600 px-1 py-0.2 rounded text-white leading-none">
                                #{idx + 1}
                              </span>

                              <button
                                type="button"
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  removeRedaction(r.id);
                                }}
                                className="w-4 h-4 rounded bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-center text-[10px] shadow"
                                title="Delete redaction zone"
                              >
                                ×
                              </button>
                            </div>
                          );
                        })}

                        {/* Active Dragging Selection Rectangle */}
                        {isDrawing && dragStart && dragCurrent && (
                          <div
                            style={{
                              position: 'absolute',
                              left: `${Math.min(dragStart.x, dragCurrent.x)}px`,
                              top: `${Math.min(dragStart.y, dragCurrent.y)}px`,
                              width: `${Math.abs(dragCurrent.x - dragStart.x)}px`,
                              height: `${Math.abs(dragCurrent.y - dragStart.y)}px`,
                            }}
                            className="bg-black/60 border-2 border-dashed border-rose-500 pointer-events-none"
                          />
                        )}
                      </div>
                    </div>
                  </div>

                  <p className="text-[11px] text-muted text-center italic">
                    💡 Click and drag across any text or area on the page above to draw a redaction zone.
                  </p>
                </div>

                {/* Right Col: Redaction Zones List & Execution Panel */}
                <div className="space-y-4">
                  <div className="p-4 rounded-md bg-surface border border-border shadow-sm space-y-4">
                    <div className="flex items-center justify-between pb-3 border-b border-border">
                      <div className="flex items-center gap-2">
                        <Layers size={16} className="text-brand" />
                        <h4 className="font-bold text-xs uppercase tracking-wider text-ink">
                          Configured Zones ({redactions.length})
                        </h4>
                      </div>

                      {redactions.length > 0 && (
                        <button
                          type="button"
                          onClick={clearAllRedactions}
                          className="text-[11px] text-muted hover:text-rose-500 transition-colors"
                        >
                          Clear All
                        </button>
                      )}
                    </div>

                    {redactions.length === 0 ? (
                      <div className="py-8 text-center text-xs text-muted space-y-1">
                        <p>No redaction zones yet.</p>
                        <p className="text-[11px]">Click & drag on the document preview to draw blackout zones.</p>
                      </div>
                    ) : (
                      <div className="max-h-[300px] overflow-y-auto space-y-2 pr-1">
                        {redactions.map((r, idx) => (
                          <div
                            key={r.id}
                            className={`p-2.5 rounded-md border text-xs flex items-center justify-between transition-colors ${
                              r.page === currentPage
                                ? 'border-brand-500 bg-brand-50/20 dark:bg-brand-950/20'
                                : 'border-border bg-paper hover:bg-slate-50 dark:hover:bg-slate-900'
                            }`}
                          >
                            <button
                              type="button"
                              onClick={() => setCurrentPage(r.page)}
                              className="text-left space-y-0.5 flex-1"
                            >
                              <div className="font-semibold text-ink line-clamp-1">
                                #{idx + 1}: {r.label}
                              </div>
                              <div className="text-[10px] text-muted flex items-center gap-2">
                                <span className="font-bold text-brand">Page {r.page}</span>
                                <span>•</span>
                                <span>{r.width}×{r.height} pt at ({r.x}, {r.y})</span>
                              </div>
                            </button>

                            <button
                              type="button"
                              onClick={() => removeRedaction(r.id)}
                              className="text-muted hover:text-rose-500 p-1 rounded transition-colors"
                              title="Remove zone"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Additional Options */}
                    <div className="pt-3 border-t border-border space-y-2">
                      <label className="flex items-center gap-2 cursor-pointer text-xs text-ink">
                        <input
                          type="checkbox"
                          checked={preserveUnaffected}
                          onChange={(e) => setPreserveUnaffected(e.target.checked)}
                          className="rounded border-border text-brand focus:ring-brand"
                        />
                        <span>Preserve unaffected pages as vector text</span>
                      </label>
                      <p className="text-[10px] text-muted pl-6">
                        Leaves pages without redactions completely untouched for maximum sharpness and searchability.
                      </p>
                    </div>

                    {/* Main Redaction Action Button */}
                    <div className="pt-2">
                      <button
                        type="button"
                        disabled={!isFormValid || isProcessing}
                        onClick={handleRedactPdf}
                        className={`w-full py-3.5 rounded-md font-bold text-xs flex items-center justify-center gap-2 shadow-subtle transition-all ${
                          isFormValid
                            ? 'bg-brand-600 hover:bg-brand-700 text-white shadow-brand-500/25 cursor-pointer transform hover:-translate-y-0.5'
                            : 'bg-border text-slate-400 dark:text-slate-600 cursor-not-allowed shadow-none'
                        }`}
                      >
                        <ShieldAlert size={16} />
                        <span>
                          Apply Permanent Redaction ({redactions.length} {redactions.length === 1 ? 'zone' : 'zones'})
                        </span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          )}

          {errorMessage && (
            <div className="p-4 rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300 text-xs flex items-start gap-2.5">
              <AlertTriangle size={16} className="shrink-0 mt-0.5" />
              <div>
                <strong>Redaction Error:</strong> {errorMessage}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
