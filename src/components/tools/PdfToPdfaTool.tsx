'use client';

import React, { useState, useEffect, useRef } from 'react';
import { PdfDropzone } from '@/components/common/PdfDropzone';
import { ProcessingProgress } from '@/components/common/ProcessingProgress';
import { ResultPanel, ResultFileItem } from '@/components/common/ResultPanel';
import { getPdfJs, getPdfJsDocumentParams } from '@/lib/pdfReader';
import { normalizePdfInput } from '@/lib/pdfInputNormalizer';
import { convertToPdfA } from '@/lib/pdfa/pdfaEngine';
import { validatePdfA, PdfAValidationReport, PdfARuleResult } from '@/lib/pdfa/pdfaValidator';
import { assertToolExecutionAccess } from '@/lib/tools/clientAccess';
import { sanitizeBaseName } from '@/lib/downloadContract';
import { downloadFile } from '@/lib/cutter';
import { AnimatedDownloadButton } from '@/components/ui/AnimatedDownloadButton';
import {
  ShieldCheck,
  ShieldAlert,
  FileText,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  Info,
  Check,
  X,
  FileCheck,
  ChevronDown,
  ChevronUp,
  Search,
  ExternalLink,
} from 'lucide-react';

export function PdfToPdfaTool() {
  const [file, setFile] = useState<File | null>(null);
  const [fileBuffer, setFileBuffer] = useState<ArrayBuffer | null>(null);
  const [totalPages, setTotalPages] = useState<number>(0);
  const [targetProfile] = useState<'PDF/A-2b'>('PDF/A-2b');

  // Pre-flight scan state before conversion
  const [isScanning, setIsScanning] = useState<boolean>(false);
  const [preScanReport, setPreScanReport] = useState<PdfAValidationReport | null>(null);

  // Conversion & Validation state
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [statusText, setStatusText] = useState<string>('Preparing document...');
  const [validationReport, setValidationReport] = useState<PdfAValidationReport | null>(null);
  const [resultFiles, setResultFiles] = useState<ResultFileItem[] | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // UI accordion for rule results
  const [showRuleDetails, setShowRuleDetails] = useState<boolean>(true);

  const abortControllerRef = useRef<AbortController | null>(null);
  const pdfJsDocRef = useRef<any>(null);

  useEffect(() => {
    return () => {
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
    setValidationReport(null);
    setPreScanReport(null);
    setFile(null);
    setFileBuffer(null);
    setTotalPages(0);
    if (pdfJsDocRef.current && typeof pdfJsDocRef.current.destroy === 'function') {
      try { await pdfJsDocRef.current.destroy(); } catch { /* best-effort cleanup */ }
      pdfJsDocRef.current = null;
    }

    try {
      const normalized = await normalizePdfInput(selected, { toolName: 'PDF/A Conversion' });
      const buffer = normalized.arrayBuffer;
      const pdfjs = await getPdfJs();
      const task = pdfjs.getDocument(getPdfJsDocumentParams(buffer.slice(0)));
      const doc = await task.promise;
      pdfJsDocRef.current = doc;

      setFile(selected);
      setFileBuffer(buffer);
      setTotalPages(doc.numPages);
    } catch (err: any) {
      console.error('Failed to load PDF for archival conversion:', err);
      if (
        err?.name === 'PasswordException' ||
        err?.message?.toLowerCase().includes('password') ||
        err?.message?.toLowerCase().includes('encrypted')
      ) {
        setErrorMessage(
          'This PDF document is encrypted or password-protected. ISO 19005-2 strictly forbids encryption. Please unlock it using the Unlock PDF tool before converting.'
        );
      } else {
        setErrorMessage('The selected file could not be read or is corrupted.');
      }
    }
  };

  // Pre-scan uploaded document to inspect existing compliance gaps
  const handlePreflightScan = async () => {
    if (!file || !fileBuffer) return;
    setIsScanning(true);
    setErrorMessage(null);

    try {
      const report = await validatePdfA(fileBuffer.slice(0), targetProfile);
      setPreScanReport(report);
    } catch (err: any) {
      setErrorMessage(err.message || 'Preflight inspection failed.');
    } finally {
      setIsScanning(false);
    }
  };

  // Cancel long-running processing
  const handleCancelProcessing = () => {
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      setIsProcessing(false);
      setStatusText('Conversion cancelled.');
      setErrorMessage('Archival conversion process was cancelled by the user.');
    }
  };

  // Convert to PDF/A-2b and independently validate
  const handleConvertToPdfA = async () => {
    if (!file || !fileBuffer) return;

    // Enforce tool execution access
    const access = await assertToolExecutionAccess('pdf-to-pdfa');
    if (!access.allowed) {
      setErrorMessage(access.error || 'Authentication required. Please sign in or create an account to use this tool.');
      return;
    }

    const controller = new AbortController();
    abortControllerRef.current = controller;

    setIsProcessing(true);
    setProgress(5);
    setStatusText('Initializing PDF/A-2b archival conversion...');
    setErrorMessage(null);

    try {
      const baseName = sanitizeBaseName(file.name);

      const result = await convertToPdfA(fileBuffer.slice(0), {
        profile: targetProfile,
        baseName,
        stripProhibitedContent: true,
        embedOutputIntent: true,
        signal: controller.signal,
        onProgress: (current, total, message) => {
          const pct = Math.round((current / total) * 90);
          setProgress(pct);
          setStatusText(message);
        },
      });

      const preflight = result.validationReport;
      if (
        !preflight ||
        preflight.overallStatus !== 'PREFLIGHT_PASSED_UNVERIFIED' ||
        preflight.rulesFailed > 0
      ) {
        setValidationReport(preflight || null);
        setResultFiles(null);
        const failures = preflight?.ruleResults
          .filter((rule) => rule.status === 'FAIL')
          .slice(0, 6)
          .map((rule) => rule.ruleId + ': ' + rule.title + ' — ' + rule.message) || [];
        throw new Error(
          'PDF/A-2b preflight did not pass. The candidate file is withheld and cannot be downloaded as a successful archival conversion.' +
          (failures.length ? ' Failed checks: ' + failures.join(' | ') : ' The preflight report was missing or incomplete.')
        );
      }

      setProgress(100);
      setStatusText('Preflight passed — external archival certification is still unverified.');
      await new Promise((r) => setTimeout(r, 150));

      setValidationReport(preflight);
      setResultFiles([
        {
          name: result.filename,
          bytes: result.bytes,
          size: result.bytes.byteLength,
        },
      ]);
    } catch (err: any) {
      if (err?.name === 'AbortError' || err?.message?.includes('cancelled')) {
        setErrorMessage('Conversion process was cancelled by the user.');
      } else {
        console.error('PDF/A Conversion error:', err);
        setErrorMessage(err.message || 'Failed to convert PDF to archival standard.');
      }
    } finally {
      setIsProcessing(false);
      abortControllerRef.current = null;
    }
  };

  // Download validation audit report as text
  const downloadValidationAuditReport = (report: PdfAValidationReport, originalName: string) => {
    const timestamp = new Date().toISOString();
    let text = `========================================================================\n`;
    text += ` DOCUNEXA 2.0 — PDF/A-2b PREFLIGHT VALIDATION AUDIT REPORT (BETA)\n`;
    text += `========================================================================\n\n`;
    text += `Document Name:               ${originalName}\n`;
    text += `Target Profile:              ${report.targetProfile}\n`;
    text += `Validator Engine:            ${report.validatorEngine}\n`;
    text += `Execution Mode:              100% Client-Side In-Browser Preflight Inspection\n`;
    text += `Overall Status:              ${report.overallStatus}\n`;
    text += `Rules Passed:                ${report.rulesPassed}\n`;
    text += `Rules Failed:                ${report.rulesFailed}\n`;
    text += `Rules with Warnings:         ${report.rulesWarned}\n`;
    text += `Audit Timestamp:             ${timestamp}\n\n`;
    text += `SUMMARY:\n${report.summary}\n\n`;
    text += `DISCLAIMER:\n${report.disclaimer}\n\n`;
    text += `------------------------------------------------------------------------\n`;
    text += ` DETAILED CLAUSE-BY-CLAUSE AUDIT BREAKDOWN (ISO 19005-2:2011)\n`;
    text += `------------------------------------------------------------------------\n\n`;

    report.ruleResults.forEach((r, idx) => {
      text += `[${idx + 1}] Rule ID: ${r.ruleId} (${r.clause})\n`;
      text += `    Title:   ${r.title}\n`;
      text += `    Status:  ${r.status}\n`;
      text += `    Finding: ${r.message}\n`;
      if (r.technicalDetails) {
        text += `    Details: ${r.technicalDetails}\n`;
      }
      text += `\n`;
    });

    const filename = `${sanitizeBaseName(originalName)} - (PDF-A-2b Validation Report).txt`;
    downloadFile(new TextEncoder().encode(text), filename, 'txt');
  };

  const resetAll = () => {
    setFile(null);
    setFileBuffer(null);
    setTotalPages(0);
    setPreScanReport(null);
    setValidationReport(null);
    setResultFiles(null);
    setErrorMessage(null);
    if (pdfJsDocRef.current && typeof pdfJsDocRef.current.destroy === 'function') {
      try {
        pdfJsDocRef.current.destroy();
      } catch {}
      pdfJsDocRef.current = null;
    }
  };

  return (
    <div className="space-y-8">
      {resultFiles && validationReport ? (
        <div className="space-y-6">
          {/* Validation Header Banner */}
          <div
            className={`p-5 rounded-md border flex items-start gap-3.5 ${
              validationReport.overallStatus === 'PREFLIGHT_PASSED_UNVERIFIED'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/60 text-emerald-900 dark:text-emerald-200'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300'
            }`}
          >
            {validationReport.overallStatus === 'PREFLIGHT_PASSED_UNVERIFIED' ? (
              <CheckCircle2 size={24} className="text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            ) : (
              <ShieldAlert size={24} className="text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
            )}
            <div className="space-y-1.5 flex-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="font-bold text-sm sm:text-base">
                  {validationReport.overallStatus === 'PREFLIGHT_PASSED_UNVERIFIED'
                    ? 'PDF/A-2b Preparation & Preflight Verification Complete'
                    : validationReport.overallStatus === 'INCOMPLETE'
                    ? 'PDF/A-2b Preflight Inspection Incomplete'
                    : 'PDF/A-2b Preflight Inspection Identified Compliance Issues'}
                </h4>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider ${
                    validationReport.overallStatus === 'PREFLIGHT_PASSED_UNVERIFIED'
                      ? 'bg-emerald-200 dark:bg-emerald-900 text-emerald-900 dark:text-emerald-100'
                      : 'bg-rose-200 dark:bg-rose-900 text-rose-900 dark:text-rose-100'
                  }`}
                >
                  {validationReport.overallStatus === 'PREFLIGHT_PASSED_UNVERIFIED'
                    ? 'Preflight Passed (Unverified Candidate)'
                    : validationReport.overallStatus === 'INCOMPLETE'
                    ? 'Incomplete'
                    : 'Non-Compliant'}
                </span>
              </div>
              <p className="text-xs opacity-90 leading-relaxed">
                {validationReport.summary}
              </p>
              <div className="pt-1 flex flex-wrap items-center gap-3 text-[11px]">
                <span className="font-semibold">
                  Passed: {validationReport.rulesPassed} of {validationReport.ruleResults.length} rules
                </span>
                {validationReport.rulesWarned > 0 && (
                  <span className="text-amber-700 dark:text-amber-400 font-semibold">
                    • Warnings: {validationReport.rulesWarned}
                  </span>
                )}
                {validationReport.rulesFailed > 0 && (
                  <span className="text-rose-700 dark:text-rose-400 font-semibold">
                    • Failed: {validationReport.rulesFailed}
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Transparent Standards Notice */}
          <div className="p-4 rounded-md bg-slate-50 dark:bg-surface border border-border text-xs space-y-2">
            <div className="flex items-center gap-2 font-bold text-ink">
              <Info size={16} className="text-brand shrink-0" />
              <span>In-Browser Structural Preflight Verification (Beta):</span>
            </div>
            <p className="text-[11px] text-muted leading-relaxed">
              DocuNexa inspected this exported document directly against 12 core structural clauses of ISO 19005-2:2011 (PDF/A-2b) client-side. Zero bytes left your device. For formal legal, court, or institutional regulatory filings requiring certified compliance, offline validation using <strong>veraPDF CLI</strong> is recommended.
            </p>
            <div className="pt-1">
              <AnimatedDownloadButton
                compact
                label="Download Audit"
                successLabel="Started"
                ariaLabel="Download full PDF/A validation audit report"
                onDownload={() => downloadValidationAuditReport(validationReport, file?.name || 'document.pdf')}
              />
            </div>
          </div>

          {/* Interactive Rule-by-Rule Audit Breakdown */}
          <div className="rounded-md border border-border bg-paper overflow-hidden">
            <button
              type="button"
              onClick={() => setShowRuleDetails(!showRuleDetails)}
              className="w-full p-3.5 bg-slate-50 dark:bg-surface text-left font-bold text-xs flex items-center justify-between text-ink border-b border-border"
            >
              <span className="flex items-center gap-2">
                <FileCheck size={16} className="text-brand" />
                ISO 19005-2 Clause-by-Clause Inspection Breakdown ({validationReport.ruleResults.length} clauses)
              </span>
              {showRuleDetails ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
            </button>

            {showRuleDetails && (
              <div className="divide-y divide-border">
                {validationReport.ruleResults.map((r, idx) => (
                  <div key={idx} className="p-3 text-xs flex items-start gap-3 hover:bg-slate-50/50 dark:hover:bg-surface/50 transition-colors">
                    <div className="shrink-0 mt-0.5">
                      {r.status === 'PASS' && (
                        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-emerald-100 dark:bg-emerald-950 text-emerald-600 dark:text-emerald-400">
                          <Check size={12} strokeWidth={3} />
                        </span>
                      )}
                      {r.status === 'WARNING' && (
                        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-600 dark:text-amber-400">
                          <AlertTriangle size={12} strokeWidth={3} />
                        </span>
                      )}
                      {r.status === 'FAIL' && (
                        <span className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-rose-100 dark:bg-rose-950 text-rose-600 dark:text-rose-400">
                          <X size={12} strokeWidth={3} />
                        </span>
                      )}
                    </div>
                    <div className="flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-bold text-ink">
                          {r.ruleId} — {r.title}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-bold uppercase ${
                            r.status === 'PASS'
                              ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                              : r.status === 'WARNING'
                              ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                              : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                          }`}
                        >
                          {r.status}
                        </span>
                      </div>
                      <p className="text-[11px] text-muted">{r.message}</p>
                      {r.technicalDetails && (
                        <p className="text-[10px] text-slate-500 font-mono pt-0.5">
                          {r.technicalDetails}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <ResultPanel files={resultFiles} onReset={resetAll} />
        </div>
      ) : isProcessing ? (
        <ProcessingProgress
          progress={progress}
          statusText={statusText}
          title="Converting to PDF/A-2b Archival Standard..."
          subtitle="Embedding sRGB ICC OutputIntent, injecting ISO 19005-2 XMP metadata, and validating output..."
          onCancel={handleCancelProcessing}
        />
      ) : (
        <div className="space-y-8">
          {!file ? (
            <PdfDropzone
              onFilesSelected={handleFileSelected}
              accept=".pdf,application/pdf"
              multiple={false}
              title="Select PDF for Archival Conversion"
              subtitle="Drag & drop or select a PDF to convert to ISO 19005-2 (PDF/A-2b) format"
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
                      <span className="font-semibold text-brand">Profile: PDF/A-2b</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={resetAll}
                    className="px-3 py-1.5 rounded-lg text-xs font-semibold text-muted hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-surface transition-colors flex items-center gap-1.5"
                  >
                    <RefreshCw size={13} />
                    Change PDF
                  </button>
                </div>
              </div>

              {/* Profile Specification & Compliance Card */}
              <div className="p-5 rounded-md bg-slate-50 dark:bg-surface border border-border space-y-4">
                <div className="flex items-start gap-3">
                  <ShieldCheck size={20} className="text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold uppercase tracking-wider text-ink">
                        Target Profile: PDF/A-2b (ISO 19005-2:2011)
                      </span>
                      <span className="px-1.5 py-0.5 text-[10px] font-bold rounded bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300">
                        100% Client-Side
                      </span>
                    </div>
                    <p className="text-xs text-ink">
                      Prepares documents for permanent archival preservation according to ISO 19005-2 specifications without degrading vector quality, flattening text, or transmitting files to external cloud APIs.
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-border">
                  <div className="p-3 rounded-md border border-brand-600 bg-brand-50/40 dark:bg-brand-950/30 text-ink">
                    <div className="font-bold text-xs flex items-center gap-1.5 text-brand">
                      <CheckCircle2 size={14} />
                      PDF/A-2b (Visual Preservation — Standard)
                    </div>
                    <p className="text-[11px] text-muted mt-1 leading-relaxed">
                      Embeds device-independent sRGB OutputIntent, ISO 19005-2 XMP metadata, sanitizes prohibited executable content, and establishes transparency blend groups.
                    </p>
                  </div>

                  <div className="p-3 rounded-md border border-border bg-paper text-ink space-y-1">
                    <div className="font-bold text-xs text-muted flex items-center gap-1.5">
                      <Info size={14} />
                      Archival Preparation Features (Beta):
                    </div>
                    <ul className="text-[11px] text-muted list-disc list-inside space-y-0.5">
                      <li>Preserves text searchability and vector fidelity.</li>
                      <li>Zero external uploads: 100% private in-browser.</li>
                      <li>In-browser preflight structural inspector included.</li>
                    </ul>
                  </div>
                </div>

                {/* Pre-flight Scan Panel */}
                <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={isScanning}
                    onClick={handlePreflightScan}
                    className="px-3 py-2 rounded border border-border bg-paper hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-ink flex items-center gap-1.5 transition-colors disabled:opacity-50"
                  >
                    <Search size={14} className="text-brand" />
                    <span>{isScanning ? 'Inspecting Document...' : 'Run Preflight Compatibility Scan'}</span>
                  </button>

                  <span className="text-[11px] text-muted">
                    Scan before converting to discover missing profiles or active content.
                  </span>
                </div>

                {preScanReport && (
                  <div className="p-4 rounded bg-paper border border-border text-xs space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-bold text-ink">
                        Pre-Conversion Scan Results ({preScanReport.rulesPassed} pass, {preScanReport.rulesWarned} warnings, {preScanReport.rulesFailed} failures)
                      </span>
                      <button
                        type="button"
                        onClick={() => setPreScanReport(null)}
                        className="text-muted hover:text-ink text-[11px]"
                      >
                        Dismiss
                      </button>
                    </div>
                    <div className="space-y-1 max-h-48 overflow-y-auto pr-1">
                      {preScanReport.ruleResults.map((r, i) => (
                        <div key={i} className="flex items-start gap-2 text-[11px]">
                          <span
                            className={`px-1 py-0.2 rounded font-bold uppercase text-[9px] ${
                              r.status === 'PASS'
                                ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                                : r.status === 'WARNING'
                                ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                                : 'bg-rose-100 text-rose-800 dark:bg-rose-950 dark:text-rose-300'
                            }`}
                          >
                            {r.status}
                          </span>
                          <span className="font-semibold text-ink">{r.title}:</span>
                          <span className="text-muted line-clamp-1">{r.message}</span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>

              {/* Action Button */}
              <div>
                <button
                  type="button"
                  disabled={isProcessing}
                  onClick={handleConvertToPdfA}
                  className="w-full py-3.5 rounded-md font-bold text-xs flex items-center justify-center gap-2 bg-brand-600 hover:bg-brand-700 text-white shadow-subtle shadow-brand-500/25 cursor-pointer transform hover:-translate-y-0.5 transition-all"
                >
                  <ShieldCheck size={16} />
                  <span>Prepare PDF/A-2b &amp; Run Preflight</span>
                </button>
              </div>
            </div>
          )}

          {errorMessage && (
            <div className="p-4 rounded-md bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900 text-rose-800 dark:text-rose-300 text-xs flex items-start gap-2.5">
              <AlertTriangle size={16} className="shrink-0 mt-0.5" />
              <div>
                <strong>Archival Processing Notice:</strong> {errorMessage}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
