'use client';

import React, { useMemo, useState } from 'react';
import { PDFDocument } from 'pdf-lib';
import { FileText, Layers, RefreshCw, ShieldCheck } from 'lucide-react';
import { PdfDropzone } from '@/components/common/PdfDropzone';
import { ProcessingProgress } from '@/components/common/ProcessingProgress';
import { ResultPanel, ResultFileItem } from '@/components/common/ResultPanel';
import { assertToolExecutionAccess } from '@/lib/tools/clientAccess';
import { normalizePdfInput } from '@/lib/pdfInputNormalizer';
import { mergePdfs, splitPdfEveryNPages } from '@/lib/pdfEngine';
import { performPdfCompression } from '@/lib/tools/compressPdf';
import { sanitizeBaseName, sanitizeDownloadFilename } from '@/lib/downloadContract';

type BatchOperation = 'merge' | 'split' | 'compress';

const MAX_FILES = 10;
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const MAX_TOTAL_BYTES = 50 * 1024 * 1024;

export function BatchPdfProcessingTool() {
  const [files, setFiles] = useState<File[]>([]);
  const [operation, setOperation] = useState<BatchOperation>('compress');
  const [pagesPerPart, setPagesPerPart] = useState(5);
  const [isProcessing, setIsProcessing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [results, setResults] = useState<ResultFileItem[] | null>(null);
  const [error, setError] = useState('');

  const totalBytes = useMemo(() => files.reduce((sum, file) => sum + file.size, 0), [files]);
  const totalSizeLabel = (totalBytes / (1024 * 1024)).toFixed(2);

  const handleFilesSelected = async (selected: File[]) => {
    setError('');
    setResults(null);
    setFiles([]);
    if (selected.length === 0) return;
    if (selected.length > MAX_FILES) {
      setError(`Choose no more than ${MAX_FILES} PDF files at a time.`);
      return;
    }
    const invalid = selected.find((file) =>
      file.size > MAX_FILE_BYTES ||
      !(file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'))
    );
    if (invalid) {
      setError(`${invalid.name} is not a supported PDF or exceeds the 20 MB per-file limit.`);
      return;
    }
    const bytes = selected.reduce((sum, file) => sum + file.size, 0);
    if (bytes > MAX_TOTAL_BYTES) {
      setError('The combined file size must be 50 MB or less to protect browser memory.');
      return;
    }
    setFiles(selected);
  };

  const reset = () => {
    setFiles([]);
    setResults(null);
    setError('');
    setProgress(0);
    setStatus('');
  };

  const processFiles = async () => {
    if (files.length === 0 || isProcessing) return;
    if (operation === 'merge' && files.length < 2) {
      setError('Select at least two PDFs to merge.');
      return;
    }
    setIsProcessing(true);
    setError('');
    setResults(null);
    setProgress(2);
    try {
      // Reject invalid settings and malformed inputs before charging a daily run.
      if (operation === 'split' && (!Number.isInteger(pagesPerPart) || pagesPerPart < 1 || pagesPerPart > 100)) {
        throw new Error('Pages per output PDF must be a whole number between 1 and 100.');
      }
      setStatus('Validating selected PDFs locally...');
      const buffers: ArrayBuffer[] = [];
      for (let index = 0; index < files.length; index += 1) {
        const normalized = await normalizePdfInput(files[index], {
          requirePdfHeader: true,
          toolName: 'Batch PDF Processing',
        });
        const inspectedDoc = await PDFDocument.load(normalized.arrayBuffer.slice(0));
        if (inspectedDoc.getPageCount() < 1) {
          throw new Error(files[index].name + ': the PDF contains no pages.');
        }
        buffers.push(normalized.arrayBuffer);
        setProgress(5 + Math.round(((index + 1) / files.length) * 15));
      }

      // The per-tool server quota is consumed only after all PDFs and settings pass preflight.
      const access = await assertToolExecutionAccess('batch-pdf-processing');
      if (!access.allowed) throw new Error(access.error || 'Please sign in to use this tool.');

      const output: ResultFileItem[] = [];
      if (operation === 'merge') {
        setStatus('Combining PDFs in the selected file order...');
        const bytes = await mergePdfs(buffers);
        output.push({
          name: sanitizeDownloadFilename(`${sanitizeBaseName(files[0].name)} - Batch Merged`, 'pdf'),
          bytes,
        });
      } else if (operation === 'split') {
        for (let index = 0; index < buffers.length; index += 1) {
          setStatus(`Splitting ${files[index].name} (${index + 1} of ${files.length})...`);
          const parts = await splitPdfEveryNPages(
            buffers[index],
            pagesPerPart,
            `${String(index + 1).padStart(2, '0')} - ${sanitizeBaseName(files[index].name)}`
          );
          output.push(...parts.map((part) => ({ name: part.name, bytes: part.bytes })));
          setProgress(20 + Math.round(((index + 1) / buffers.length) * 75));
        }
      } else {
        for (let index = 0; index < buffers.length; index += 1) {
          setStatus(`Optimizing ${files[index].name} (${index + 1} of ${files.length})...`);
          const compressed = await performPdfCompression(
            buffers[index],
            `${String(index + 1).padStart(2, '0')} - ${sanitizeBaseName(files[index].name)}`,
            'balanced',
            (percent, message) => {
              setStatus(`${files[index].name}: ${message}`);
              setProgress(20 + Math.round(((index + percent / 100) / buffers.length) * 75));
            }
          );
          const sizeChange = compressed.originalSize - compressed.newSize;
          const outcome = sizeChange > 0
            ? `reduced by ${sizeChange} bytes (${compressed.deltaPercent}%).`
            : sizeChange < 0
              ? `grew by ${Math.abs(sizeChange)} bytes (${Math.abs(compressed.deltaPercent)}%).`
              : 'remained the same size.';
          const detail = `Original: ${compressed.originalSize} bytes; output: ${compressed.newSize} bytes; ${outcome} ${compressed.summaryText} PDF structure verified by pdf-lib and PDF.js.`;
          output.push({ name: compressed.filename, bytes: compressed.bytes, detail });
        }
      }

      if (output.length === 0) throw new Error('No output files were produced. Check that the PDFs contain pages.');
      setResults(output);
      setProgress(100);
      setStatus('All selected files have been processed.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Batch processing failed. Please try again.');
    } finally {
      setIsProcessing(false);
    }
  };

  if (results) {
    return (
      <ResultPanel
        title="Batch processing complete"
        subtitle={`${results.length} output file(s) are ready. Download individually or as one ZIP archive.`}
        files={results}
        onReset={reset}
      />
    );
  }

  return (
    <div className="mx-auto w-full max-w-3xl space-y-6">
      <div className="rounded-xl border border-border bg-surface p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-brand/10 text-brand">
            <Layers size={22} aria-hidden="true" />
          </div>
          <div>
            <h2 className="font-semibold text-ink">One workflow. Multiple PDFs.</h2>
            <p className="text-xs text-muted">Choose an operation and apply it to a group of documents.</p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3" role="group" aria-label="Batch operation">
          {([
            ['compress', 'Compress each PDF', 'Optimize each file separately'],
            ['split', 'Split each PDF', 'Create page-range parts'],
            ['merge', 'Merge all PDFs', 'Combine in selected order'],
          ] as const).map(([value, label, description]) => (
            <button
              key={value}
              type="button"
              onClick={() => setOperation(value)}
              disabled={isProcessing}
              aria-pressed={operation === value}
              className={`rounded-lg border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand ${operation === value ? 'border-brand bg-brand/5' : 'border-border bg-paper hover:border-brand/50'}`}
            >
              <span className="block text-sm font-semibold text-ink">{label}</span>
              <span className="mt-1 block text-xs text-muted">{description}</span>
            </button>
          ))}
        </div>

        {operation === 'merge' && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
            Note: merged page content is preserved, but interactive form fields, bookmarks, and some document-level metadata may not carry over. Review the merged PDF before relying on it.
          </p>
        )}

        {operation === 'split' && (
          <label className="block max-w-xs space-y-1 text-sm text-ink">
            <span className="font-medium">Pages per output PDF</span>
            <input
              type="number"
              min={1}
              max={100}
              value={pagesPerPart}
              onChange={(event) => setPagesPerPart(Math.max(1, Math.min(100, Number(event.target.value) || 1)))}
              className="w-full rounded-md border border-border bg-paper px-3 py-2"
            />
          </label>
        )}

        <div className="rounded-lg border border-border bg-paper p-3 text-xs text-muted flex items-start gap-2">
          <ShieldCheck size={16} className="mt-0.5 shrink-0 text-brand" />
          <p>Files are processed in your browser and are not uploaded by this tool. Limit: {MAX_FILES} PDFs, 20 MB each, 50 MB total. Processing speed depends on your device.</p>
        </div>
      </div>

      {files.length === 0 ? (
        <PdfDropzone
          multiple
          accept=".pdf,application/pdf"
          title="Choose multiple PDF files"
          subtitle="Select up to 10 PDFs to process together"
          supportedFormats="PDF only · 20 MB per file · 50 MB total"
          onFilesSelected={handleFilesSelected}
        />
      ) : (
        <div className="rounded-xl border border-border bg-surface p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="font-semibold text-ink">{files.length} PDF files selected</h3>
              <p className="text-xs text-muted">{totalSizeLabel} MB total · merge order follows the selection order</p>
            </div>
            <button type="button" onClick={reset} disabled={isProcessing} className="inline-flex items-center gap-2 rounded-md border border-border px-3 py-2 text-xs font-semibold text-ink disabled:opacity-50">
              <RefreshCw size={14} /> Change files
            </button>
          </div>
          <ol className="max-h-64 divide-y divide-border overflow-y-auto rounded-lg border border-border">
            {files.map((file, index) => (
              <li key={`${file.name}-${file.lastModified}-${index}`} className="flex items-center justify-between gap-3 px-3 py-2.5 text-sm">
                <span className="flex min-w-0 items-center gap-2 text-ink">
                  <FileText size={15} className="shrink-0 text-brand" />
                  <span className="truncate">{index + 1}. {file.name}</span>
                </span>
                <span className="shrink-0 text-xs text-muted">{(file.size / (1024 * 1024)).toFixed(2)} MB</span>
              </li>
            ))}
          </ol>
          <button
            type="button"
            onClick={processFiles}
            disabled={isProcessing || (operation === 'merge' && files.length < 2)}
            className="w-full rounded-lg bg-brand px-5 py-3.5 text-sm font-bold text-white transition-colors hover:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {isProcessing ? 'Processing...' : operation === 'merge' ? 'Merge PDFs' : operation === 'split' ? 'Split all PDFs' : 'Compress all PDFs'}
          </button>
        </div>
      )}

      {isProcessing && <ProcessingProgress progress={progress} statusText={status || 'Processing locally...'} />}
      {error && <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    </div>
  );
}
