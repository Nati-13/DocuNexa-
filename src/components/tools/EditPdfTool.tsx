'use client';

import React, { useState } from 'react';
import { PdfDropzone } from '@/components/common/PdfDropzone';
import { ResultPanel, ResultFileItem } from '@/components/common/ResultPanel';
import { getPdfJs, getPdfJsDocumentParams } from '@/lib/pdfReader';
import { addWatermarkToPdf } from '@/lib/pdfEngine';
import { sanitizeDownloadFilename } from '@/lib/downloadContract';
import { screenToPdfCoordinates, ScreenPoint } from '@/lib/pdfCoordinates';
import { PDFDocument } from 'pdf-lib';
import { normalizePdfInput } from '@/lib/pdfInputNormalizer';
import { assertToolExecutionAccess } from '@/lib/tools/clientAccess';
import { PdfWorkspace } from '@/components/pdf/PdfWorkspace';
import {
  Type,
  Sliders,
  Move,
  AlertCircle,
  Sparkles,
  FileText,
  AlignLeft,
  Check
} from 'lucide-react';

const ANNOTATION_COLORS = [
  { name: 'Pitch Black', hex: '#0f172a', rgb: { r: 0.06, g: 0.09, b: 0.16 } },
  { name: 'Royal Blue', hex: '#2563eb', rgb: { r: 0.15, g: 0.39, b: 0.92 } },
  { name: 'Ruby Red', hex: '#dc2626', rgb: { r: 0.86, g: 0.15, b: 0.15 } },
  { name: 'Emerald Green', hex: '#059669', rgb: { r: 0.02, g: 0.59, b: 0.41 } },
  { name: 'Amber Orange', hex: '#d97706', rgb: { r: 0.85, g: 0.47, b: 0.02 } },
  { name: 'Purple Violet', hex: '#7c3aed', rgb: { r: 0.49, g: 0.23, b: 0.93 } },
];

