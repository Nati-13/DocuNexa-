'use client';

import React, { useState } from 'react';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { PdfDropzone } from '@/components/common/PdfDropzone';
import { ResultPanel, ResultFileItem } from '@/components/common/ResultPanel';
import { ProcessingProgress } from '@/components/common/ProcessingProgress';
import { assertToolExecutionAccess } from '@/lib/tools/clientAccess';
import { getPdfJs, getPdfJsDocumentParams, reconstructPageLines } from '@/lib/pdfReader';
import { downloadFile } from '@/lib/cutter';
import { sanitizeDownloadFilename } from '@/lib/downloadContract';
import { translatePdfDocument, TranslationResult } from '@/lib/tools/translatePdf';

const MAX_PDF_BYTES = 25 * 1024 * 1024;

function safePdfFile(file: File): void {
  if (!(file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf'))) {
    throw new Error('Choose a PDF document.');
  }
  if (file.size === 0 || file.size > MAX_PDF_BYTES) {
    throw new Error('The PDF must be non-empty and no larger than 25 MB.');
  }
}

/**
 * Parse and bound a selected PDF before the user starts a quota-counted run.
 * This prevents fake .pdf files, parser failures, and known page-limit violations
 * from consuming a daily allowance. The caller still opens the document again
 * for its actual operation after server authorization succeeds.
 */
async function inspectPdfFileBeforeRun(file: File, toolName: string, maxPages?: number): Promise<number> {
  safePdfFile(file);
  const pdfjs = await getPdfJs();
  const task = pdfjs.getDocument(getPdfJsDocumentParams(await file.arrayBuffer()));
  let doc: any = null;
  try {
    doc = await task.promise;
    const pageCount = Number(doc?.numPages) || 0;
    if (pageCount < 1) {
      throw new Error(toolName + ' could not find any readable pages in this PDF.');
    }
    if (typeof maxPages === 'number' && pageCount > maxPages) {
      throw new Error(toolName + ' supports up to ' + maxPages + ' pages per PDF. This file contains ' + pageCount + ' pages.');
    }
    return pageCount;
  } finally {
    try { if (doc && typeof doc.destroy === 'function') await doc.destroy(); } catch { /* best-effort cleanup */ }
    try { if (task && typeof task.destroy === 'function') await task.destroy(); } catch { /* best-effort cleanup */ }
  }
}

function WorkspaceFrame({ children, note }: { children: React.ReactNode; note?: string }) {
  return (
    <div className="mx-auto w-full max-w-3xl space-y-5">
      {note && <div className="rounded-lg border border-border bg-paper p-3 text-xs text-muted">{note}</div>}
      {children}
    </div>
  );
}

function ErrorNote({ value }: { value: string }) {
  return value ? <p role="alert" className="rounded-lg border border-red-300 bg-red-50 p-3 text-sm text-red-800">{value}</p> : null;
}

function ActionButton({ children, onClick, disabled }: { children: React.ReactNode; onClick: () => void; disabled?: boolean }) {
  return <button type="button" onClick={onClick} disabled={disabled} className="w-full rounded-lg bg-brand px-5 py-3 text-sm font-bold text-white hover:bg-brand/90 disabled:cursor-not-allowed disabled:opacity-50">{children}</button>;
}

async function resolvePdfImageObject(page: any, objectId: string): Promise<any> {
  // PDF.js CanvasGraphics uses the "g_" prefix for objects stored in the
  // document-wide common object pool; all other image objects are page-scoped.
  const objectPool = objectId.startsWith('g_') ? page.commonObjs : page.objs;
  if (!objectPool || typeof objectPool.get !== 'function') {
    throw new Error('PDF.js did not expose the object pool for embedded image "' + objectId + '".');
  }

  try {
    const resolved = objectPool.get(objectId);
    if (resolved) return resolved;
  } catch {
    // The decoded image may not be available until the page render resolves it.
  }

  return await new Promise((resolve, reject) => {
    const timeout = window.setTimeout(() => reject(new Error('Timed out while resolving embedded image "' + objectId + '" from the PDF.js ' + (objectId.startsWith('g_') ? 'common' : 'page') + ' object pool.')), 10000);
    try {
      objectPool.get(objectId, (value: any) => {
        window.clearTimeout(timeout);
        resolve(value);
      });
    } catch (cause) {
      window.clearTimeout(timeout);
      reject(cause);
    }
  });
}

async function renderPageToResolveImageObjects(page: any): Promise<void> {
  // getOperatorList() exposes image-paint operator IDs but does not guarantee
  // that PDF.js has materialized the corresponding decoded image objects.
  // A bounded render pass asks the worker to decode/transfer those objects.
  // The small page canvas is discarded; exported PNGs still come from the
  // original embedded image objects, not from page screenshots.
  const fullViewport = page.getViewport({ scale: 1 });
  const maxSide = 1024;
  const maxPixels = 1_000_000;
  const scale = Math.min(
    0.15,
    maxSide / Math.max(1, fullViewport.width),
    maxSide / Math.max(1, fullViewport.height),
    Math.sqrt(maxPixels / Math.max(1, fullViewport.width * fullViewport.height))
  );
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.ceil(viewport.width));
  canvas.height = Math.max(1, Math.ceil(viewport.height));
  const context = canvas.getContext('2d');
  if (!context) {
    throw new Error('The browser could not create the small temporary canvas needed to decode PDF image objects.');
  }

  try {
    const renderTask = page.render({ canvasContext: context, viewport, background: '#ffffff' });
    await renderTask.promise;
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

async function embeddedPdfImageToPng(image: any): Promise<Blob> {
  const width = Math.floor(Number(image?.width || image?.w));
  const height = Math.floor(Number(image?.height || image?.h));
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) {
    throw new Error('The embedded image has invalid dimensions.');
  }
  if (width > 8192 || height > 8192 || width * height > 16_000_000) {
    throw new Error('The embedded image exceeds the 16-million-pixel safety limit.');
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Your browser could not create an image canvas.');

  try {
    const drawable = image?.bitmap || image?.image || (image && !image?.data ? image : null);
    if (drawable && typeof context.drawImage === 'function') {
      context.drawImage(drawable as CanvasImageSource, 0, 0, width, height);
    } else if (image?.data) {
      const source = image.data instanceof Uint8Array || image.data instanceof Uint8ClampedArray
        ? image.data
        : new Uint8Array(image.data);
      const pixels = context.createImageData(width, height);
      const pixelCount = width * height;

      if (source.length === pixelCount * 4) {
        pixels.data.set(source.subarray(0, pixelCount * 4));
      } else if (source.length === pixelCount * 3) {
        for (let i = 0, j = 0; i < source.length; i += 3, j += 4) {
          pixels.data[j] = source[i];
          pixels.data[j + 1] = source[i + 1];
          pixels.data[j + 2] = source[i + 2];
          pixels.data[j + 3] = 255;
        }
      } else if (source.length === pixelCount) {
        for (let i = 0, j = 0; i < source.length; i += 1, j += 4) {
          pixels.data[j] = source[i];
          pixels.data[j + 1] = source[i];
          pixels.data[j + 2] = source[i];
          pixels.data[j + 3] = 255;
        }
      } else if (source.length === Math.ceil(width / 8) * height && image.kind === 1) {
        const rowBytes = Math.ceil(width / 8);
        for (let y = 0; y < height; y += 1) {
          for (let x = 0; x < width; x += 1) {
            const bit = (source[y * rowBytes + Math.floor(x / 8)] >> (7 - (x % 8))) & 1;
            const value = bit ? 0 : 255;
            const offset = (y * width + x) * 4;
            pixels.data[offset] = value;
            pixels.data[offset + 1] = value;
            pixels.data[offset + 2] = value;
            pixels.data[offset + 3] = 255;
          }
        }
      } else {
        throw new Error('The embedded image uses an unsupported PDF image encoding.');
      }
      context.putImageData(pixels, 0, 0);
    } else {
      throw new Error('PDF.js did not expose decoded pixel data for this embedded image.');
    }

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => blob ? resolve(blob) : reject(new Error('Could not encode the extracted image as PNG.')), 'image/png');
    });
  } finally {
    canvas.width = 0;
    canvas.height = 0;
  }
}

