'use client';

import React, { useState, useMemo, useRef, useEffect } from 'react';
import Link from 'next/link';
import {
  Scissors,
  Sparkles,
  BookOpen,
  FolderDown,
  Download,
  UploadCloud,
  Plus,
  CheckCircle2,
  AlertTriangle,
  FileText,
  RotateCcw,
  ArrowRight,
  ShieldCheck,
  Languages,
  Loader2,
  XCircle
} from 'lucide-react';
import {
  PdfFileInfo,
  DetectedPart,
  ValidationResult,
  CutProgressState,
  CutProgressItem,
  ConfidenceLevel,
  PageTextData
} from '@/types';
import { DocumentSection } from '@/types/structure';
import { extractPdfTextPages, getPdfJs, getPdfJsDocumentParams, inspectPdfDocument } from '@/lib/pdfReader';
import { detectDocumentUnits } from '@/lib/detector';
import {
  SUPPORTED_LANGUAGES,
  SupportedLanguageCode,
  detectDocumentLanguage
} from '@/lib/multilingual';
import { validateParts, sanitizeFilename, sanitizePageRange } from '@/lib/validator';
import {
  extractPdfRange,
  downloadFile,
  createZipBundle,
  isFileSystemAccessSupported,
  saveFilesToDirectory,
  executeCutPlan,
  dispatchCutExecution,
  resolveEffectiveUncertainty
} from '@/lib/cutter';
import { exportProjectFile, importProjectFile } from '@/lib/project';
import { sanitizeDownloadFilename } from '@/lib/downloadContract';
import { createSampleTextbookPdf } from '@/lib/sampleGenerator';
import { PartsTable } from '@/components/PartsTable';
import { PdfPreviewModal } from '@/components/PdfPreviewModal';
import { ProgressModal } from '@/components/ProgressModal';
import { CompletionModal } from '@/components/CompletionModal';
import { InstructionBar } from '@/components/InstructionBar';
import { CutConfirmationModal } from '@/components/CutConfirmationModal';
import { ToolLayout } from '@/components/tools/ToolLayout';
import { getToolBySlug } from '@/config/tools';
import { assertToolExecutionAccess } from '@/lib/tools/clientAccess';
import { applyInstructionToParts, InstructionParseResult } from '@/lib/instructionParser';
import {
  BatchUnitCutterJob,
  BatchJobStatus,
  computeRecommendedConcurrency,
  createBatchJobs,
  runBatchPool,
  analyzeBatchJob,
  cutBatchJob,
  buildCombinedBatchZip,
} from '@/lib/batchUnitCutter';

