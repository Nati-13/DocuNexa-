'use client';

import React, { useState } from 'react';
import JSZip from 'jszip';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { PdfDropzone } from '@/components/common/PdfDropzone';
import { ResultPanel, ResultFileItem } from '@/components/common/ResultPanel';
import { ProcessingProgress } from '@/components/common/ProcessingProgress';
import { assertToolExecutionAccess } from '@/lib/tools/clientAccess';
import { getPdfJs, getPdfJsDocumentParams } from '@/lib/pdfReader';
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
    try {
      safePdfFile(selected);
      const doc = await PDFDocument.load(await selected.arrayBuffer());
      setTitle(doc.getTitle() || '');
      setAuthor(doc.getAuthor() || '');
      setSubject(doc.getSubject() || '');
      setKeywords((doc.getKeywords() || []).join(', '));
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
      const doc = await PDFDocument.load(await file.arrayBuffer());
      if (removeStandard) {
        doc.setTitle(''); doc.setAuthor(''); doc.setSubject(''); doc.setKeywords([]); doc.setCreator(''); doc.setProducer('');
      } else {
        doc.setTitle(title.trim()); doc.setAuthor(author.trim()); doc.setSubject(subject.trim());
        doc.setKeywords(keywords.split(',').map((value) => value.trim()).filter(Boolean));
        doc.setCreator(creator.trim()); doc.setProducer(producer.trim());
      }
      const bytes = await doc.save();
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
      form.flatten();
      const bytes = await doc.save();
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

function collectStructure(node: any, state: { headings: number; figures: number; figuresWithAlt: number }) {
  if (!node || typeof node !== 'object') return;
  const role = String(node.role || '').toLowerCase();
  if (/^h([1-6])?$/.test(role)) state.headings += 1;
  if (role === 'figure' || role === 'fig') {
    state.figures += 1;
    if (typeof node.alt === 'string' && node.alt.trim()) state.figuresWithAlt += 1;
  }
  if (Array.isArray(node.children)) node.children.forEach((child: any) => collectStructure(child, state));
}

export function PdfAccessibilityCheckerTool() {
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [findings, setFindings] = useState<AuditFinding[] | null>(null);

  const chooseFile = async (files: File[]) => {
    const selected = files[0];
    if (!selected) return;
    setError(''); setFindings(null);
    try { safePdfFile(selected); setFile(selected); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Choose a valid PDF.'); }
  };

  const inspect = async () => {
    if (!file || busy) return;
    setBusy(true); setError('');
    try {
      const access = await assertToolExecutionAccess('pdf-accessibility-checker');
      if (!access.allowed) throw new Error(access.error || 'Tool access could not be verified.');
      const pdfjs = await getPdfJs();
      const task = pdfjs.getDocument(getPdfJsDocumentParams(await file.arrayBuffer()));
      const doc = await task.promise;
      const meta = await doc.getMetadata();
      const info = meta?.info || {};
      const xmp = meta?.metadata;
      const xmpLanguage = typeof xmp?.get === 'function' ? xmp.get('dc:language') : null;
      let taggedPages = 0;
      const structure = { headings: 0, figures: 0, figuresWithAlt: 0 };
      try {
        for (let index = 1; index <= doc.numPages; index += 1) {
          const page = await doc.getPage(index);
          if (typeof page.getStructTree === 'function') {
            const tree = await page.getStructTree();
            if (tree) { taggedPages += 1; collectStructure(tree, structure); }
          }
        }
      } finally { await doc.destroy(); }
      const hasLanguage = Boolean(info.Language || xmpLanguage);
      const hasStructure = taggedPages > 0;
      setFindings([
        { name: 'Document title', status: info.Title ? 'pass' : 'review', detail: info.Title ? String(info.Title) : 'No title was found in the PDF information dictionary.' },
        { name: 'Document language', status: hasLanguage ? 'pass' : 'review', detail: hasLanguage ? String(info.Language || xmpLanguage) : 'No document language was detected in the inspected metadata.' },
        { name: 'Tagged structure', status: hasStructure ? 'pass' : 'review', detail: hasStructure ? taggedPages + ' of ' + doc.numPages + ' pages exposed a structure tree.' : 'No page structure tree was detected; reading order and semantic tags need manual inspection.' },
        { name: 'Heading structure', status: structure.headings > 0 ? 'pass' : hasStructure ? 'review' : 'unknown', detail: structure.headings + ' heading element(s) detected in the exposed structure tree.' },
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
      {!file ? <PdfDropzone onFilesSelected={chooseFile} title="Choose a PDF to review" subtitle="Inspect tags, language, headings, and image alternative text" supportedFormats="PDF only · up to 25 MB" /> : (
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
  const [results, setResults] = useState<ResultFileItem[] | null>(null);

  const chooseFile = async (files: File[]) => {
    const selected = files[0];
    if (!selected) return;
    setError(''); setResults(null);
    try { safePdfFile(selected); setFile(selected); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'Choose a valid PDF.'); }
  };

  const extract = async () => {
    if (!file || busy) return;
    setBusy(true); setProgress(0); setError('');
    try {
      const access = await assertToolExecutionAccess('extract-images-from-pdf');
      if (!access.allowed) throw new Error(access.error || 'Tool access could not be verified.');
      const pdfjs = await getPdfJs();
      const task = pdfjs.getDocument(getPdfJsDocumentParams(await file.arrayBuffer()));
      const doc = await task.promise;
      const zip = new JSZip();
      let totalPixels = 0;
      try {
        if (doc.numPages > 80) throw new Error('This beta supports up to 80 pages per PDF to keep browser memory use bounded.');
        for (let index = 1; index <= doc.numPages; index += 1) {
          const page = await doc.getPage(index);
          const viewport = page.getViewport({ scale: 1.5 });
          const pagePixels = viewport.width * viewport.height;
          totalPixels += pagePixels;
          if (pagePixels > 16_000_000 || totalPixels > 60_000_000) throw new Error('The page-image export would exceed this browser memory safety limit. Try fewer or smaller pages.');
          const canvas = document.createElement('canvas');
          canvas.width = Math.ceil(viewport.width); canvas.height = Math.ceil(viewport.height);
          const context = canvas.getContext('2d');
          if (!context) throw new Error('Your browser could not create a canvas for image export.');
          await page.render({ canvasContext: context, viewport }).promise;
          const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((value) => value ? resolve(value) : reject(new Error('Could not create a PNG image.')), 'image/png'));
          zip.file('page-' + String(index).padStart(3, '0') + '.png', blob);
          canvas.width = 0; canvas.height = 0;
          setProgress(Math.round(index / doc.numPages * 100));
        }
      } finally { await doc.destroy(); }
      const bytes = await zip.generateAsync({ type: 'uint8array' });
      setResults([{ name: sanitizeDownloadFilename(file.name.replace(/\.pdf$/i, '') + ' - page images', 'zip'), bytes }]);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Image export failed.'); }
    finally { setBusy(false); }
  };

  if (results) return <ResultPanel title="PDF pages exported as images" subtitle="The ZIP contains a PNG rendering of each page, not original embedded image objects." files={results} onReset={() => { setResults(null); setFile(null); setProgress(0); }} />;

  return (
    <WorkspaceFrame note="This beta exports each complete PDF page as a PNG image. It does not extract original embedded photo/image objects separately. Maximum PDF size: 25 MB.">
      {!file ? <PdfDropzone onFilesSelected={chooseFile} title="Choose a PDF to export" subtitle="Render its pages to PNG images in one ZIP" supportedFormats="PDF only · up to 25 MB" /> : (
        <div className="space-y-4 rounded-xl border border-border bg-surface p-5"><p className="text-sm font-semibold text-ink">{file.name}</p>{busy && <ProcessingProgress progress={progress} statusText="Rendering pages to PNG…" />}<ActionButton onClick={extract} disabled={busy}>{busy ? 'Exporting…' : 'Export every page as PNG'}</ActionButton></div>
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
    setError(''); setAnswer(null);
    try {
      safePdfFile(selected);
      const pdfjs = await getPdfJs();
      const task = pdfjs.getDocument(getPdfJsDocumentParams(await selected.arrayBuffer()));
      const doc = await task.promise;
      const extracted: PageText[] = [];
      try {
        for (let index = 1; index <= doc.numPages; index += 1) {
          const page = await doc.getPage(index);
          const content = await page.getTextContent();
          extracted.push({ page: index, text: (content.items || []).map((item: any) => item.str || '').join(' ').replace(/\s+/g, ' ').trim() });
        }
      } finally { await doc.destroy(); }
      setFile(selected); setPages(extracted);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Could not extract searchable text from this PDF.'); }
  };

  const ask = async () => {
    if (!question.trim() || busy || !file) return;
    setBusy(true); setError('');
    try {
      const access = await assertToolExecutionAccess('chat-with-pdf');
      if (!access.allowed) throw new Error(access.error || 'Tool access could not be verified.');
      const terms = question.toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || [];
      const ranked = pages.flatMap((page) => page.text.split(/(?<=[.!?])\s+|\n/).filter(Boolean).map((sentence) => ({
        page: page.page, sentence, score: terms.filter((term) => sentence.toLowerCase().includes(term)).length,
      }))).filter((item) => item.score > 0).sort((a, b) => b.score - a.score).slice(0, 5);
      if (ranked.length === 0) setAnswer({ text: 'No matching passage was found for those key terms. Try words that appear in the document.', pages: [] });
      else setAnswer({ text: ranked.map((item) => item.sentence).join('\n\n'), pages: [...new Set(ranked.map((item) => item.page))] });
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'Question lookup failed.'); }
    finally { setBusy(false); }
  };

  return (
    <WorkspaceFrame note="This beta searches text extracted from your PDF and returns matching passages with page references. It does not use a generative AI model, so it will not invent an answer when no matching passage is found.">
      {!file ? <PdfDropzone onFilesSelected={chooseFile} title="Choose a searchable PDF" subtitle="Load document text locally for question-based retrieval" supportedFormats="PDF only · up to 25 MB" /> : (
        <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
          <p className="text-sm font-semibold text-ink">{file.name} · {pages.length} page(s) indexed</p>
          <div className="flex gap-2"><input value={question} onChange={(e) => setQuestion(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') void ask(); }} placeholder="Ask about a topic or phrase in the PDF…" className="min-w-0 flex-1 rounded-md border border-border bg-paper px-3 py-3 text-sm text-ink" /><button type="button" disabled={busy || !question.trim()} onClick={ask} className="rounded-md bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Searching…' : 'Ask'}</button></div>
          {answer && <div className="space-y-2 rounded-lg border border-border bg-paper p-4"><p className="whitespace-pre-wrap text-sm leading-relaxed text-ink">{answer.text}</p>{answer.pages.length > 0 && <p className="text-xs font-semibold text-brand">Source page(s): {answer.pages.join(', ')}</p>}</div>}
        </div>
      )}
      <ErrorNote value={error} />
    </WorkspaceFrame>
  );
}

function rewriteText(input: string): string {
  const replacements: Array<[RegExp, string]> = [
    [/\bin order to\b/gi, 'to'], [/\bat this point in time\b/gi, 'now'],
    [/\bdue to the fact that\b/gi, 'because'], [/\bwith regard to\b/gi, 'about'],
    [/\bmake use of\b/gi, 'use'], [/\butilize\b/gi, 'use'],
    [/\bprior to\b/gi, 'before'], [/\bsubsequent to\b/gi, 'after'],
    [/\bhas the ability to\b/gi, 'can'], [/\bin the event that\b/gi, 'if'],
  ];
  return replacements.reduce((value, [pattern, replacement]) => value.replace(pattern, replacement), input).replace(/[ \t]{2,}/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
}

export function AiHumanizerTool() {
  const [text, setText] = useState('');
  const [result, setResult] = useState('');
  const [error, setError] = useState('');
  const run = async () => {
    if (!text.trim()) { setError('Paste text to improve first.'); return; }
    const access = await assertToolExecutionAccess('ai-humanizer');
    if (!access.allowed) { setError(access.error || 'Tool access could not be verified.'); return; }
    setResult(rewriteText(text)); setError('');
  };
  return (
    <WorkspaceFrame note="This open beta uses deterministic local editing rules to shorten common wordy phrases. It does not call an AI model, guarantee a human style, or help evade AI-detection systems. Review every change.">
      <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
        <label className="block space-y-2 text-sm font-semibold text-ink">Text to improve<textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder="Paste your text here…" className="w-full rounded-md border border-border bg-paper px-3 py-3 text-sm font-normal text-ink" /></label>
        <ActionButton onClick={run}>Improve clarity and flow</ActionButton>
        {result && <div className="space-y-2"><h3 className="text-sm font-semibold text-ink">Edited text</h3><textarea readOnly value={result} rows={8} className="w-full rounded-md border border-border bg-paper px-3 py-3 text-sm text-ink" /><button type="button" onClick={() => void navigator.clipboard?.writeText(result)} className="rounded-md border border-border px-4 py-2 text-xs font-semibold text-ink">Copy edited text</button></div>}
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
    const words = text.toLowerCase().match(/[\p{L}\p{N}']+/gu) || [];
    if (words.length < 40) { setError('Enter at least 40 words for a more useful pattern review.'); setSignals(null); return; }
    const access = await assertToolExecutionAccess('ai-writing-detector');
    if (!access.allowed) { setError(access.error || 'Tool access could not be verified.'); return; }
    const sentences = text.split(/[.!?]+/).map((part) => part.trim()).filter(Boolean);
    const uniqueRatio = new Set(words).size / words.length;
    const averageSentenceLength = words.length / Math.max(1, sentences.length);
    const commonTransitions = ['moreover', 'furthermore', 'in conclusion', 'additionally', 'therefore', 'however'];
    const transitionCount = commonTransitions.reduce((sum, phrase) => sum + (text.toLowerCase().split(phrase).length - 1), 0);
    const repeatedWords = words.length - new Set(words).size;
    setSignals([
      'Word count: ' + words.length + '; sentences: ' + sentences.length + '; average sentence length: ' + averageSentenceLength.toFixed(1) + ' words.',
      'Unique-word ratio: ' + (uniqueRatio * 100).toFixed(1) + '%. This is a descriptive vocabulary measure, not an authorship signal by itself.',
      'Common transition phrases detected: ' + transitionCount + '. These occur in both human and AI writing.',
      'Repeated-word count: ' + repeatedWords + '. Repetition may reflect topic, genre, or writing style.',
      'No reliable AI-authorship verdict can be inferred from these signals. Human and AI writing overlap substantially.',
    ]);
    setError('');
  };
  return (
    <WorkspaceFrame note="This beta reports basic style statistics only. It does not estimate a trustworthy AI probability and cannot prove whether a person or AI wrote the text.">
      <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
        <label className="block space-y-2 text-sm font-semibold text-ink">Text to review<textarea value={text} onChange={(e) => setText(e.target.value)} rows={8} placeholder="Paste at least 40 words…" className="w-full rounded-md border border-border bg-paper px-3 py-3 text-sm font-normal text-ink" /></label>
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
    try { safePdfFile(selected); setFile(selected); setResult(null); setError(''); }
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
    <WorkspaceFrame note="The current local engine applies a limited English-to-Amharic glossary and phrase mapping. It is not a general-purpose neural translation model, preserves text rather than original page layout, and does not support every language.">
      {!file ? <PdfDropzone onFilesSelected={chooseFile} title="Choose a PDF to translate" subtitle="Extract selectable English text and apply supported local Amharic terms" supportedFormats="PDF only · up to 25 MB" /> : (
        <div className="space-y-4 rounded-xl border border-border bg-surface p-5">
          <p className="text-sm font-semibold text-ink">{file.name}</p>
          {busy && <ProcessingProgress progress={progress} statusText={status || 'Translating locally…'} />}
          <ActionButton onClick={translate} disabled={busy}>{busy ? 'Translating…' : 'Translate to Amharic'}</ActionButton>
          {result && <div className="space-y-3 rounded-lg border border-border bg-paper p-4">
            <p className="text-sm font-semibold text-ink">{result.isSupported ? 'Local glossary translation result' : 'Translation not available for this content'}</p>
            {result.unsupportedMessage && <p className="text-xs text-muted">{result.unsupportedMessage}</p>}
            {result.translatedText && <><pre className="max-h-96 overflow-auto whitespace-pre-wrap text-sm leading-relaxed text-ink">{result.translatedText}</pre><button type="button" onClick={() => void navigator.clipboard?.writeText(result.translatedText)} className="rounded-md border border-border px-4 py-2 text-xs font-semibold text-ink">Copy translated text</button></>}
          </div>}
        </div>
      )}
      <ErrorNote value={error} />
    </WorkspaceFrame>
  );
}