export function PdfMetadataEditorTool() {
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [author, setAuthor] = useState('');
  const [subject, setSubject] = useState('');
  const [keywords, setKeywords] = useState('');
  const [creator, setCreator] = useState('');
  const [producer, setProducer] = useState('');
  const [removeStandard, setRemoveStandard] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<ResultFileItem[] | null>(null);

  const chooseFile = async (files: File[]) => {
    const selected = files[0];
    if (!selected) return;
    setError('');
    setResults(null);
    setFile(null);
    setTitle('');
    setAuthor('');
    setSubject('');
    setKeywords('');
    setCreator('');
    setProducer('');
    try {
      safePdfFile(selected);
      const doc = await PDFDocument.load(await selected.arrayBuffer());
      setTitle(doc.getTitle() || '');
      setAuthor(doc.getAuthor() || '');
      setSubject(doc.getSubject() || '');
      setKeywords(doc.getKeywords() || '');
      setCreator(doc.getCreator() || '');
      setProducer(doc.getProducer() || '');
      setFile(selected);
    } catch (cause) {
      setFile(null);
      setError(cause instanceof Error ? cause.message : 'Could not read PDF metadata.');
    }
  };

  const save = async () => {
    if (!file || busy) return;
    setBusy(true);
    setError('');
    try {
      const access = await assertToolExecutionAccess('pdf-metadata-editor');
      if (!access.allowed) throw new Error(access.error || 'Tool access could not be verified.');
      const doc = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false });
      if (removeStandard) {
        doc.setTitle(''); doc.setAuthor(''); doc.setSubject(''); doc.setKeywords([]); doc.setCreator(''); doc.setProducer('');
      } else {
        doc.setTitle(title.trim()); doc.setAuthor(author.trim()); doc.setSubject(subject.trim());
        doc.setKeywords(keywords.split(',').map((value) => value.trim()).filter(Boolean));
        doc.setCreator(creator.trim()); doc.setProducer(producer.trim());
      }
      const bytes = await doc.save();
      const verificationDoc = await PDFDocument.load(bytes, { updateMetadata: false });
      const savedStandardFields = [
        verificationDoc.getTitle(),
        verificationDoc.getAuthor(),
        verificationDoc.getSubject(),
        verificationDoc.getKeywords(),
        verificationDoc.getCreator(),
        verificationDoc.getProducer(),
      ];
      if (removeStandard && savedStandardFields.some((value) => Boolean(String(value || '').trim()))) {
        throw new Error('The saved PDF still contains standard document information fields. No successful metadata-removal result was produced.');
      }
      if (!removeStandard) {
        const expectedStandardFields = [title.trim(), author.trim(), subject.trim(), keywords.split(',').map((value) => value.trim()).filter(Boolean).join(' '), creator.trim(), producer.trim()];
        const actualStandardFields = [
          verificationDoc.getTitle() || '',
          verificationDoc.getAuthor() || '',
          verificationDoc.getSubject() || '',
          verificationDoc.getKeywords() || '',
          verificationDoc.getCreator() || '',
          verificationDoc.getProducer() || '',
        ];
        const mismatch = expectedStandardFields.some((value, index) => value !== actualStandardFields[index]);
        if (mismatch) throw new Error('The saved standard metadata did not match the values entered. The output was not marked successful.');
      }
      setResults([{ name: sanitizeDownloadFilename(file.name.replace(/\.pdf$/i, '') + ' - metadata updated', 'pdf'), bytes }]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Metadata update failed.');
    } finally { setBusy(false); }
  };

  if (results) return <ResultPanel title="PDF metadata updated" subtitle="Download the updated PDF and review its document properties." files={results} onReset={() => { setResults(null); setFile(null); }} />;

  return (
    <WorkspaceFrame note="Edits standard PDF document information fields. XMP metadata, embedded-file metadata, and custom application data are not guaranteed to be removed. Do not treat this as a complete forensic metadata scrub.">
      {!file ? <PdfDropzone onFilesSelected={chooseFile} title="Choose a PDF to inspect" subtitle="View and edit its standard document properties" supportedFormats="PDF only · up to 25 MB" /> : (
        <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
          <p className="text-sm font-semibold text-ink">{file.name}</p>
          <label className="flex items-center gap-2 text-sm text-ink"><input type="checkbox" checked={removeStandard} onChange={(event) => setRemoveStandard(event.target.checked)} /> Remove the standard metadata fields instead</label>
          {!removeStandard && <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs font-medium text-muted">Title<input value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-md border border-border bg-paper px-3 py-2 text-sm text-ink" /></label>
            <label className="space-y-1 text-xs font-medium text-muted">Author<input value={author} onChange={(e) => setAuthor(e.target.value)} className="w-full rounded-md border border-border bg-paper px-3 py-2 text-sm text-ink" /></label>
            <label className="space-y-1 text-xs font-medium text-muted sm:col-span-2">Subject<input value={subject} onChange={(e) => setSubject(e.target.value)} className="w-full rounded-md border border-border bg-paper px-3 py-2 text-sm text-ink" /></label>
            <label className="space-y-1 text-xs font-medium text-muted sm:col-span-2">Keywords (comma separated)<input value={keywords} onChange={(e) => setKeywords(e.target.value)} className="w-full rounded-md border border-border bg-paper px-3 py-2 text-sm text-ink" /></label>
            <label className="space-y-1 text-xs font-medium text-muted">Creator<input value={creator} onChange={(e) => setCreator(e.target.value)} className="w-full rounded-md border border-border bg-paper px-3 py-2 text-sm text-ink" /></label>
            <label className="space-y-1 text-xs font-medium text-muted">Producer<input value={producer} onChange={(e) => setProducer(e.target.value)} className="w-full rounded-md border border-border bg-paper px-3 py-2 text-sm text-ink" /></label>
          </div>}
          <ActionButton onClick={save} disabled={busy}>{busy ? 'Updating PDF…' : removeStandard ? 'Remove standard metadata' : 'Save metadata to a new PDF'}</ActionButton>
        </div>
      )}
      <ErrorNote value={error} />
    </WorkspaceFrame>
  );
}