export function EditPdfTool() {
  const [file, setFile] = useState<File | null>(null);
  const [fileBuffer, setFileBuffer] = useState<ArrayBuffer | null>(null);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [currentPage, setCurrentPage] = useState<number>(1);

  // Annotation text parameters
  const [annotationText, setAnnotationText] = useState<string>('Approved by DocuNexa');
  const [fontSize, setFontSize] = useState<number>(18);
  const [opacity, setOpacity] = useState<number>(1.0);
  const [selectedColor, setSelectedColor] = useState(ANNOTATION_COLORS[0]);
  const [position, setPosition] = useState<ScreenPoint>({ x: 100, y: 150 });
  const [pageScope, setPageScope] = useState<'current' | 'all'>('current');

  // Processing & Results
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [resultFiles, setResultFiles] = useState<ResultFileItem[] | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleFileSelected = async (files: File[]) => {
    if (!files || files.length === 0) return;
    const selected = files[0];
    setErrorMessage(null);
    setResultFiles(null);
    setFile(null);
    setFileBuffer(null);
    setTotalPages(0);

    setCurrentPage(1);

    try {
      const norm = await normalizePdfInput(selected, { toolName: 'Text Annotation Stamp (Beta)' });
      const pdfjs = await getPdfJs();
      const task = pdfjs.getDocument(getPdfJsDocumentParams(norm.uint8Array.slice(0)));
      let doc: any = null;
      try {
        doc = await task.promise;
        setFile(selected);
        setFileBuffer(norm.arrayBuffer);
        setTotalPages(doc.numPages);
        setCurrentPage(1);
      } finally {
        try { if (doc && typeof doc.destroy === 'function') await doc.destroy(); } catch { /* best-effort cleanup */ }
        try { if (typeof task.destroy === 'function') await task.destroy(); } catch { /* best-effort cleanup */ }
      }
    } catch (err: any) {
      console.error('Failed to load PDF for text stamping:', err);
      setErrorMessage(err.message || 'The selected file could not be read or is corrupted.');
    }
  };

  const handleApplyAnnotation = async () => {
    if (!file || !fileBuffer) return;
    if (!annotationText.trim()) { setErrorMessage('Enter the text you want to stamp onto the PDF.'); return; }

    // Enforce signup-required setting before execution
    const access = await assertToolExecutionAccess('edit-pdf');
    if (!access.allowed) {
      setErrorMessage(access.error || 'Authentication required. Please sign in or create an account to use this tool.');
      return;
    }

    setIsProcessing(true);
    setErrorMessage(null);

    try {
      const norm = await normalizePdfInput(file, { toolName: 'Text Annotation Stamp (Beta)' });
      const srcDoc = await PDFDocument.load(norm.uint8Array.slice(0));
      const pages = srcDoc.getPages();
      const selectedPage = pageScope === 'current' ? currentPage : 1;
      const pageForCoordinates = pages[selectedPage - 1];
      if (!pageForCoordinates) throw new Error('The selected page is not available in this PDF.');
      const { width: pWidth, height: pHeight } = pageForCoordinates.getSize();

      const pdfCoords = screenToPdfCoordinates(
        { x: position.x, y: position.y, width: 0, height: 0 },
        { width: pWidth, height: pHeight },
        1.0
      );

      const targetPages = pageScope === 'current' ? [selectedPage] : undefined;

      const editedBytes = await addWatermarkToPdf(norm.arrayBuffer, {
        text: annotationText,
        opacity,
        rotation: 0, // Horizontal text for annotation
        fontSize,
        color: selectedColor.rgb,
        x: pdfCoords.x,
        y: pdfCoords.y,
        targetPages,
      });

      // Verify page integrity and that the requested stamp is present on
      // every target page, not merely that a PDF byte stream was produced.
      const verifiedDoc = await PDFDocument.load(editedBytes.slice(0));
      if (verifiedDoc.getPageCount() !== totalPages) {
        throw new Error('Edit processing failed: Output page count changed from ' + totalPages + ' to ' + verifiedDoc.getPageCount() + '.');
      }
      const verificationPdfJs = await getPdfJs();
      const verificationTask = verificationPdfJs.getDocument(getPdfJsDocumentParams(editedBytes.slice(0)));
      const verificationDoc = await verificationTask.promise;
      try {
        const pagesToVerify = targetPages || Array.from({ length: totalPages }, (_, index) => index + 1);
        for (const pageNumber of pagesToVerify) {
          const page = await verificationDoc.getPage(pageNumber);
          try {
            const pageText = (await page.getTextContent()).items.map((item: any) => item.str || '').join(' ');
            if (!pageText.includes(annotationText.trim())) {
              throw new Error('Stamp verification failed: the requested text was not found on output page ' + pageNumber + '.');
            }
          } finally { if (typeof page.cleanup === 'function') page.cleanup(); }
        }
      } finally {
        await verificationDoc.destroy();
        if (typeof verificationTask.destroy === 'function') await verificationTask.destroy();
      }

      const outputFilename = sanitizeDownloadFilename(file.name, 'pdf', 'edited');

      setResultFiles([
        {
          name: outputFilename,
          bytes: editedBytes,
          size: editedBytes.byteLength,
        },
      ]);
    } catch (err: any) {
      console.error('Edit PDF error:', err);
      setErrorMessage(err.message || 'Failed to edit PDF document.');
    } finally {
      setIsProcessing(false);
    }
  };

  const handleReset = () => {
    setFile(null);
    setFileBuffer(null);
    setCurrentPage(1);
    setResultFiles(null);
    setErrorMessage(null);
    setCurrentPage(1);
  };

  if (resultFiles) {
    return (
      <ResultPanel
        title="Text Stamp Applied Successfully!"
        subtitle="Your text annotations have been permanently embedded onto the document."
        files={resultFiles}
        onReset={handleReset}
      />
    );
  }

  if (file && fileBuffer) {
    return (
      <div className="w-full space-y-4">
        {errorMessage && (
          <div className="p-4 rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300 text-xs flex items-center gap-2">
            <AlertCircle size={16} className="shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div className="p-3.5 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1 text-left">
          <div className="font-semibold flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
            <AlertCircle size={15} />
            <span>Text Annotation Stamping Only (Beta)</span>
          </div>
          <p className="text-[11px] text-muted">
            This tool places text stamp annotations onto document pages. It does not provide full vector drawing, freehand sketching, shapes, or underlying PDF text reflow.
          </p>
        </div>

        <PdfWorkspace
          title="Text Annotation Stamp (Beta)"
          filename={file.name}
          totalPages={totalPages}
          onCurrentPageChange={setCurrentPage}
          pdfBuffer={fileBuffer}
          mode="watermark"
          watermarkProps={{
            text: annotationText,
            fontSize,
            opacity,
            rotation: 0,
            colorHex: selectedColor.hex,
            position,
            onPositionChange: setPosition,
          }}
          onApply={handleApplyAnnotation}
          onReset={handleReset}
          isProcessing={isProcessing}
          applyButtonLabel="Stamp Text onto PDF"
        >
          {/* Side Panel Controls */}
          <div className="space-y-4">
            {/* Annotation Text Input */}
            <div>
              <label htmlFor="edit-pdf-annotation-text" className="text-xs font-semibold text-ink block mb-1.5">
                Annotation Text
              </label>
              <textarea
                id="edit-pdf-annotation-text"
                value={annotationText}
                onChange={(e) => setAnnotationText(e.target.value)}
                placeholder="Type text to place onto the document..."
                rows={3}
                className="w-full px-3.5 py-2.5 rounded-md border border-border bg-surface text-ink text-xs font-semibold focus:ring-2 focus:ring-brand outline-hidden"
              />
              <p className="text-[11px] text-muted mt-1 flex items-center gap-1">
                <Move size={12} /> Drag the text box anywhere directly on the PDF!
              </p>
            </div>

            {/* Font Size */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-ink">
                  Font Size
                </label>
                <span className="text-xs font-mono font-bold text-muted">
                  {fontSize} pt
                </span>
              </div>
              <input
                type="range"
                min="10"
                max="48"
                step="2"
                value={fontSize}
                onChange={(e) => setFontSize(parseInt(e.target.value, 10))}
                className="w-full accent-brand-600 cursor-pointer"
              />
            </div>

            {/* Opacity */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-xs font-semibold text-ink">
                  Opacity
                </label>
                <span className="text-xs font-mono font-bold text-muted">
                  {Math.round(opacity * 100)}%
                </span>
              </div>
              <input
                type="range"
                min="0.2"
                max="1.0"
                step="0.1"
                value={opacity}
                onChange={(e) => setOpacity(parseFloat(e.target.value))}
                className="w-full accent-brand-600 cursor-pointer"
              />
            </div>

            {/* Color Palette */}
            <div>
              <label className="text-xs font-semibold text-ink block mb-1.5">
                Text Color
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {ANNOTATION_COLORS.map((col) => (
                  <button
                    key={col.name}
                    type="button"
                    onClick={() => setSelectedColor(col)}
                    className={`p-2 rounded-md border text-left flex items-center gap-2 transition-all ${
                      selectedColor.name === col.name
                        ? 'border-brand-600 bg-brand-50 dark:bg-brand-950/40 shadow-xs'
                        : 'border-border hover:bg-slate-50 dark:hover:bg-surface'
                    }`}
                  >
                    <span
                      className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/20"
                      style={{ backgroundColor: col.hex }}
                    />
                    <span className="text-[11px] font-semibold text-ink truncate">
                      {col.name.split(' ')[0]}
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {/* Page Scope */}
            <div>
              <label className="text-xs font-semibold text-ink block mb-1.5">
                Apply Text To
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPageScope('current')}
                  className={`py-2 px-3 rounded-md text-xs font-bold transition-all ${
                    pageScope === 'current'
                      ? 'bg-brand-600 text-white shadow-xs'
                      : 'bg-paper text-ink hover:bg-paper'
                  }`}
                >
                  Current Page ({currentPage}) Only
                </button>
                <button
                  type="button"
                  onClick={() => setPageScope('all')}
                  className={`py-2 px-3 rounded-md text-xs font-bold transition-all ${
                    pageScope === 'all'
                      ? 'bg-brand-600 text-white shadow-xs'
                      : 'bg-paper text-ink hover:bg-paper'
                  }`}
                >
                  All {totalPages} Pages
                </button>
              </div>
            </div>
          </div>
        </PdfWorkspace>
      </div>
    );
  }

  return (
    <div className="w-full space-y-6">
      <div className="text-center max-w-2xl mx-auto space-y-2">
        <h2 className="text-2xl sm:text-3xl font-extrabold text-ink tracking-tight">
          Text Annotation Stamp (Beta)
        </h2>
        <p className="text-sm text-muted leading-relaxed">
          Place custom text annotations, headers, and approval stamps onto PDF pages with exact coordinates and custom colors.
        </p>
      </div>

      <div className="max-w-xl mx-auto p-3.5 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-1 text-left">
        <div className="font-semibold flex items-center gap-1.5 text-amber-800 dark:text-amber-300">
          <AlertCircle size={15} />
          <span>Text Annotation Stamping Only (Beta)</span>
        </div>
        <p className="text-[11px] text-muted">
          This tool places text stamp annotations onto document pages. It does not provide full vector drawing, freehand sketching, shapes, or underlying PDF text reflow.
        </p>
      </div>

      <PdfDropzone
        onFilesSelected={handleFileSelected}
        accept=".pdf,application/pdf"
        title="Drop a PDF to Add Text Stamp"
        subtitle="Draggable text stamps • Custom colors & opacity • Client-Side & Free"
      />
    </div>
  );
}