export default function PdfUnitCutterPage() {
  const tool = getToolBySlug('pdf-unit-cutter')!;

  // Document State
  const [fileInfo, setFileInfo] = useState<PdfFileInfo | null>(null);
  const [fileBuffer, setFileBuffer] = useState<ArrayBuffer | null>(null);

  // Analysis & Parts State
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [hasAnalyzed, setHasAnalyzed] = useState<boolean>(false);
  const [analysisProgress, setAnalysisProgress] = useState<{
    current: number;
    total: number;
    stage?: 'extracting' | 'detecting';
  }>({
    current: 0,
    total: 0,
    stage: 'extracting',
  });
  const [isCancellingAnalysis, setIsCancellingAnalysis] = useState<boolean>(false);
  const isAnalysisCancelledRef = useRef<boolean>(false);
  const [splitMode, setSplitMode] = useState<'auto' | 'manual'>('auto');
  const [parts, setParts] = useState<DetectedPart[]>([]);
  const [originalParts, setOriginalParts] = useState<DetectedPart[]>([]);

  // Hierarchy levels (Level 1 Chapters/Units vs Level 2 Sections/Topics)
  const [level1Parts, setLevel1Parts] = useState<DetectedPart[]>([]);
  const [level2Parts, setLevel2Parts] = useState<DetectedPart[]>([]);
  const [hierarchyLevel, setHierarchyLevel] = useState<1 | 2>(1);
  const [overallConfidenceScore, setOverallConfidenceScore] = useState<number | undefined>(undefined);

  // Natural language instruction state
  const [isInstructionApplied, setIsInstructionApplied] = useState<boolean>(false);

  // Explicit confirmation modal before cutting
  const [isConfirmationOpen, setIsConfirmationOpen] = useState<boolean>(false);

  // Front matter & analysis summary
  const [hasFrontMatter, setHasFrontMatter] = useState<boolean>(false);
  const [frontMatterRange, setFrontMatterRange] = useState<{ start: number; end: number } | undefined>();
  const [detectionSummary, setDetectionSummary] = useState<{
    isUncertain?: boolean;
    uncertaintyReason?: string;
    overallConfidence?: ConfidenceLevel;
    failedPages?: number[];
    isExtractionIncomplete?: boolean;
  }>({});
  const [isBoundariesConfirmed, setIsBoundariesConfirmed] = useState<boolean>(false);

  // Multilingual & OCR State
  const [selectedLanguage, setSelectedLanguage] = useState<SupportedLanguageCode | 'auto'>('auto');
  const [detectedLanguage, setDetectedLanguage] = useState<{
    code: SupportedLanguageCode;
    confidence: ConfidenceLevel;
  } | null>(null);
  const [isOcrProcessing, setIsOcrProcessing] = useState<boolean>(false);
  const [includeBilingualEnglish, setIncludeBilingualEnglish] = useState<boolean>(true);
  const isOcrCancelledRef = useRef<boolean>(false);

  // Modals & Interactivity
  const [previewPart, setPreviewPart] = useState<DetectedPart | null>(null);
  const [previewInitialPage, setPreviewInitialPage] = useState<number | undefined>(undefined);
  const [completionItems, setCompletionItems] = useState<CutProgressItem[] | null>(null);
  const [isCuttingCancelled, setIsCuttingCancelled] = useState<boolean>(false);
  const isCuttingCancelledRef = useRef<boolean>(false);

  // Folder Access state
  const [isFolderSupported, setIsFolderSupported] = useState<boolean>(false);
  const [selectedFolderText, setSelectedFolderText] = useState<string>('');
  const selectedDirHandleRef = useRef<any>(null);
  const documentOutlinesRef = useRef<DocumentSection[] | null>(null);

  // Project file hidden input
  const projectInputRef = useRef<HTMLInputElement>(null);

  // Execution Progress state
  const [progressState, setProgressState] = useState<CutProgressState>({
    isCutting: false,
    currentIndex: 0,
    total: 0,
    items: [],
    completedCount: 0,
    isCancelled: false,
  });

  // Batch Mode State
  const [batchJobs, setBatchJobs] = useState<BatchUnitCutterJob[]>([]);
  const [isBatchAnalyzing, setIsBatchAnalyzing] = useState<boolean>(false);
  const [isBatchCutting, setIsBatchCutting] = useState<boolean>(false);
  const [reviewingJobId, setReviewingJobId] = useState<string | null>(null);
  const [batchError, setBatchError] = useState<string | null>(null);
  const [isDraggingOver, setIsDraggingOver] = useState<boolean>(false);
  const isBatchCancelledRef = useRef<boolean>(false);

  const overallBatchProgress = useMemo(() => {
    if (batchJobs.length === 0) return 0;
    const total = batchJobs.reduce((sum, job) => sum + job.progress, 0);
    return Math.round(total / batchJobs.length);
  }, [batchJobs]);

  const reviewingJob = useMemo(
    () => batchJobs.find((j) => j.id === reviewingJobId) ?? null,
    [batchJobs, reviewingJobId],
  );

  const reviewingValidation = useMemo(() => {
    if (!reviewingJob) return null;
    return validateParts(reviewingJob.parts, reviewingJob.pageCount);
  }, [reviewingJob]);

  const updateBatchJob = (updated: BatchUnitCutterJob) => {
    setBatchJobs((prev) => prev.map((j) => (j.id === updated.id ? { ...updated } : j)));
  };

  const handleFilesSelect = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList).filter(
      (f) => f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf'),
    );
    if (files.length === 0) return;

    if (files.length === 1 && batchJobs.length === 0) {
      await handleFileSelect(files[0]);
      return;
    }

    const newJobs = createBatchJobs(files);
    setFileInfo(null);
    setFileBuffer(null);
    setBatchJobs((prev) => [...prev, ...newJobs]);
  };

  const handleStartBatchAnalysis = async () => {
    const queued = batchJobs.filter((j) => j.status === 'queued');
    if (queued.length === 0) return;
    setBatchError(null);
    const access = await assertToolExecutionAccess('pdf-unit-cutter');
    if (!access.allowed) {
      setBatchError(access.error || 'Tool access or daily usage could not be verified.');
      return;
    }
    isBatchCancelledRef.current = false;
    setIsBatchAnalyzing(true);
    const concurrency = computeRecommendedConcurrency();
    try {
      await runBatchPool(
        queued,
        concurrency,
        async (job) => {
          await analyzeBatchJob(job, updateBatchJob);
        },
        () => isBatchCancelledRef.current,
      );
    } finally {
      setIsBatchAnalyzing(false);
    }
  };

  const handleStartBatchCut = async () => {
    const ready = batchJobs.filter((j) => j.status === 'ready');
    if (ready.length === 0) return;
    isBatchCancelledRef.current = false;
    setIsBatchCutting(true);
    const concurrency = computeRecommendedConcurrency();
    try {
      await runBatchPool(
        ready,
        concurrency,
        async (job) => {
          await cutBatchJob(job, updateBatchJob);
        },
        () => isBatchCancelledRef.current,
      );
    } finally {
      setIsBatchCutting(false);
    }
  };

  const handleCancelBatchJob = (jobId: string) => {
    setBatchJobs((prev) =>
      prev.map((j) => {
        if (j.id !== jobId) return j;
        j.abortController.abort();
        if (j.status === 'queued' || j.status === 'analyzing' || j.status === 'cutting' || j.status === 'ready') {
          return { ...j, status: 'cancelled' as BatchJobStatus };
        }
        return j;
      }),
    );
  };

  const handleCancelAllBatch = () => {
    isBatchCancelledRef.current = true;
    setBatchJobs((prev) =>
      prev.map((j) => {
        j.abortController.abort();
        if (j.status === 'queued' || j.status === 'analyzing' || j.status === 'cutting' || j.status === 'ready') {
          return { ...j, status: 'cancelled' as BatchJobStatus };
        }
        return j;
      }),
    );
    setIsBatchAnalyzing(false);
    setIsBatchCutting(false);
  };

  const handleDownloadJobZip = async (job: BatchUnitCutterJob) => {
    if (job.slices.length === 0) return;
    const blob = await createZipBundle(job.slices);
    downloadFile(blob, sanitizeDownloadFilename(`${job.baseName}_units.zip`));
  };

  const handleDownloadCombinedZip = async () => {
    const blob = await buildCombinedBatchZip(batchJobs);
    downloadFile(blob, sanitizeDownloadFilename('batch_pdf_units.zip'));
  };

  const handleResetBatch = () => {
    handleCancelAllBatch();
    setBatchJobs([]);
    setReviewingJobId(null);
    setBatchError(null);
  };

  useEffect(() => {
    setIsFolderSupported(isFileSystemAccessSupported());
  }, []);

  // Compute reactive validation
  const validation: ValidationResult = useMemo(() => {
    const totalPages = fileInfo?.totalPages || 0;
    if (!totalPages || parts.length === 0) {
      return {
        isValid: true,
        errors: [],
        warnings: [],
        overlaps: [],
        gaps: [],
        duplicateFilenames: [],
      };
    }
    return validateParts(parts, totalPages);
  }, [parts, fileInfo?.totalPages]);

  // Ensure safe non-detached ArrayBuffer
  const getActiveBuffer = async (): Promise<ArrayBuffer | null> => {
    if (fileBuffer && fileBuffer.byteLength > 0) {
      return fileBuffer;
    }
    if (fileInfo?.file) {
      try {
        const freshBuffer = await fileInfo.file.arrayBuffer();
        setFileBuffer(freshBuffer);
        return freshBuffer;
      } catch (err) {
        console.error('Failed to reload file buffer:', err);
      }
    }
    return null;
  };

  // Handle PDF file selection
  const handleFileSelect = async (file: File) => {
    if (!file) return;

    if (file.size === 0) {
      alert('The selected file is empty (0 bytes). Please upload a valid PDF document.');
      return;
    }

    try {
      const buffer = await file.arrayBuffer();

      // Inspect PDF validity, encryption, and page count while properly destroying PDF.js instances
      const { totalPages } = await inspectPdfDocument(buffer);

      // Only commit new buffer and file info once inspection succeeds to prevent stale/corrupt state
      setFileBuffer(buffer);
      setFileInfo({
        file,
        name: file.name,
        size: file.size,
        totalPages,
        isScanned: false,
        avgCharsPerPage: 0,
      });

      setHasAnalyzed(false);
      setParts([]);
      setOriginalParts([]);
      setHasFrontMatter(false);
      setFrontMatterRange(undefined);
      setDetectionSummary({});
      setIsBoundariesConfirmed(false);
      setCompletionItems(null);
    } catch (err: any) {
      console.error('Error reading PDF file:', err);
      alert(err.message || 'Could not open PDF: Invalid or encrypted PDF document.');
    }
  };

  // Load interactive demo sample
  const handleLoadSample = async () => {
    try {
      const sampleFile = await createSampleTextbookPdf();
      await handleFileSelect(sampleFile);
    } catch (err: any) {
      console.error('Failed to generate sample PDF:', err);
      alert('Could not generate sample textbook.');
    }
  };

  const handleRemoveFile = () => {
    setFileInfo(null);
    setFileBuffer(null);
    setHasAnalyzed(false);
    setParts([]);
    setOriginalParts([]);
    setLevel1Parts([]);
    setLevel2Parts([]);
    setHierarchyLevel(1);
    setOverallConfidenceScore(undefined);
    setIsInstructionApplied(false);
    setIsConfirmationOpen(false);
    setHasFrontMatter(false);
    setFrontMatterRange(undefined);
    setDetectionSummary({});
    setIsBoundariesConfirmed(false);
    setCompletionItems(null);
  };

  // User cancellation handler for document analysis
  const handleCancelAnalysis = () => {
    if (isCancellingAnalysis || !isAnalyzing) return;
    isAnalysisCancelledRef.current = true;
    setIsCancellingAnalysis(true);
  };

  // Analyze PDF Page-by-Page
  const handleAnalyze = async () => {
    if (!fileInfo || isAnalyzing || isCancellingAnalysis) return;

    const activeBuf = await getActiveBuffer();
    if (!activeBuf) {
      alert('Could not access PDF document data. Please re-select the file.');
      return;
    }

    // Consume a daily run only after the selected document buffer is available.
    const access = await assertToolExecutionAccess('pdf-unit-cutter');
    if (!access.allowed) {
      alert(access.error || 'Your daily PDF Unit Cutter allowance or account access could not be verified.');
      return;
    }

    isAnalysisCancelledRef.current = false;
    setIsCancellingAnalysis(false);
    setIsAnalyzing(true);
    setAnalysisProgress({ current: 0, total: fileInfo.totalPages, stage: 'extracting' });

    try {
      const {
        pages,
        isScanned,
        avgCharsPerPage,
        outlines,
        failedPages,
        extractionErrors,
        isExtractionIncomplete,
      } = await extractPdfTextPages(
        activeBuf,
        (current, total) => {
          if (!isAnalysisCancelledRef.current) {
            setAnalysisProgress({ current, total, stage: 'extracting' });
          }
        },
        () => isAnalysisCancelledRef.current
      );

      if (isAnalysisCancelledRef.current) return;

      documentOutlinesRef.current = outlines || null;

      setFileInfo((prev) =>
        prev
          ? {
              ...prev,
              isScanned,
              avgCharsPerPage,
            }
          : null
      );

      // Detect document language from extracted pages
      const sampleText = pages.slice(0, 15).map((p) => p.rawText).join('\n');
      const langResult = detectDocumentLanguage(sampleText);
      if (langResult.detectedLanguage && langResult.confidence !== 'None') {
        setDetectedLanguage({
          code: langResult.detectedLanguage,
          confidence: langResult.confidence as ConfidenceLevel,
        });
      } else {
        setDetectedLanguage(null);
      }

      // Stage 2: Table of Contents & Physical Heading Scanning with genuine progress
      setAnalysisProgress({ current: 0, total: pages.length, stage: 'detecting' });

      const result = detectDocumentUnits(
        pages,
        fileInfo.totalPages,
        fileInfo.name,
        outlines,
        failedPages,
        (current, total) => {
          if (!isAnalysisCancelledRef.current) {
            setAnalysisProgress({ current, total, stage: 'detecting' });
          }
        }
      );

      if (isAnalysisCancelledRef.current) return;

      const l1 = result.level1Parts || [];
      const l2 = result.level2Parts || [];
      const hasGenuineL1 = l1.length > 0;
      const hasGenuineL2 = l2.length > 0;

      // Select Level 1 when genuine parent units exist; otherwise Level 2 if subsections exist
      const initialLevel: 1 | 2 = hasGenuineL1 ? 1 : hasGenuineL2 ? 2 : 1;

      setLevel1Parts(l1);
      setLevel2Parts(l2);
      setHierarchyLevel(initialLevel);

      const activeParts =
        initialLevel === 1
          ? hasGenuineL1
            ? l1
            : result.parts
          : hasGenuineL2
          ? l2
          : result.parts;

      setParts(activeParts);
      setOriginalParts(JSON.parse(JSON.stringify(activeParts)));
      setOverallConfidenceScore(result.overallConfidenceScore);
      setIsInstructionApplied(false);
      setHasFrontMatter(result.hasFrontMatter);
      setFrontMatterRange(result.frontMatterRange);
      setDetectionSummary({
        isUncertain: result.isUncertain,
        uncertaintyReason: result.uncertaintyReason,
        overallConfidence: result.overallConfidence,
        failedPages: result.failedPages,
        isExtractionIncomplete: result.isExtractionIncomplete,
      });
      setIsBoundariesConfirmed(false);
      setSplitMode('auto');
      setHasAnalyzed(true);
    } catch (err: any) {
      if (isAnalysisCancelledRef.current || err.message?.includes('cancelled')) {
        console.log('PDF analysis cancelled by user.');
        return;
      }
      console.error('Analysis error:', err);
      alert(`Analysis encountered an error: ${err.message || 'Unable to parse PDF text.'}`);
    } finally {
      setIsAnalyzing(false);
      setIsCancellingAnalysis(false);
      isAnalysisCancelledRef.current = false;
    }
  };

  // Switch between Level 1 (Chapters/Units) and Level 2 (Sections/Topics)
  const handleSelectHierarchy = (level: 1 | 2) => {
    if (level === hierarchyLevel) return;

    const targetList = level === 1 ? level1Parts : level2Parts;
    if (targetList.length === 0) {
      alert(
        level === 1
          ? 'No parent chapters or units were detected for Level 1.'
          : 'No child sections or topics were detected for Level 2.'
      );
      return;
    }

    const hasManualChanges = JSON.stringify(parts) !== JSON.stringify(originalParts);
    if (hasManualChanges) {
      const confirmSwitch = window.confirm(
        'Switching hierarchy level will replace your current manual range adjustments. Do you want to proceed?'
      );
      if (!confirmSwitch) return;
    }

    setHierarchyLevel(level);
    setParts(JSON.parse(JSON.stringify(targetList)));
    setOriginalParts(JSON.parse(JSON.stringify(targetList)));
    setIsInstructionApplied(false);
    setIsBoundariesConfirmed(false);
  };

  // Apply natural-language instruction (fast local or NVIDIA assistant)
  const handleApplyInstruction = (result: InstructionParseResult): { success: boolean; error?: string } => {
    if (!fileInfo) return { success: false, error: 'No document loaded.' };
    const baseParts = hierarchyLevel === 1 ? level1Parts : level2Parts;
    const applied = applyInstructionToParts(result, baseParts, fileInfo.totalPages, fileInfo.name);
    if (!applied.success) {
      return { success: false, error: applied.error || 'Failed to apply instruction.' };
    }
    setParts(applied.parts);
    setIsInstructionApplied(true);
    setIsBoundariesConfirmed(false);
    return { success: true };
  };

  const handleResetInstruction = () => {
    if (hierarchyLevel === 1) {
      setParts(JSON.parse(JSON.stringify(level1Parts)));
    } else {
      setParts(JSON.parse(JSON.stringify(level2Parts)));
    }
    setIsInstructionApplied(false);
  };

  const handleManualMode = () => {
    setSplitMode('manual');
    if (parts.length === 0 && fileInfo) {
      const initialPart: DetectedPart = {
        id: `manual-part-1`,
        title: 'Part 1',
        startPage: 1,
        endPage: Math.min(25, fileInfo.totalPages),
        filename: sanitizeFilename(`${fileInfo.name.replace(/\.pdf$/i, '')} - Part 1.pdf`),
        confidence: 'High',
        source: 'manual',
      };
      setParts([initialPart]);
      setOriginalParts([initialPart]);
    }
  };

  // Parts list manipulations
  const handleUpdatePart = (id: string, updated: Partial<DetectedPart>) => {
    setIsBoundariesConfirmed(false);
    setParts((prev) =>
      prev.map((part) => (part.id === id ? { ...part, ...updated } : part))
    );
  };

  const handleAddPart = (newPartData: Omit<DetectedPart, 'id'>) => {
    setIsBoundariesConfirmed(false);
    const newPart: DetectedPart = {
      ...newPartData,
      id: `part-${Date.now()}-${parts.length + 1}`,
    };
    setParts((prev) => [...prev, newPart]);
  };

  const handleDuplicatePart = (id: string) => {
    const targetIdx = parts.findIndex((p) => p.id === id);
    if (targetIdx === -1) return;

    setIsBoundariesConfirmed(false);
    const source = parts[targetIdx];
    const duplicated: DetectedPart = {
      ...source,
      id: `part-${Date.now()}-dup`,
      title: `${source.title} (Copy)`,
      filename: sanitizeFilename(`${source.filename.replace(/\.pdf$/i, '')} (Copy).pdf`),
    };

    const nextParts = [...parts];
    nextParts.splice(targetIdx + 1, 0, duplicated);
    setParts(nextParts);
  };

  const handleDeletePart = (id: string) => {
    setIsBoundariesConfirmed(false);
    setParts((prev) => prev.filter((p) => p.id !== id));
  };

  const handleMovePart = (index: number, direction: 'up' | 'down') => {
    const newIndex = direction === 'up' ? index - 1 : index + 1;
    if (newIndex < 0 || newIndex >= parts.length) return;

    setIsBoundariesConfirmed(false);
    const nextParts = [...parts];
    const temp = nextParts[index];
    nextParts[index] = nextParts[newIndex];
    nextParts[newIndex] = temp;
    setParts(nextParts);
  };

  const handleResetParts = () => {
    setIsBoundariesConfirmed(false);
    if (originalParts.length > 0) {
      setParts(JSON.parse(JSON.stringify(originalParts)));
    }
  };

  const handleApplyAll = () => {
    if (!fileInfo) return;
    setIsBoundariesConfirmed(false);
    const sanitized = parts.map((part) => {
      const range = sanitizePageRange(part.startPage, part.endPage, fileInfo.totalPages);
      return {
        ...part,
        filename: sanitizeFilename(part.filename),
        startPage: range.startPage,
        endPage: range.endPage,
      };
    });
    setParts(sanitized);
  };

  const handleFrontMatter = (action: 'separate' | 'include' | 'exclude') => {
    if (!frontMatterRange) return;
    setIsBoundariesConfirmed(false);

    if (action === 'separate') {
      const frontPart: DetectedPart = {
        id: `front-matter-${Date.now()}`,
        title: 'Part 0 — Front Matter',
        startPage: 1,
        endPage: frontMatterRange.end,
        filename: sanitizeFilename(
          `${fileInfo?.name.replace(/\.pdf$/i, '') || 'Document'} - Front Matter.pdf`
        ),
        confidence: 'High',
        source: 'manual',
      };
      setParts((prev) => [frontPart, ...prev]);
    } else if (action === 'include') {
      setParts((prev) => {
        if (prev.length === 0) return prev;
        const [first, ...rest] = prev;
        return [{ ...first, startPage: 1 }, ...rest];
      });
    }
    setHasFrontMatter(false);
  };

  // OCR Enhancement for Scanned Documents
  const handleRunOcr = async () => {
    if (!fileInfo) return;

    const activeBuf = await getActiveBuffer();
    if (!activeBuf) {
      alert('Cannot access PDF document data.');
      return;
    }

    // Determine target OCR language
    let targetLang: SupportedLanguageCode;
    if (selectedLanguage !== 'auto') {
      targetLang = selectedLanguage;
    } else if (detectedLanguage?.code) {
      targetLang = detectedLanguage.code;
    } else {
      alert(
        'Automatic language detection cannot determine the language of this scanned/image document because no selectable text exists. Please select your document language from the "Document Language" dropdown before starting OCR recognition.'
      );
      return;
    }

    // Check if OCR is supported for this language
    const spec = SUPPORTED_LANGUAGES[targetLang];
    if (!spec.ocrSupported || !spec.tesseractCode) {
      alert(
        `OCR text recognition is NOT SUPPORTED for ${spec.name} because an official Tesseract traineddata model does not exist. However, searchable text PDFs and manual physical page-range splitting are fully supported.`
      );
      return;
    }

    // Consume a daily run only after the document buffer and OCR language are valid.
    const access = await assertToolExecutionAccess('pdf-unit-cutter');
    if (!access.allowed) {
      alert(access.error || 'Authentication required. Please sign in or create an account to use this tool.');
      return;
    }

    // Build verified OCR language configuration
    const activeCodes: string[] = [spec.tesseractCode];
    if (includeBilingualEnglish && targetLang !== 'en') {
      activeCodes.push('eng');
    }

    setIsOcrProcessing(true);
    setIsAnalyzing(true);
    setAnalysisProgress({ current: 0, total: fileInfo.totalPages, stage: 'extracting' });
    isOcrCancelledRef.current = false;

    let worker: any = null;
    let pdfDoc: any = null;

    try {
      const { createWorker } = await import('tesseract.js');
      // Pass verified language list for bilingual / mixed-language support
      worker = await createWorker(activeCodes, 1, {
        logger: () => {},
      });

      const pdfjs = await getPdfJs();
      const loadingTask = pdfjs.getDocument(getPdfJsDocumentParams(activeBuf));
      pdfDoc = await loadingTask.promise;

      const ocrPages: PageTextData[] = [];
      const canvas = document.createElement('canvas');
      const ctx = canvas.getContext('2d');

      let recognizedTotalChars = 0;

      for (let p = 1; p <= fileInfo.totalPages; p++) {
        if (isOcrCancelledRef.current) {
          alert('OCR recognition was cancelled by user.');
          return;
        }

        setAnalysisProgress({ current: p, total: fileInfo.totalPages, stage: 'extracting' });
        const page = await pdfDoc.getPage(p);
        try {
          const viewport = page.getViewport({ scale: 1.5 });
          canvas.width = viewport.width;
          canvas.height = viewport.height;
          await page.render({ canvasContext: ctx!, viewport }).promise;

          const {
            data: { text },
          } = await worker.recognize(canvas);

          const lines = text
            .split('\n')
            .map((l: string) => l.trim())
            .filter(Boolean);

          const charCount = text.replace(/\s/g, '').length;
          recognizedTotalChars += charCount;

          ocrPages.push({
            pageNumber: p,
            rawText: text,
            lines,
            hasSubstantialText: lines.length > 0,
          });
        } finally {
          if (typeof page.cleanup === 'function') {
            page.cleanup();
          }
        }
      }

      // Memory cleanup
      canvas.width = 0;
      canvas.height = 0;

      if (ocrPages.length < fileInfo.totalPages) {
        throw new Error(
          `OCR was incomplete: only processed ${ocrPages.length} of ${fileInfo.totalPages} pages.`
        );
      }

      const result = detectDocumentUnits(
        ocrPages,
        fileInfo.totalPages,
        fileInfo.name,
        documentOutlinesRef.current
      );
      setParts(result.parts);
      setOriginalParts(JSON.parse(JSON.stringify(result.parts)));
      setHasFrontMatter(result.hasFrontMatter);
      setFrontMatterRange(result.frontMatterRange);
      setDetectionSummary({
        isUncertain: result.isUncertain,
        uncertaintyReason: result.uncertaintyReason,
        overallConfidence: result.overallConfidence,
      });
      setIsBoundariesConfirmed(false);
      setFileInfo((prev) =>
        prev
          ? {
              ...prev,
              isScanned: false,
              avgCharsPerPage: Math.round(
                recognizedTotalChars / Math.max(1, fileInfo.totalPages)
              ),
            }
          : null
      );
    } catch (err: any) {
      console.error('OCR processing error:', err);
      alert(`OCR processing failed: ${err.message || err}`);
    } finally {
      if (worker) {
        try {
          await worker.terminate();
        } catch {}
      }
      if (pdfDoc) {
        try {
          await pdfDoc.destroy();
        } catch {}
      }
      setIsOcrProcessing(false);
      setIsAnalyzing(false);
    }
  };

  // Download Single Part
  const handleDownloadSinglePart = async (part: DetectedPart) => {
    if (!fileInfo) return;

    if (
      part.startPage < 1 ||
      part.endPage < part.startPage ||
      part.endPage > fileInfo.totalPages
    ) {
      alert(
        `Invalid page range [${part.startPage}..${part.endPage}] for "${part.title}". Valid document range is 1 to ${fileInfo.totalPages}.`
      );
      return;
    }

    const activeBuf = await getActiveBuffer();
    if (!activeBuf) {
      alert('Cannot access PDF document data.');
      return;
    }

    // Invalid ranges or missing buffers must not consume a daily processing run.
    const access = await assertToolExecutionAccess('pdf-unit-cutter');
    if (!access.allowed) {
      alert(access.error || 'Authentication required. Please sign in or create an account to use this tool.');
      return;
    }

    try {
      const singleBytes = await extractPdfRange(activeBuf, part.startPage, part.endPage);
      downloadFile(singleBytes, sanitizeDownloadFilename(part.filename, 'pdf'), 'pdf');
    } catch (err: any) {
      alert(`Failed to extract "${part.filename}": ${err.message || err}`);
    }
  };

  // Choose Local Output Folder
  const handleChooseFolder = async () => {
    if (!isFolderSupported) {
      alert(
        'Direct folder saving requires the File System Access API (supported in desktop Chrome and Edge). You can still download all cut chapters individually or as a ZIP archive.'
      );
      return;
    }
    try {
      const dirHandle = await (window as any).showDirectoryPicker({ mode: 'readwrite' });
      selectedDirHandleRef.current = dirHandle;
      setSelectedFolderText(`Selected: ${dirHandle.name}`);
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        console.error('Folder picker error:', err);
      }
    }
  };

  // Cut PDF
  const handleCutPdf = async () => {
    if (!fileInfo || parts.length === 0) return;
    if (!validation.isValid) {
      alert('Please correct errors in your page ranges before cutting.');
      return;
    }


    let effectiveUncertain: boolean;
    try {
      effectiveUncertain = resolveEffectiveUncertainty(splitMode, detectionSummary.isUncertain);
    } catch (err: any) {
      alert(err.message || 'Cannot cut PDF: Document uncertainty state is unverified.');
      return;
    }

    if (effectiveUncertain && !isBoundariesConfirmed) {
      alert('Please review and confirm unit page boundaries before cutting.');
      return;
    }

    const activeBuf = await getActiveBuffer();
    if (!activeBuf) {
      alert('Cannot access PDF document data. Please re-select the file.');
      return;
    }

    // Invalid ranges, unconfirmed boundaries, or missing buffers must not
    // consume a daily run. Verify access immediately before cutting starts.
    const access = await assertToolExecutionAccess('pdf-unit-cutter');
    if (!access.allowed) {
      alert(access.error || 'Authentication required. Please sign in or create an account to use this tool.');
      return;
    }

    setIsCuttingCancelled(false);
    isCuttingCancelledRef.current = false;

    try {
      const items = await dispatchCutExecution({
        buffer: activeBuf,
        parts,
        isValidRanges: validation.isValid,
        isUncertain: effectiveUncertain,
        isBoundariesConfirmed: Boolean(isBoundariesConfirmed),
        onProgress: (progress) => setProgressState(progress),
        shouldCancel: () => isCuttingCancelledRef.current,
      });

      if (!isCuttingCancelledRef.current) {
        setCompletionItems(items);
      }
    } catch (err: any) {
      if (!isCuttingCancelledRef.current) {
        console.error('Cutting execution error:', err);
        alert(`Splitting failed: ${err.message || err}`);
      }
    }
  };

  const handleDownloadAll = () => {
    if (!completionItems) return;
    const completed = completionItems.filter((i) => i.status === 'done' && i.bytes);
    completed.forEach((item, index) => {
      setTimeout(() => {
        if (item.bytes) {
          downloadFile(item.bytes, sanitizeDownloadFilename(item.filename, 'pdf'), 'pdf');
        }
      }, index * 250);
    });
  };

  const handleDownloadZip = async () => {
    if (!completionItems || !fileInfo) return;
    const completed = completionItems.filter((i) => i.status === 'done' && i.bytes);
    if (completed.length === 0) return;

    try {
      const items = completed.map((i) => ({
        filename: sanitizeDownloadFilename(i.filename, 'pdf'),
        bytes: i.bytes!,
      }));
      const zipBlob = await createZipBundle(items);
      const zipName = sanitizeDownloadFilename(fileInfo.name, 'zip', 'Units');
      downloadFile(zipBlob, zipName, 'zip');
    } catch (err: any) {
      alert(`Failed to create ZIP: ${err.message || err}`);
    }
  };

  const handleSaveToFolderDirectly = async () => {
    if (!completionItems) return;
    const completed = completionItems.filter((i) => i.status === 'done' && i.bytes);
    if (completed.length === 0) return;

    if (!isFolderSupported) {
      const proceedZip = window.confirm(
        'Direct folder saving requires the File System Access API (supported in desktop Chrome and Edge).\n\nWould you like to download all units as a ZIP archive instead?'
      );
      if (proceedZip) {
        await handleDownloadZip();
      }
      return;
    }

    try {
      const items = completed.map((i) => ({
        filename: i.filename,
        bytes: i.bytes!,
      }));

      const result = await saveFilesToDirectory(
        items,
        async (conflictFile) => {
          const replace = window.confirm(
            `A file named "${conflictFile}" already exists in the selected folder.\nClick OK to replace it, or Cancel to rename it.`
          );
          return replace ? 'replace' : 'rename';
        },
        selectedDirHandleRef.current
      );

      if (result.dirHandle) {
        selectedDirHandleRef.current = result.dirHandle;
        if (result.dirHandle.name) {
          setSelectedFolderText(`Selected: ${result.dirHandle.name}`);
        }
      }

      if (result.errors.length === 0) {
        alert(`Successfully saved ${result.savedCount} unit PDF(s) directly to your folder!`);
      } else {
        const errorDetails = result.errors.map((e) => `• ${e}`).join('\n');
        alert(
          `Saved ${result.savedCount} of ${items.length} file(s).\n\nThe following error(s) occurred:\n${errorDetails}`
        );
      }
    } catch (err: any) {
      if (err.name !== 'AbortError') {
        alert(`Folder save error: ${err.message || err}`);
      }
    }
  };

  const handleExportProject = () => {
    if (!fileInfo || parts.length === 0) return;
    exportProjectFile(fileInfo.name, fileInfo.totalPages, parts);
  };

  const handleImportProjectClick = () => {
    projectInputRef.current?.click();
  };

  const handleProjectFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      const project = await importProjectFile(file);
      setParts(project.parts);
      setOriginalParts(JSON.parse(JSON.stringify(project.parts)));
      setIsBoundariesConfirmed(false);
      alert(`Loaded project with ${project.parts.length} unit definitions.`);
    } catch (err: any) {
      alert(`Failed to load project: ${err.message || err}`);
    } finally {
      if (projectInputRef.current) projectInputRef.current.value = '';
    }
  };

  return (
    <ToolLayout tool={tool}>
      <div className="space-y-8">
        {/* Hidden project file input */}
        <input
          ref={projectInputRef}
          type="file"
          accept=".json,application/json"
          onChange={handleProjectFileChange}
          className="hidden"
        />

        {/* Step 1: Upload Zone or Batch Queue if no single file loaded */}
        {!fileInfo && batchJobs.length === 0 ? (
          <div className="space-y-4">
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingOver(true);
              }}
              onDragLeave={() => setIsDraggingOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingOver(false);
                if (e.dataTransfer.files?.length) {
                  handleFilesSelect(e.dataTransfer.files);
                }
              }}
              className={`rounded-md border-2 border-dashed p-8 md:p-12 text-center transition-colors ${
                isDraggingOver
                  ? 'border-brand bg-brand/5'
                  : 'border-border bg-surface hover:border-brand/60'
              }`}
            >
              <div className="max-w-md mx-auto space-y-4">
                <div className="w-12 h-12 mx-auto rounded-md bg-paper border border-border text-brand flex items-center justify-center">
                  <UploadCloud size={32} />
                </div>
                <div>
                  <h3 className="text-xl font-bold text-ink">
                    Upload Your Textbook or Document(s)
                  </h3>
                  <p className="text-sm text-ink mt-1">
                    Select or drag 1 PDF for single-document mode, or multiple PDFs (3, 5, 10+) for batch cutting.
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
                  <label className="px-5 py-2.5 rounded-md bg-brand hover:bg-brand/90 text-brand-fg font-semibold text-sm cursor-pointer inline-flex items-center gap-2 transition-colors">
                    Choose PDF Document(s)
                    <input
                      type="file"
                      multiple
                      accept=".pdf,application/pdf"
                      onChange={(e) => {
                        if (e.target.files?.length) handleFilesSelect(e.target.files);
                      }}
                      className="hidden"
                    />
                  </label>

                  <button
                    onClick={handleLoadSample}
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-surface hover:bg-paper border border-border text-ink text-sm font-semibold transition-colors"
                  >
                    <BookOpen size={16} className="text-brand" />
                    <span>Try with Sample Textbook</span>
                  </button>

                  <Link
                    href="/tools/pdf-unit-cutter/review"
                    className="inline-flex items-center gap-2 px-4 py-2.5 rounded-md bg-paper hover:bg-surface border border-border text-ink text-sm font-semibold transition-colors"
                    title="Batch evaluation and supervised feedback across folders of PDFs"
                  >
                    <ShieldCheck size={16} className="text-brand" />
                    <span>Review & Learning Mode</span>
                  </Link>
                </div>

                <p className="text-xs text-muted pt-3">
                  Sample: &ldquo;Biology Grade 10.pdf&rdquo; with Units 1–3, TOC, and front matter.
                </p>
              </div>
            </div>
          </div>
        ) : !fileInfo && batchJobs.length > 0 ? (
          /* Batch Queue Mode */
          <div className="space-y-6">
            <div className="p-5 rounded-md bg-surface border border-border shadow-subtle space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="font-bold text-base text-ink">
                    Batch PDF Queue ({batchJobs.length} {batchJobs.length === 1 ? 'file' : 'files'})
                  </h3>
                  <p className="text-xs text-muted">
                    Overall Progress: {overallBatchProgress}% ·{' '}
                    {batchJobs.filter((j) => j.status === 'done').length} done,{' '}
                    {batchJobs.filter((j) => j.status === 'ready').length} ready
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="px-3 py-2 rounded-md bg-paper hover:bg-surface border border-border text-ink text-xs font-semibold cursor-pointer inline-flex items-center gap-1.5">
                    <Plus size={14} />
                    Add PDFs
                    <input
                      type="file"
                      multiple
                      accept=".pdf,application/pdf"
                      onChange={(e) => {
                        if (e.target.files?.length) handleFilesSelect(e.target.files);
                      }}
                      className="hidden"
                    />
                  </label>

                  {batchJobs.some((j) => j.status === 'queued') && (
                    <button
                      onClick={handleStartBatchAnalysis}
                      disabled={isBatchAnalyzing}
                      className="px-3 py-2 rounded-md bg-brand hover:bg-brand/90 text-brand-fg text-xs font-semibold disabled:opacity-50 inline-flex items-center gap-1.5"
                    >
                      {isBatchAnalyzing ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />}
                      Analyze Queued
                    </button>
                  )}

                  {batchJobs.some((j) => j.status === 'ready') && (
                    <button
                      onClick={handleStartBatchCut}
                      disabled={isBatchCutting}
                      className="px-3 py-2 rounded-md bg-brand hover:bg-brand/90 text-brand-fg text-xs font-semibold disabled:opacity-50 inline-flex items-center gap-1.5"
                    >
                      {isBatchCutting ? <Loader2 size={14} className="animate-spin" /> : <Scissors size={14} />}
                      Cut Ready PDFs
                    </button>
                  )}

                  {(isBatchAnalyzing || isBatchCutting) && (
                    <button
                      onClick={handleCancelAllBatch}
                      className="px-3 py-2 rounded-md bg-red-500/10 hover:bg-red-500/20 text-red-600 text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <XCircle size={14} />
                      Cancel Batch
                    </button>
                  )}

                  {batchJobs.some((j) => j.status === 'done') && (
                    <button
                      onClick={handleDownloadCombinedZip}
                      className="px-3 py-2 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                    >
                      <FolderDown size={14} />
                      Download Combined ZIP
                    </button>
                  )}

                  <button
                    onClick={handleResetBatch}
                    className="px-3 py-2 rounded-md bg-paper hover:bg-surface border border-border text-ink text-xs font-semibold inline-flex items-center gap-1.5"
                  >
                    <RotateCcw size={14} />
                    Clear Batch
                  </button>
                </div>
              </div>

              <div className="w-full h-2 bg-paper rounded-full overflow-hidden border border-border">
                <div
                  className="h-full bg-brand transition-all duration-300"
                  style={{ width: `${overallBatchProgress}%` }}
                />
              </div>

              {batchError && (
                <div className="p-3 rounded-md bg-red-500/10 border border-red-500/30 text-red-700 text-xs flex items-center gap-2">
                  <AlertTriangle size={14} className="shrink-0" />
                  <span>{batchError}</span>
                </div>
              )}
            </div>

            <div className="space-y-2">
              {batchJobs.map((job) => (
                <div
                  key={job.id}
                  className="p-4 rounded-md bg-surface border border-border flex flex-wrap items-center justify-between gap-4"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2">
                      <FileText size={16} className="text-brand shrink-0" />
                      <span className="font-semibold text-sm text-ink truncate">{job.file.name}</span>
                      <span className="px-2 py-0.5 rounded text-[11px] font-semibold uppercase bg-paper border border-border text-ink">
                        {job.status}
                      </span>
                      {job.isUncertain && job.status === 'ready' && !job.isBoundariesConfirmed && (
                        <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-amber-500/10 text-amber-700">
                          Review Recommended
                        </span>
                      )}
                      {job.isExtractionIncomplete && (
                        <span className="px-2 py-0.5 rounded text-[11px] font-semibold bg-red-500/10 text-red-700">
                          Incomplete Extraction ({job.failedPages?.length ?? 0} failed)
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-muted">
                      {job.pageCount > 0 ? `${job.pageCount} pages` : 'Pending inspection'}
                      {job.parts.length > 0 ? ` · ${job.parts.length} units detected` : ''}
                      {job.error ? ` · Error: ${job.error}` : ''}
                    </div>
                    <div className="w-full max-w-md h-1.5 bg-paper rounded-full overflow-hidden">
                      <div
                        className="h-full bg-brand transition-all duration-200"
                        style={{ width: `${job.progress}%` }}
                      />
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {job.status === 'ready' && (
                      <button
                        onClick={() => setReviewingJobId(reviewingJobId === job.id ? null : job.id)}
                        className="px-3 py-1.5 rounded-md bg-paper hover:bg-surface border border-border text-ink text-xs font-semibold"
                      >
                        {reviewingJobId === job.id ? 'Close Review' : 'Review Chapters'}
                      </button>
                    )}

                    {(job.status === 'queued' ||
                      job.status === 'analyzing' ||
                      job.status === 'ready' ||
                      job.status === 'cutting') && (
                      <button
                        onClick={() => handleCancelBatchJob(job.id)}
                        className="px-3 py-1.5 rounded-md bg-red-500/10 hover:bg-red-500/20 text-red-600 text-xs font-semibold"
                      >
                        Cancel
                      </button>
                    )}

                    {job.status === 'done' && (
                      <button
                        onClick={() => handleDownloadJobZip(job)}
                        className="px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Download size={14} />
                        ZIP ({job.slices.length})
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>

            {reviewingJob && (
              <div className="p-5 rounded-md bg-surface border border-brand/40 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h4 className="font-bold text-sm text-ink">
                      Chapter Boundary Review: {reviewingJob.file.name}
                    </h4>
                    <p className="text-xs text-muted">
                      Adjust unit names or page ranges independently for this PDF before cutting.
                    </p>
                  </div>
                  <button
                    onClick={() => {
                      if (reviewingValidation && !reviewingValidation.isValid) return;
                      updateBatchJob({ ...reviewingJob, isBoundariesConfirmed: true });
                      setReviewingJobId(null);
                    }}
                    disabled={Boolean(reviewingValidation && !reviewingValidation.isValid)}
                    className="px-3 py-1.5 rounded-md bg-brand text-brand-fg text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
                  >
                    <CheckCircle2 size={14} />
                    Confirm Boundaries
                  </button>
                </div>

                {reviewingJob.isExtractionIncomplete && (
                  <div className="p-3 rounded-md bg-amber-500/10 border border-amber-500/30 text-amber-800 text-xs flex items-center gap-2">
                    <AlertTriangle size={14} className="shrink-0" />
                    <span>
                      Text extraction was incomplete ({reviewingJob.failedPages?.length ?? 0} failed page(s):{' '}
                      {reviewingJob.failedPages?.join(', ')}). Please verify chapter boundaries before cutting.
                    </span>
                  </div>
                )}

                {reviewingValidation && (!reviewingValidation.isValid || reviewingValidation.warnings.length > 0) && (
                  <div className="p-3 rounded-md bg-red-500/10 border border-red-500/30 text-red-700 text-xs space-y-1">
                    {reviewingValidation.errors.map((err, idx) => (
                      <div key={`err-${idx}`} className="flex items-center gap-1.5">
                        <AlertTriangle size={13} className="shrink-0" />
                        <span>{err}</span>
                      </div>
                    ))}
                    {reviewingValidation.warnings.map((warn, idx) => (
                      <div key={`warn-${idx}`} className="flex items-center gap-1.5 text-amber-700">
                        <AlertTriangle size={13} className="shrink-0" />
                        <span>{warn}</span>
                      </div>
                    ))}
                  </div>
                )}

                <div className="space-y-2 max-h-72 overflow-y-auto">
                  {reviewingJob.parts.map((part) => (
                    <div
                      key={part.id}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center rounded-md border border-border bg-paper p-2.5 text-xs"
                    >
                      <input
                        type="text"
                        value={part.title}
                        aria-label={`Title for ${part.title}`}
                        onChange={(e) =>
                          updateBatchJob({
                            ...reviewingJob,
                            isBoundariesConfirmed: false,
                            parts: reviewingJob.parts.map((p) =>
                              p.id === part.id ? { ...p, title: e.target.value } : p,
                            ),
                          })
                        }
                        className="sm:col-span-6 rounded border border-border bg-surface px-2 py-1 text-ink"
                      />
                      <input
                        type="number"
                        min={1}
                        max={reviewingJob.pageCount}
                        value={part.startPage}
                        aria-label={`Start page for ${part.title}`}
                        onChange={(e) =>
                          updateBatchJob({
                            ...reviewingJob,
                            isBoundariesConfirmed: false,
                            parts: reviewingJob.parts.map((p) =>
                              p.id === part.id
                                ? { ...p, startPage: Math.max(1, Number(e.target.value) || 1) }
                                : p,
                            ),
                          })
                        }
                        className="sm:col-span-3 rounded border border-border bg-surface px-2 py-1 text-ink"
                      />
                      <input
                        type="number"
                        min={1}
                        max={reviewingJob.pageCount}
                        value={part.endPage}
                        aria-label={`End page for ${part.title}`}
                        onChange={(e) =>
                          updateBatchJob({
                            ...reviewingJob,
                            isBoundariesConfirmed: false,
                            parts: reviewingJob.parts.map((p) =>
                              p.id === part.id
                                ? {
                                    ...p,
                                    endPage: Math.min(
                                      reviewingJob.pageCount,
                                      Math.max(p.startPage, Number(e.target.value) || p.startPage),
                                    ),
                                  }
                                : p,
                            ),
                          })
                        }
                        className="sm:col-span-3 rounded border border-border bg-surface px-2 py-1 text-ink"
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : fileInfo ? (
          /* Step 2: File Loaded - Inspection & Control Bar */
          <div className="space-y-6">
            {/* File Info Bar */}
            <div className="p-5 rounded-md bg-surface border border-border shadow-subtle flex flex-wrap items-center justify-between gap-4 relative overflow-hidden">
              <div className="flex items-center gap-3.5 min-w-0">
                <div className="w-10 h-10 rounded-md bg-paper border border-border text-brand flex items-center justify-center shrink-0">
                  <FileText size={22} />
                </div>
                <div className="min-w-0">
                  <h3 className="font-bold text-base text-ink truncate">
                    {fileInfo.name}
                  </h3>
                  <div className="flex items-center gap-3 text-xs text-ink mt-0.5">
                    <span>{fileInfo.totalPages} total pages</span>
                    <span>•</span>
                    <span>{(fileInfo.size / (1024 * 1024)).toFixed(2)} MB</span>
                    {fileInfo.isScanned && (
                      <>
                        <span>•</span>
                        <span className="text-amber-500 font-medium">Scanned document</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {parts.length === 0 && (
                  <>
                    <button
                      onClick={handleAnalyze}
                      disabled={isAnalyzing || isCancellingAnalysis}
                      className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-brand hover:bg-brand/90 text-brand-fg text-xs md:text-sm font-semibold disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <Sparkles size={16} />
                      <span>
                        {isCancellingAnalysis
                          ? 'Cancelling...'
                          : isAnalyzing
                          ? analysisProgress.stage === 'detecting'
                            ? `Scanning headings (${analysisProgress.current}/${analysisProgress.total})...`
                            : `Extracting (${analysisProgress.current}/${analysisProgress.total})...`
                          : 'Analyze & Detect Units'}
                      </span>
                    </button>
                    <button
                      onClick={handleManualMode}
                      className="px-3.5 py-2 rounded-md bg-surface border border-border hover:bg-paper text-ink text-xs md:text-sm font-semibold transition-colors cursor-pointer"
                    >
                      Manual Split
                    </button>
                  </>
                )}
                <button
                  onClick={handleRemoveFile}
                  className="px-3 py-1.5 rounded-md text-muted hover:text-accent border border-border hover:bg-paper text-xs font-semibold transition-colors cursor-pointer"
                >
                  Change File
                </button>
              </div>
            </div>

            {/* Multilingual Support & Language Detection Toolbar */}
            <div className="p-4 rounded-md bg-paper border border-border flex flex-wrap items-center justify-between gap-3 text-xs">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5 font-semibold text-ink">
                  <Languages size={16} className="text-brand shrink-0" />
                  <span>Document Language:</span>
                </div>
                <select
                  value={selectedLanguage}
                  onChange={(e) => setSelectedLanguage(e.target.value as any)}
                  className="px-2.5 py-1.5 rounded-md border border-border bg-surface text-ink font-medium focus:border-brand focus:outline-hidden"
                >
                  <option value="auto">Auto Detect (All 10 Languages)</option>
                  <option value="en">English (English)</option>
                  <option value="am">Amharic (አማርኛ)</option>
                  <option value="om">Afaan Oromo (Afaan Oromoo)</option>
                  <option value="ti">Tigrinya (ትግርኛ)</option>
                  <option value="ar">Arabic (العربية)</option>
                  <option value="fr">French (Français)</option>
                  <option value="es">Spanish (Español)</option>
                  <option value="sw">Swahili (Kiswahili)</option>
                  <option value="hi">Hindi (हिन्दी)</option>
                  <option value="zh">Simplified Chinese (简体中文)</option>
                </select>

                {detectedLanguage && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium bg-brand/10 text-brand border border-brand/20">
                    <CheckCircle2 size={13} className="shrink-0" />
                    <span>
                      Detected: {SUPPORTED_LANGUAGES[detectedLanguage.code].name} ({SUPPORTED_LANGUAGES[detectedLanguage.code].nativeName}) • {detectedLanguage.confidence} Confidence
                    </span>
                  </span>
                )}
              </div>

              <span className="text-[11px] text-muted hidden md:inline">
                Supports English, Amharic, Oromo, Tigrinya, Arabic, French, Spanish, Swahili, Hindi &amp; Chinese
              </span>
            </div>

            {/* Scanned Document Alert & OCR Trigger */}
            {fileInfo.isScanned && parts.length === 0 && (
              <div className="p-4 rounded-md bg-amber-500/10 border border-amber-500/30 flex flex-col md:flex-row items-start md:items-center justify-between gap-4 text-xs text-amber-800 dark:text-amber-200">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                  <div className="space-y-1">
                    <span className="font-bold block">Scanned / Image-Based PDF Detected</span>
                    <p className="text-muted">
                      {selectedLanguage === 'om'
                        ? 'Tesseract OCR does not have an official model for Afaan Oromo. Scanned OCR is not supported, but searchable PDFs and Manual Split are fully functional.'
                        : 'This PDF has very few selectable text characters. Select your document language above to run client-side OCR text recognition, or use Manual Split.'}
                    </p>
                    {selectedLanguage !== 'en' && selectedLanguage !== 'om' && (
                      <label className="flex items-center gap-1.5 pt-1 cursor-pointer text-ink font-medium">
                        <input
                          type="checkbox"
                          checked={includeBilingualEnglish}
                          onChange={(e) => setIncludeBilingualEnglish(e.target.checked)}
                          className="rounded border-border text-brand focus:ring-brand"
                        />
                        <span>Enable bilingual mixed-language OCR (+ English)</span>
                      </label>
                    )}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  {selectedLanguage !== 'om' && (
                    <button
                      type="button"
                      onClick={handleRunOcr}
                      disabled={isOcrProcessing}
                      className="px-3.5 py-2 rounded-md bg-brand hover:bg-brand/90 text-brand-fg font-semibold transition-colors cursor-pointer disabled:opacity-50"
                    >
                      {isOcrProcessing ? 'Running OCR...' : 'Run OCR Recognition'}
                    </button>
                  )}
                  {isOcrProcessing && (
                    <button
                      type="button"
                      onClick={() => {
                        isOcrCancelledRef.current = true;
                      }}
                      className="px-3 py-2 rounded-md bg-surface border border-border text-accent hover:bg-paper font-semibold transition-colors cursor-pointer"
                    >
                      Cancel OCR
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Analysis In-Progress Banner */}
            {isAnalyzing && (
              <div className="p-6 rounded-md bg-surface border border-border shadow-subtle space-y-3">
                <div className="flex justify-between items-center text-sm font-semibold">
                  <span className="text-brand flex items-center gap-2">
                    <Loader2 className="w-4 h-4 animate-spin text-brand shrink-0" />
                    <span>
                      {isCancellingAnalysis
                        ? 'Cancelling analysis and releasing document resources...'
                        : analysisProgress.stage === 'extracting'
                        ? 'Extracting document text page-by-page...'
                        : 'Scanning page headings & Table of Contents...'}
                    </span>
                  </span>
                  <div className="flex items-center gap-3">
                    <span className="text-muted text-xs sm:text-sm">
                      {isCancellingAnalysis
                        ? 'Stopping...'
                        : `Page ${analysisProgress.current} of ${analysisProgress.total}`}
                    </span>
                    <button
                      type="button"
                      onClick={handleCancelAnalysis}
                      disabled={isCancellingAnalysis}
                      className="px-2.5 py-1 text-xs font-medium rounded border border-border bg-paper hover:bg-surface text-danger transition-colors flex items-center gap-1 cursor-pointer disabled:opacity-50"
                      title="Cancel document analysis"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>{isCancellingAnalysis ? 'Cancelling...' : 'Cancel'}</span>
                    </button>
                  </div>
                </div>
                <div className="w-full h-2 rounded-full bg-paper overflow-hidden border border-border">
                  <div
                    className="h-full bg-brand rounded-full transition-all duration-300"
                    style={{
                      width:
                        analysisProgress.stage === 'extracting'
                          ? `${(analysisProgress.current / Math.max(1, analysisProgress.total)) * 75}%`
                          : `${75 + (analysisProgress.current / Math.max(1, analysisProgress.total)) * 25}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {/* Incomplete Extraction Warning Banner */}
            {hasAnalyzed && !isAnalyzing && detectionSummary.isUncertain && detectionSummary.uncertaintyReason?.includes('extraction failed') && (
              <div className="p-4 rounded-md bg-amber-500/10 border border-amber-500/30 text-xs space-y-2.5">
                <div className="flex items-start gap-2.5 text-amber-700 dark:text-amber-400">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                  <div>
                    <span className="font-semibold text-ink block">Incomplete Document Extraction Detected</span>
                    <p className="mt-0.5 text-muted">
                      {detectionSummary.uncertaintyReason}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 pt-1 pl-6">
                  <button
                    onClick={handleAnalyze}
                    disabled={isAnalyzing || isCancellingAnalysis}
                    className="px-3 py-1.5 rounded bg-brand text-brand-fg font-medium hover:bg-brand/90 transition-colors cursor-pointer"
                  >
                    Retry Analysis
                  </button>
                  <button
                    onClick={handleManualMode}
                    className="px-3 py-1.5 rounded border border-border bg-surface hover:bg-paper text-ink font-medium transition-colors cursor-pointer"
                  >
                    Switch to Manual Split
                  </button>
                </div>
              </div>
            )}

            {/* Zero Units Detected Fallback & Recovery Banner */}
            {hasAnalyzed && parts.length === 0 && !isAnalyzing && !fileInfo.isScanned && (
              <div className="p-4 rounded-md bg-paper border border-border flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 text-xs">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-brand shrink-0 mt-0.5" />
                  <div>
                    <span className="font-semibold text-ink block">No Top-Level Units or Chapters Automatically Detected</span>
                    <p className="text-muted mt-0.5">
                      This document does not match standard top-level Unit/Chapter heading conventions. You can split by custom page ranges using Manual Split mode.
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleManualMode}
                  className="px-3.5 py-2 rounded-md bg-brand hover:bg-brand/90 text-brand-fg font-semibold transition-colors cursor-pointer shrink-0"
                >
                  Switch to Manual Split
                </button>
              </div>
            )}

            {/* Step 3: Detected Units & Parts Table */}
            {parts.length > 0 && (
              <div className="space-y-4">
                {/* Natural-Language Extraction Instruction Assistant */}
                <InstructionBar
                  totalPages={fileInfo.totalPages}
                  detectedParts={parts}
                  hasFrontMatter={hasFrontMatter}
                  frontMatterRange={frontMatterRange}
                  onApplyResult={handleApplyInstruction}
                  onReset={handleResetInstruction}
                  isCustomized={isInstructionApplied}
                />

                <PartsTable
                  parts={parts}
                  originalParts={originalParts}
                  totalPages={fileInfo.totalPages}
                  originalFileName={fileInfo.name}
                  splitMode={splitMode}
                  setSplitMode={setSplitMode}
                  hierarchyLevel={hierarchyLevel}
                  onSelectHierarchy={handleSelectHierarchy}
                  level1Count={level1Parts.length}
                  level2Count={level2Parts.length}
                  overallConfidenceScore={overallConfidenceScore}
                  validation={validation}
                  hasFrontMatter={hasFrontMatter}
                  frontMatterRange={frontMatterRange}
                  selectedFolderText={selectedFolderText}
                  isFolderSupported={isFolderSupported}
                  onUpdatePart={handleUpdatePart}
                  onAddPart={handleAddPart}
                  onDuplicatePart={handleDuplicatePart}
                  onDeletePart={handleDeletePart}
                  onMovePart={handleMovePart}
                  onResetParts={handleResetParts}
                  onApplyAll={handleApplyAll}
                  onHandleFrontMatter={handleFrontMatter}
                  onPreviewPart={(part, initialPage) => {
                    setPreviewPart(part);
                    setPreviewInitialPage(initialPage);
                  }}
                  onDownloadSinglePart={handleDownloadSinglePart}
                  onChooseFolder={handleChooseFolder}
                  onCutPdf={() => setIsConfirmationOpen(true)}
                  onSaveProject={handleExportProject}
                  onLoadProject={handleImportProjectClick}
                  isUncertain={splitMode === 'manual' ? false : detectionSummary.isUncertain}
                  uncertaintyReason={detectionSummary.uncertaintyReason}
                  overallConfidence={detectionSummary.overallConfidence}
                  isBoundariesConfirmed={isBoundariesConfirmed}
                  onConfirmBoundaries={() => setIsBoundariesConfirmed(true)}
                />
              </div>
            )}
          </div>
        ) : null}

        {/* Canvas Page Preview Modal */}
        {previewPart && (
          <PdfPreviewModal
            part={previewPart}
            fileBuffer={fileBuffer}
            totalPages={fileInfo?.totalPages || 1}
            initialPage={previewInitialPage}
            onClose={() => {
              setPreviewPart(null);
              setPreviewInitialPage(undefined);
            }}
          />
        )}

        {/* Explicit Customer Confirmation Modal Before Cutting */}
        <CutConfirmationModal
          isOpen={isConfirmationOpen}
          parts={parts}
          totalPages={fileInfo?.totalPages || 1}
          originalFileSize={fileInfo?.size || 0}
          originalFileName={fileInfo?.name || 'Document'}
          onConfirm={() => {
            setIsConfirmationOpen(false);
            handleCutPdf();
          }}
          onClose={() => setIsConfirmationOpen(false)}
        />

        {/* Responsive Cutting Progress Modal */}
        <ProgressModal
          progressState={progressState}
          onCancel={() => {
            isCuttingCancelledRef.current = true;
            setIsCuttingCancelled(true);
            setProgressState((prev) => ({ ...prev, isCutting: false, isCancelled: true }));
          }}
        />

        {/* Completion Modal */}
        {completionItems && (
          <CompletionModal
            originalFileName={fileInfo?.name || 'Document'}
            completedItems={completionItems}
            onClose={() => setCompletionItems(null)}
            onDownloadAll={handleDownloadAll}
            onDownloadZip={handleDownloadZip}
            onSaveToFolder={handleSaveToFolderDirectly}
            isFolderSupported={isFolderSupported}
            onStartNew={() => {
              setCompletionItems(null);
              setParts([]);
              setFileInfo(null);
              setFileBuffer(null);
            }}
          />
        )}
      </div>
    </ToolLayout>
  );
}