export function FlattenPdfTool() {
  const [file, setFile] = useState<File | null>(null);
  const [fieldCount, setFieldCount] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [results, setResults] = useState<ResultFileItem[] | null>(null);

  const chooseFile = async (files: File[]) => {
    const selected = files[0];
    if (!selected) return;
    setError(''); setResults(null);
    setFile(null);
    setFieldCount(null);
    try {
      safePdfFile(selected);
      const doc = await PDFDocument.load(await selected.arrayBuffer());
      const form = doc.getForm();
      if (form.hasXFA()) throw new Error('This PDF uses XFA forms, which cannot be flattened by this tool.');
      setFieldCount(form.getFields().length);
      setFile(selected);
    } catch (cause) { setFile(null); setError(cause instanceof Error ? cause.message : 'Could not inspect PDF forms.'); }
  };

  const flatten = async () => {
    if (!file || busy) return;
    setBusy(true); setError('');
    try {
      const access = await assertToolExecutionAccess('flatten-pdf');
      if (!access.allowed) throw new Error(access.error || 'Tool access could not be verified.');
      const doc = await PDFDocument.load(await file.arrayBuffer());
      const form = doc.getForm();
      if (form.hasXFA()) throw new Error('XFA form flattening is unsupported.');
      if (form.getFields().length === 0) throw new Error('No supported interactive form fields were found. Comments and annotations are not flattened by this tool.');
      const appearanceFont = await doc.embedFont(StandardFonts.Helvetica);
      form.updateFieldAppearances(appearanceFont);
      const originalPageCount = doc.getPageCount();
      form.flatten();
      const bytes = await doc.save();
      const verificationDoc = await PDFDocument.load(bytes, { updateMetadata: false });
      const remainingFields = verificationDoc.getForm().getFields().length;
      if (verificationDoc.getPageCount() !== originalPageCount || remainingFields !== 0) {
        throw new Error('Flatten verification failed: page count changed or supported AcroForm fields remain in the saved PDF.');
      }
      setResults([{ name: sanitizeDownloadFilename(file.name.replace(/\.pdf$/i, '') + ' - flattened', 'pdf'), bytes }]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'PDF flattening failed.'); }
    finally { setBusy(false); }
  };

  if (results) return <ResultPanel title="Form fields flattened" subtitle="Interactive AcroForm fields were flattened into page content. Check the output before sharing." files={results} onReset={() => setResults(null)} />;

  return (
    <WorkspaceFrame note="Flattens supported interactive AcroForm fields only. It does not flatten comments, stamps, other annotations, or XFA forms. Flattened form fields are no longer editable.">
      {!file ? <PdfDropzone onFilesSelected={chooseFile} title="Choose a fillable PDF" subtitle="Inspect form fields before flattening them" supportedFormats="PDF only · up to 25 MB" /> : (
        <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
          <p className="text-sm font-semibold text-ink">{file.name}</p>
          <p className="text-sm text-muted">{fieldCount} supported interactive form field(s) found.</p>
          <ActionButton onClick={flatten} disabled={busy || !fieldCount}>{busy ? 'Flattening…' : 'Flatten form fields'}</ActionButton>
        </div>
      )}
      <ErrorNote value={error} />
    </WorkspaceFrame>
  );
}

type AuditFinding = { name: string; status: 'pass' | 'review' | 'unknown'; detail: string };

function collectStructure(
  node: any,
  state: { headings: number; figures: number; figuresWithAlt: number; nodes: number },
  depth = 0
) {
  if (!node || typeof node !== 'object') return;
  if (depth > 100) throw new Error('Accessibility tagged structure is too deeply nested to inspect safely.');
  state.nodes += 1;
  if (state.nodes > 100_000) throw new Error('Accessibility review exceeded the 100,000-node tagged-structure safety limit.');
  const role = String(node.role || '').toLowerCase();
  if (/^h([1-6])?$/.test(role)) state.headings += 1;
  if (role === 'figure' || role === 'fig') {
    state.figures += 1;
    if (typeof node.alt === 'string' && node.alt.trim()) state.figuresWithAlt += 1;
  }
  if (Array.isArray(node.children)) node.children.forEach((child: any) => collectStructure(child, state, depth + 1));
}

export function PdfAccessibilityCheckerTool() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [findings, setFindings] = useState<AuditFinding[] | null>(null);

  const chooseFile = async (files: File[]) => {
    const selected = files[0];
    if (!selected) return;
    setError(''); setFindings(null); setFile(null);
    try { await inspectPdfFileBeforeRun(selected, 'PDF Accessibility Checker', 300); setFile(selected); }
    catch (cause) { setFile(null); setFindings(null); setError(cause instanceof Error ? cause.message : 'Choose a valid PDF.'); }
  };

  const inspect = async () => {
    if (!file || busy) return;
    setBusy(true); setError('');
    try {
      const access = await assertToolExecutionAccess('pdf-accessibility-checker');
      if (!access.allowed) throw new Error(access.error || 'Tool access could not be verified.');
      const pdfjs = await getPdfJs();
      const task = pdfjs.getDocument(getPdfJsDocumentParams(await file.arrayBuffer()));
      let doc: any;
      try {
        doc = await task.promise;
      } catch (cause) {
        try { await task.destroy(); } catch { /* best-effort cleanup */ }
        throw cause;
      }
      const pageCount = Number(doc.numPages) || 0;
      if (pageCount < 1 || pageCount > 300) {
        try { await doc.destroy(); } catch { /* best-effort cleanup */ }
        try { await task.destroy(); } catch { /* best-effort cleanup */ }
        throw new Error('PDF Accessibility Checker supports between 1 and 300 pages per review.');
      }
      let meta: any;
      try {
        meta = await doc.getMetadata();
      } catch (cause) {
        try { await doc.destroy(); } catch { /* best-effort cleanup */ }
        try { await task.destroy(); } catch { /* best-effort cleanup */ }
        throw cause;
      }
      const info = meta?.info || {};
      const xmp = meta?.metadata;
      const xmpLanguage = typeof xmp?.get === 'function' ? xmp.get('dc:language') : null;
      let taggedPages = 0;
      const structure = { headings: 0, figures: 0, figuresWithAlt: 0, nodes: 0 };
      try {
        for (let index = 1; index <= pageCount; index += 1) {
          const page = await doc.getPage(index);
          try {
            if (typeof page.getStructTree === 'function') {
              const tree = await page.getStructTree();
              if (tree) { taggedPages += 1; collectStructure(tree, structure); }
            }
          } finally { if (typeof page.cleanup === 'function') page.cleanup(); }
        }
      } finally {
        try { if (doc && typeof doc.destroy === 'function') await doc.destroy(); } catch { /* best-effort cleanup */ }
        try { if (typeof task.destroy === 'function') await task.destroy(); } catch { /* best-effort cleanup */ }
      }
      const hasLanguage = Boolean(info.Language || xmpLanguage);
      const hasCompleteStructureCoverage = pageCount > 0 && taggedPages === pageCount;
      const structureDetail = taggedPages + ' of ' + pageCount + ' pages exposed a structure tree.' + (hasCompleteStructureCoverage ? '' : ' Partial or absent page tagging is not a pass.');
      setFindings([
        { name: 'Document title', status: info.Title ? 'pass' : 'review', detail: info.Title ? String(info.Title) : 'No title was found in the PDF information dictionary.' },
        { name: 'Document language', status: hasLanguage ? 'pass' : 'review', detail: hasLanguage ? String(info.Language || xmpLanguage) : 'No document language was detected in the inspected metadata.' },
        { name: 'Tagged structure', status: hasCompleteStructureCoverage ? 'pass' : 'review', detail: structureDetail },
        { name: 'Heading structure', status: structure.headings > 0 ? 'pass' : taggedPages > 0 ? 'review' : 'unknown', detail: structure.headings + ' heading element(s) detected across the exposed structure trees.' },
        { name: 'Figure alternative text', status: structure.figures === 0 ? 'unknown' : structure.figuresWithAlt === structure.figures ? 'pass' : 'review', detail: structure.figures === 0 ? 'No tagged figures were detected, or the tree did not expose figure elements.' : structure.figuresWithAlt + ' of ' + structure.figures + ' tagged figure(s) had alternative text.' },
      ]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Accessibility inspection failed.'); }
    finally { setBusy(false); }
  };

  const reportText = findings ? [
    'DocuNexa PDF Accessibility Review',
    'This automated review is advisory and is not a PDF/UA or WCAG conformance certification.',
    '',
    ...findings.map((item) => item.status.toUpperCase() + ' — ' + item.name + ': ' + item.detail),
  ].join('\n') : '';

  if (findings) return (
    <WorkspaceFrame note="Advisory automated checks only; not a PDF/UA or WCAG certification. Manually inspect reading order, keyboard accessibility, contrast, and assistive-technology output.">
      <div className="space-y-3 rounded-xl border border-border bg-surface p-5">
        {findings.map((item) => <div key={item.name} className="flex items-start justify-between gap-3 border-b border-border py-2 last:border-0">
          <div><p className="text-sm font-semibold text-ink">{item.name}</p><p className="mt-1 text-xs text-muted">{item.detail}</p></div>
          <span className="rounded-full border border-border bg-paper px-2 py-1 text-[10px] font-bold uppercase text-muted">{item.status}</span>
        </div>)}
        <a className="inline-flex w-full justify-center rounded-lg border border-border px-4 py-3 text-sm font-semibold text-ink"
          href={'data:text/plain;charset=utf-8,' + encodeURIComponent(reportText)} download="docunexa-accessibility-review.txt">Download review report</a>
        <ActionButton onClick={() => { setFindings(null); setFile(null); }}>Check another PDF</ActionButton>
      </div>
    </WorkspaceFrame>
  );

  return (
    <WorkspaceFrame note="Checks available document metadata and tagged structure indicators. It does not certify PDF/UA or WCAG compliance.">
      {!file ? <PdfDropzone onFilesSelected={chooseFile} title="Choose a PDF to review" subtitle="Inspect tags, language, headings, and image alternative text" supportedFormats="PDF only · up to 25 MB · up to 300 pages" /> : (
        <div className="space-y-4 rounded-xl border border-border bg-surface p-5"><p className="text-sm font-semibold text-ink">{file.name}</p><ActionButton onClick={inspect} disabled={busy}>{busy ? 'Inspecting document…' : 'Run accessibility checks'}</ActionButton></div>
      )}
      <ErrorNote value={error} />
    </WorkspaceFrame>
  );
}

export function ExtractImagesFromPdfTool() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState('');
  const [extractSummary, setExtractSummary] = useState('');
  const [results, setResults] = useState<ResultFileItem[] | null>(null);

  const chooseFile = async (files: File[]) => {
    const selected = files[0];
    if (!selected) return;
    setError(''); setResults(null); setExtractSummary(''); setFile(null); setProgress(0);
    try { await inspectPdfFileBeforeRun(selected, 'Extract Images from PDF', 80); setFile(selected); }
    catch (cause) { setFile(null); setError(cause instanceof Error ? cause.message : 'Choose a valid PDF.'); }
  };

  const extract = async () => {
    if (!file || busy) return;
    setBusy(true); setProgress(0); setError(''); setExtractSummary('');
    try {
      const access = await assertToolExecutionAccess('extract-images-from-pdf');
      if (!access.allowed) throw new Error(access.error || 'Tool access could not be verified.');
      const pdfjs = await getPdfJs();
      const task = pdfjs.getDocument(getPdfJsDocumentParams(await file.arrayBuffer()));
      let doc: any;
      try {
        doc = await task.promise;
      } catch (cause) {
        try { await task.destroy(); } catch { /* best-effort cleanup */ }
        throw cause;
      }
      const zip = new JSZip();
      const seenXObjects = new Set<string>();
      let totalPixels = 0;
      let totalPngBytes = 0;
      const MAX_TOTAL_PNG_BYTES = 100 * 1024 * 1024;
      let extractedCount = 0;
      let skippedCount = 0;
      try {
        if (doc.numPages > 80) throw new Error('This beta supports up to 80 pages per PDF to keep browser memory use bounded.');
        const ops = pdfjs.OPS || {};
        const xObjectOps = new Set([ops.paintImageXObject, ops.paintImageXObjectRepeat].filter((value: unknown) => typeof value === 'number'));
        const inlineImageOps = new Set([ops.paintInlineImageXObject, ops.paintInlineImageXObjectGroup].filter((value: unknown) => typeof value === 'number'));

        for (let pageNumber = 1; pageNumber <= doc.numPages; pageNumber += 1) {
          const page = await doc.getPage(pageNumber);
          try {
          const operatorList = await page.getOperatorList();
          const pendingImageObjects = new Map<string, Promise<any>>();
          for (let opIndex = 0; opIndex < operatorList.fnArray.length; opIndex += 1) {
            if (!xObjectOps.has(operatorList.fnArray[opIndex])) continue;
            const objectId = operatorList.argsArray[opIndex]?.[0];
            if (typeof objectId === 'string' && objectId && !pendingImageObjects.has(objectId)) {
              // Subscribe before rendering so the resolved data is captured even
              // when PDF.js releases a large image from its internal cache later.
              pendingImageObjects.set(objectId, resolvePdfImageObject(page, objectId));
            }
          }
          if (pendingImageObjects.size > 0) {
            await renderPageToResolveImageObjects(page);
            await Promise.all(pendingImageObjects.values());
          }
          let pageImageIndex = 0;

          for (let opIndex = 0; opIndex < operatorList.fnArray.length; opIndex += 1) {
            const op = operatorList.fnArray[opIndex];
            const args = operatorList.argsArray[opIndex] || [];
            let imageData: any = null;

            if (xObjectOps.has(op)) {
              const objectId = args[0];
              if (typeof objectId !== 'string' || !objectId) continue;
              // PDF.js object IDs are scoped to a page; don't suppress a valid image on another page.
              const pageScopedObjectId = String(pageNumber) + ':' + objectId;
              if (seenXObjects.has(pageScopedObjectId)) continue;
              seenXObjects.add(pageScopedObjectId);
              imageData = await pendingImageObjects.get(objectId)!;
            } else if (inlineImageOps.has(op)) {
              imageData = args[0];
            } else {
              continue;
            }

            try {
              const width = Math.floor(Number(imageData?.width || imageData?.w));
              const height = Math.floor(Number(imageData?.height || imageData?.h));
              if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
                skippedCount += 1;
                continue;
              }
              const pixels = width * height;
              totalPixels += pixels;
              if (pixels > 16_000_000 || totalPixels > 60_000_000) {
                throw new Error('Embedded image extraction would exceed the 60-million-pixel browser safety limit. Try a smaller PDF.');
              }

              const png = await embeddedPdfImageToPng(imageData);
              totalPngBytes += png.size;
              if (totalPngBytes > MAX_TOTAL_PNG_BYTES) {
                throw new Error('Extracted PNG files would exceed the 100 MB combined output limit. Use a smaller source PDF.');
              }
              pageImageIndex += 1;
              extractedCount += 1;
              zip.file(
                'page-' + String(pageNumber).padStart(3, '0') + '-image-' + String(pageImageIndex).padStart(3, '0') + '.png',
                png
              );
            } catch (cause) {
              if (cause instanceof Error && /60-million-pixel|100 MB combined output limit/.test(cause.message)) throw cause;
              skippedCount += 1;
            }
          }
          setProgress(Math.round(pageNumber / doc.numPages * 100));
          } finally {
            if (typeof page.cleanup === 'function') page.cleanup();
          }
        }
      } finally {
        try { await doc.destroy(); } catch { /* best-effort document cleanup */ }
        try { await task.destroy(); } catch { /* best-effort loading-task cleanup */ }
      }

      if (extractedCount === 0) {
        throw new Error(skippedCount > 0
          ? 'No supported embedded raster images could be decoded. The PDF may contain image masks, vector artwork, or an unsupported image encoding.'
          : 'No embedded raster images were found in this PDF. Text and vector drawings are not image files; use the PDF-to-image tool when you need complete page renderings.');
      }

      const bytes = await zip.generateAsync({ type: 'uint8array' });
      if (bytes.byteLength > MAX_TOTAL_PNG_BYTES) {
        throw new Error('The generated image archive exceeds the 100 MB safety limit.');
      }
      setExtractSummary(
        extractedCount + ' embedded raster image(s) extracted as PNG.' +
        (skippedCount > 0 ? ' ' + skippedCount + ' image object(s) were skipped because their encoding is not supported by this beta.' : '') +
        ' The output contains embedded image objects, not full-page screenshots.'
      );
      setResults([{
        name: sanitizeDownloadFilename(file.name.replace(/\.pdf$/i, '') + ' - embedded images', 'zip'),
        bytes,
      }]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Embedded image extraction failed.');
    } finally {
      setBusy(false);
    }
  };

  if (results) return (
    <WorkspaceFrame note={extractSummary}>
      <ResultPanel
        title="Embedded images extracted"
        subtitle="Download the ZIP containing the decoded raster images found inside the PDF."
        files={results}
        onReset={() => { setResults(null); setFile(null); setProgress(0); setExtractSummary(''); }}
      />
    </WorkspaceFrame>
  );

  return (
    <WorkspaceFrame note="Extracts supported embedded raster image objects from PDF pages and converts them to PNG files. It does not screenshot full pages or extract vector drawings. Maximum PDF size: 25 MB; up to 80 pages and 60 million total image pixels.">
      {!file ? <PdfDropzone onFilesSelected={chooseFile} title="Choose a PDF containing embedded images" subtitle="Extract original raster image objects into a ZIP archive" supportedFormats="PDF only · up to 25 MB" /> : (
        <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
          <p className="text-sm font-semibold text-ink">{file.name}</p>
          {busy && <ProcessingProgress progress={progress} statusText="Inspecting PDF image objects…" />}
          <ActionButton onClick={extract} disabled={busy}>{busy ? 'Extracting embedded images…' : 'Extract embedded images'}</ActionButton>
        </div>
      )}
      <ErrorNote value={error} />
    </WorkspaceFrame>
  );
}

type PageText = { page: number; text: string };

export function ChatWithPdfTool() {
  const [file, setFile] = useState<File | null>(null);
  const [pages, setPages] = useState<PageText[]>([]);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState<{ text: string; pages: number[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const chooseFile = async (files: File[]) => {
    const selected = files[0];
    if (!selected) return;
    setError(''); setAnswer(null); setFile(null); setPages([]);
    try {
      safePdfFile(selected);
      const pdfjs = await getPdfJs();
      const task = pdfjs.getDocument(getPdfJsDocumentParams(await selected.arrayBuffer()));
      let doc: any;
      try {
        doc = await task.promise;
      } catch (cause) {
        try { await task.destroy(); } catch { /* best-effort cleanup */ }
        throw cause;
      }
      const extracted: PageText[] = [];
      let totalTextItems = 0;
      let totalExtractedCharacters = 0;
      try {
        if (doc.numPages > 120) throw new Error('This local search beta supports up to 120 pages per PDF to avoid excessive browser memory use. Split the PDF and search each part.');
        for (let index = 1; index <= doc.numPages; index += 1) {
          const page = await doc.getPage(index);
          try {
            const content = await page.getTextContent();
            const items = (content.items || []) as any[];
            totalTextItems += items.length;
            if (items.length > 20_000 || totalTextItems > 500_000) {
              throw new Error('Search Inside PDF exceeded its text-item safety limit (20,000 per page / 500,000 per run). Split the source PDF and retry.');
            }
            const reconstructed = reconstructPageLines(items);
            const pageText = reconstructed.rawText.trim();
            totalExtractedCharacters += pageText.length;
            if (totalExtractedCharacters > 20 * 1024 * 1024) {
              throw new Error('Search Inside PDF exceeded its 20 MB extracted-text budget. Split the PDF into smaller parts.');
            }
            extracted.push({ page: index, text: pageText });
          } finally { if (typeof page.cleanup === 'function') page.cleanup(); }
        }
      } finally {
        try { if (doc && typeof doc.destroy === 'function') await doc.destroy(); } catch { /* best-effort cleanup */ }
        try { if (typeof task.destroy === 'function') await task.destroy(); } catch { /* best-effort cleanup */ }
      }
      if (!extracted.some((page) => page.text.length > 0)) {
        throw new Error('No selectable text was found in this PDF. Scanned or image-only pages need OCR before keyword search can work.');
      }
      setFile(selected); setPages(extracted);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not extract searchable text from this PDF.'); }
  };

  const ask = async () => {
    if (!question.trim() || busy || !file) return;
    if (question.length > 1000) { setError('Search query is limited to 1,000 characters.'); return; }
    // Validate that at least one searchable content term exists before consuming a daily run.
    const stopWords = new Set(['the', 'and', 'for', 'with', 'what', 'where', 'when', 'who', 'how', 'does', 'did', 'are', 'was', 'were', 'this', 'that', 'from', 'into', 'about', 'can', 'you', 'your', 'pdf', 'document']);
    const normalizedQuestion = question.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
    const terms = [...new Set(normalizedQuestion.split(' ').filter((term) => term.length >= 3 && !stopWords.has(term)))];
    if (terms.length === 0) {
      setError('');
      setAnswer({ text: 'Add a specific name, subject, phrase, or other content word from the PDF. Common question words are ignored.', pages: [] });
      return;
    }

    setBusy(true); setError('');
    try {
      const access = await assertToolExecutionAccess('chat-with-pdf');
      if (!access.allowed) throw new Error(access.error || 'Tool access could not be verified.');
      
      const ranked = pages.flatMap((page) => page.text
        .split(/(?<=[.!?])\s+|\n+/)
        .map((sentence) => sentence.trim())
        .filter(Boolean)
        .map((sentence) => {
          const normalizedSentence = sentence.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();
          const sentenceTerms = new Set(normalizedSentence.split(' '));
          const matchedTerms = terms.filter((term) => sentenceTerms.has(term));
          const phraseMatch = normalizedQuestion.length >= 8 && normalizedSentence.includes(normalizedQuestion);
          return { page: page.page, sentence, score: matchedTerms.length * 2 + (phraseMatch ? 5 : 0), matchedTerms: matchedTerms.length };
        }))
        .filter((item) => item.score > 0)
        .sort((a, b) => b.score - a.score || b.matchedTerms - a.matchedTerms || a.page - b.page);

      const seen = new Set<string>();
      const uniqueMatches = ranked.filter((item) => {
        const key = item.sentence.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      }).slice(0, 5);
      if (uniqueMatches.length === 0) {
        setAnswer({ text: 'No matching passage was found for those content terms. Try a name, subject, or exact phrase that appears in the document.', pages: [] });
      } else {
        setAnswer({ text: uniqueMatches.map((item) => item.sentence).join('\n\n'), pages: [...new Set(uniqueMatches.map((item) => item.page))] });
      }
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Question lookup failed.'); }
    finally { setBusy(false); }
  };

  return (
    <WorkspaceFrame note="This beta searches text extracted from your PDF and returns matching passages with page references. It does not use a generative AI model, so it will not invent an answer when no matching passage is found.">
      {!file ? <PdfDropzone onFilesSelected={chooseFile} title="Choose a searchable PDF" subtitle="Extract document text locally and find matching passages" supportedFormats="PDF only · up to 25 MB" /> : (
        <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-semibold text-ink">{file.name} · {pages.length} page(s) indexed</p>
            <button
              type="button"
              disabled={busy}
              onClick={() => { setFile(null); setPages([]); setQuestion(''); setAnswer(null); setError(''); }}
              className="rounded-md border border-border px-3 py-2 text-xs font-semibold text-ink hover:border-brand disabled:opacity-50"
            >
              Change PDF
            </button>
          </div>
          <div className="flex gap-2"><input maxLength={1000} value={question} onChange={(e) => { setQuestion(e.target.value); setAnswer(null); setError(''); }} onKeyDown={(e) => { if (e.key === 'Enter') void ask(); }} placeholder="Search for a name, topic, or phrase in the PDF…" className="min-w-0 flex-1 rounded-md border border-border bg-paper px-3 py-3 text-sm text-ink" /><button type="button" disabled={busy || !question.trim()} onClick={ask} className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Searching…' : 'Search'}</button></div>
          {answer && <div className="space-y-2 rounded-lg border border-border bg-paper p-4"><p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{answer.text}</p>{answer.pages.length > 0 && <p className="text-xs font-semibold text-brand">Source page(s): {answer.pages.join(', ')}</p>}</div>}
        </div>
      )}
      <ErrorNote value={error} />
    </WorkspaceFrame>
  );
}

function rewriteText(input: string): { text: string; changesApplied: number } {
  const replacements: Array<[RegExp, string]> = [
    [/\bin spite of the fact that\b/gi, 'although'],
    [/\bin the majority of cases\b/gi, 'usually'],
    [/\bat the present time\b/gi, 'now'],
    [/\bat this point in time\b/gi, 'now'],
    [/\bdue to the fact that\b/gi, 'because'],
    [/\bfor the purpose of\b/gi, 'for'],
    [/\bin close proximity to\b/gi, 'near'],
    [/\ba large number of\b/gi, 'many'],
    [/\bin the event that\b/gi, 'if'],
    [/\bwith regard to\b/gi, 'about'],
    [/\bmake use of\b/gi, 'use'],
    [/\bhas the ability to\b/gi, 'can'],
    [/\bhave the ability to\b/gi, 'can'],
    [/\bis able to\b/gi, 'can'],
    [/\bare able to\b/gi, 'can'],
    [/\bin order to\b/gi, 'to'],
    [/\bprior to\b/gi, 'before'],
    [/\bsubsequent to\b/gi, 'after'],
    [/\butilize\b/gi, 'use'],
  ];
  const preserveCase = (matched: string, replacement: string) => {
    if (matched === matched.toUpperCase()) return replacement.toUpperCase();
    if (matched[0] === matched[0].toUpperCase()) return replacement[0].toUpperCase() + replacement.slice(1);
    return replacement;
  };
  let changesApplied = 0;
  const rewritten = replacements.reduce((value, [pattern, replacement]) =>
    value.replace(pattern, (matched) => { changesApplied += 1; return preserveCase(matched, replacement); }), input);
  const normalized = rewritten
    .replace(/[ \t]+([,.;:!?])/g, '$1')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return { text: normalized, changesApplied };

}

export function AiHumanizerTool() {
  const [text, setText] = useState('');
  const [result, setResult] = useState('');
  const [changesApplied, setChangesApplied] = useState(0);
  const [error, setError] = useState('');
  const run = async () => {
    if (!text.trim()) { setError('Paste text to improve first.'); return; }
    if (text.length > 50000) { setError('The text clarity beta supports up to 50,000 characters per run.'); return; }
    const access = await assertToolExecutionAccess('ai-humanizer');
    if (!access.allowed) { setError(access.error || 'Tool access could not be verified.'); return; }
    const rewritten = rewriteText(text);
    setChangesApplied(rewritten.changesApplied);
    setResult(rewritten.changesApplied > 0 ? rewritten.text : '');
    setError(rewritten.changesApplied > 0 ? '' : 'No supported wordy phrases were found. The input was left unchanged; this is not an AI rewrite.');
  };
  return (
    <WorkspaceFrame note="This open beta uses deterministic local editing rules to shorten selected wordy phrases. It does not call an AI model, determine authorship, or help evade AI-detection systems. Review every change for meaning and tone.">
      <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
        <label className="block space-y-2 text-sm font-semibold text-ink">Text to improve<textarea maxLength={50000} value={text} onChange={(e) => { setText(e.target.value); setResult(''); setChangesApplied(0); setError(''); }} rows={8} placeholder="Paste your text here…" className="w-full rounded-md border border-border bg-paper px-3 py-3 text-sm font-normal text-ink" /></label>
        <ActionButton onClick={run}>Improve clarity and flow</ActionButton>
        {result && <div className="space-y-2"><h3 className="text-sm font-semibold text-ink">Edited text ({changesApplied} supported phrase change(s))</h3><textarea readOnly value={result} rows={8} className="w-full rounded-md border border-border bg-paper px-3 py-3 text-sm text-ink" /><button type="button" onClick={() => void navigator.clipboard?.writeText(result)} className="rounded-md border border-border px-4 py-2 text-xs font-semibold text-ink">Copy edited text</button></div>}
        <ErrorNote value={error} />
      </div>
    </WorkspaceFrame>
  );
}

export function AiWritingDetectorTool() {
  const [text, setText] = useState('');
  const [signals, setSignals] = useState<string[] | null>(null);
  const [error, setError] = useState('');
  const analyze = async () => {
    if (text.length > 100000) { setError('The writing-pattern beta supports up to 100,000 characters per analysis.'); setSignals(null); return; }
    const words = text.toLowerCase().match(/[\p{L}\p{N}']+/gu) || [];
    if (words.length < 40) { setError('Enter at least 40 words for a more useful pattern review.'); setSignals(null); return; }
    const access = await assertToolExecutionAccess('ai-writing-detector');
    if (!access.allowed) { setError(access.error || 'Tool access could not be verified.'); return; }
    const sentences = text.split(/[.!?]+/).map((part) => part.trim()).filter(Boolean);
    const sentenceLengths = sentences.map((sentence) => (sentence.match(/[\p{L}\p{N}']+/gu) || []).length).filter((count) => count > 0);
    const sortedSentenceLengths = [...sentenceLengths].sort((a, b) => a - b);
    const averageSentenceLength = words.length / Math.max(1, sentences.length);
    const medianSentenceLength = sortedSentenceLengths.length ? sortedSentenceLengths[Math.floor((sortedSentenceLengths.length - 1) / 2)] : 0;
    const longestSentence = sortedSentenceLengths.length ? Math.max(...sortedSentenceLengths) : 0;
    const longSentenceCount = sentenceLengths.filter((count) => count >= 30).length;
    const paragraphs = text.split(/\n\s*\n/).map((part) => part.trim()).filter(Boolean);
    const uniqueRatio = new Set(words).size / words.length;
    const commonTransitions = ['moreover', 'furthermore', 'in conclusion', 'additionally', 'therefore', 'however'];
    const lowerText = text.toLowerCase();
    const transitionCount = commonTransitions.reduce((sum, phrase) => sum + (lowerText.split(phrase).length - 1), 0);
    const repeatedWords = words.length - new Set(words).size;
    setSignals([
      'Word count: ' + words.length + '; character count: ' + text.length + '; paragraphs: ' + paragraphs.length + '.',
      'Sentence count: ' + sentences.length + '; average length: ' + averageSentenceLength.toFixed(1) + ' words; median length: ' + medianSentenceLength + ' words; longest sentence: ' + longestSentence + ' words.',
      'Long sentences (30+ words): ' + longSentenceCount + '. Review these for readability where appropriate.',
      'Unique-word ratio: ' + (uniqueRatio * 100).toFixed(1) + '%. This is a descriptive vocabulary measure, not an authorship signal by itself.',
      'Repeated-word count: ' + repeatedWords + '; common transition phrases detected: ' + transitionCount + '. Both vary with topic, genre, and writing style.',
      'No reliable AI-authorship verdict can be inferred from these statistics. Human and AI writing overlap substantially.',
    ]);
    setError('');
  };
  return (
    <WorkspaceFrame note="This beta reports descriptive writing statistics only. It does not estimate an AI probability or determine whether text was written by a person or an AI system.">
      <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
        <label className="block space-y-2 text-sm font-semibold text-ink">Text to review<textarea maxLength={100000} value={text} onChange={(e) => { setText(e.target.value); setSignals(null); setError(''); }} rows={8} placeholder="Paste at least 40 words…" className="w-full rounded-md border border-border bg-paper px-3 py-3 text-sm font-normal text-ink" /></label>
        <ActionButton onClick={analyze}>Analyze writing patterns</ActionButton>
        {signals && <div className="space-y-2 rounded-lg border border-border bg-paper p-4">{signals.map((item) => <p key={item} className="text-sm leading-relaxed text-ink">{item}</p>)}</div>}
        <ErrorNote value={error} />
      </div>
    </WorkspaceFrame>
  );
}

export function AiPdfTranslatorTool() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [result, setResult] = useState<TranslationResult | null>(null);

  const chooseFile = async (files: File[]) => {
    const selected = files[0];
    if (!selected) return;
    setFile(null); setResult(null); setError('');
    try { await inspectPdfFileBeforeRun(selected, 'English–Amharic Glossary Translator'); setFile(selected); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Choose a valid PDF.'); }
  };

  const translate = async () => {
    if (!file || busy) return;
    setBusy(true); setProgress(0); setError('');
    try {
      const access = await assertToolExecutionAccess('ai-pdf-translator');
      if (!access.allowed) throw new Error(access.error || 'Tool access could not be verified.');
      const translation = await translatePdfDocument(await file.arrayBuffer(), 'amh', (percent, message) => { setProgress(percent); setStatus(message); });
      setResult(translation);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Translation failed.'); }
    finally { setBusy(false); }
  };

  return (
    <WorkspaceFrame note="This is a local English-to-Amharic glossary review, not an AI or full-sentence translator. It inspects at most 25 pages. Pages with glossary matches show substitutions; pages without matches are preserved unchanged and marked NOT TRANSLATED. The export is plain text and does not preserve PDF layout.">
      {!file ? <PdfDropzone onFilesSelected={chooseFile} title="Choose a PDF to translate" subtitle="Extract selectable English text and apply supported local Amharic terms" supportedFormats="PDF only · up to 25 MB" /> : (
        <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="min-w-0 truncate text-sm font-semibold text-ink">{file.name}</p>
            <button type="button" disabled={busy} onClick={() => { setFile(null); setResult(null); setProgress(0); setStatus(''); setError(''); }} className="rounded-md border border-border px-3 py-2 text-xs font-semibold text-ink disabled:opacity-50">Change PDF</button>
          </div>
          {busy && <ProcessingProgress progress={progress} statusText={status || 'Translating locally…'} />}
          <ActionButton onClick={translate} disabled={busy}>{busy ? 'Translating…' : 'Translate to Amharic'}</ActionButton>
          {result && <div className="space-y-3 rounded-lg border border-border bg-paper p-4">
            <p className="text-sm font-semibold text-ink">{result.isSupported ? 'Glossary substitutions applied — review every page marker' : 'No glossary terms matched — original text preserved'}</p>
            <p className="text-xs text-muted">
              Pages inspected: {result.pagesAnalyzed}/{result.totalPages}. Text pages: {result.pagesWithText}. No selectable text: {result.pagesWithoutText}. Extraction failures: {result.pagesFailed}. Pages with glossary replacements: {result.pagesTranslated}. Matched term occurrences: {result.matchedTermsCount}.
            </p>
            {result.remainingPages > 0 && <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">Only the first {result.pagesAnalyzed} pages were inspected. {result.remainingPages} remaining page(s) were not processed in this beta.</p>}
            {result.pagesSkipped > 0 && <p className="text-xs text-muted">{result.pagesSkipped} inspected page(s) had no supported glossary replacements. English text without glossary matches is not translated.</p>}
            {result.unsupportedMessage && <p className="rounded-md border border-amber-300 bg-amber-50 p-2 text-xs text-amber-900">{result.unsupportedMessage}</p>}
            {result.translatedText && <>
              <pre className="max-h-96 overflow-auto whitespace-pre-wrap text-sm leading-relaxed text-ink">{result.translatedText}</pre>
              <div className="flex flex-wrap gap-2">
                <button type="button" onClick={() => downloadFile(new TextEncoder().encode(result.translatedText), sanitizeDownloadFilename(file.name.replace(/\.pdf$/i, '') + ' - glossary review text', 'txt'), 'txt')} className="rounded-md bg-brand px-4 py-2 text-xs font-semibold text-white">Download glossary review (.txt)</button>
                <button type="button" onClick={() => void navigator.clipboard?.writeText(result.translatedText)} className="rounded-md border border-border px-4 py-2 text-xs font-semibold text-ink">Copy result</button>
              </div>
            </>}
          </div>}
        </div>
      )}
      <ErrorNote value={error} />
    </WorkspaceFrame>
  );
}
