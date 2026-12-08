'use client';

import React, { useEffect, useState } from 'react';
import { useParams, notFound } from 'next/navigation';
import Link from 'next/link';
import {
  ALL_TOOLS,
  getToolBySlug
} from '@/config/tools';
import { ToolLayout } from '@/components/tools/ToolLayout';
import { PdfDropzone } from '@/components/common/PdfDropzone';
import { ProcessingProgress } from '@/components/common/ProcessingProgress';
import { ResultPanel, ResultFileItem } from '@/components/common/ResultPanel';
import { AnimatedDownloadButton } from '@/components/ui/AnimatedDownloadButton';
import { PdfThumbnailGrid } from '@/components/common/PdfThumbnailGrid';
import { AdSlot } from '@/components/ads/AdSlot';
import { getPdfJs, getPdfJsDocumentParams } from '@/lib/pdfReader';
import { downloadFile } from '@/lib/cutter';
import { sanitizeBaseName, sanitizeDownloadFilename } from '@/lib/downloadContract';
import {
  mergePdfs,
  organizePdfPages,
  splitPdfByRanges,
  splitPdfEveryNPages,
  removePdfPages,
  extractPdfPages,
  rotatePdf,
  addPageNumbersToPdf,
  addWatermarkToPdf,
  imagesToPdf,
  pdfToImages
} from '@/lib/pdfEngine';

import {
  FileText,
  Trash2,
  MoveUp,
  MoveDown,
  RotateCw,
  Check,
  Sparkles,
  Copy,
  Camera,
  Sliders,
  Layers,
  AlertTriangle,
  Info,
  CheckCircle2,
  Wrench,
  FileSearch,
  Table,
  Presentation,
  ShieldCheck,
  CheckSquare,
  FileSpreadsheet,
  ArrowRight
} from 'lucide-react';

// Specialized Tool Subcomponents
import { ProtectPdfTool } from '@/components/tools/ProtectPdfTool';
import { UnlockPdfTool } from '@/components/tools/UnlockPdfTool';
import { SignPdfTool } from '@/components/tools/SignPdfTool';
import { RedactPdfTool } from '@/components/tools/RedactPdfTool';
import { ComparePdfTool } from '@/components/tools/ComparePdfTool';
import { CropPdfTool } from '@/components/tools/CropPdfTool';
import { WatermarkPdfTool } from '@/components/tools/WatermarkPdfTool';
import { RotatePdfTool } from '@/components/tools/RotatePdfTool';
import { PageNumbersTool } from '@/components/tools/PageNumbersTool';
import { PdfFormsTool } from '@/components/tools/PdfFormsTool';
import { EditPdfTool } from '@/components/tools/EditPdfTool';
import { PdfToPdfaTool } from '@/components/tools/PdfToPdfaTool';
import { BatchPdfProcessingTool } from '@/components/tools/BatchPdfProcessingTool';
import {
  PdfMetadataEditorTool,
  FlattenPdfTool,
  PdfAccessibilityCheckerTool,
  ExtractImagesFromPdfTool,
  ChatWithPdfTool,
  AiHumanizerTool,
  AiWritingDetectorTool,
  AiPdfTranslatorTool,
} from '@/components/tools/ActivatedComingSoonTools';
import { ToolInstructionBar } from '@/components/tools/ToolInstructionBar';
import { OrganizePageConfig } from '@/lib/ai/toolPlanner';

// Modular Services
import { convertPdfToExcel, ExcelConversionResult } from '@/lib/tools/pdfToExcel';
import { convertPdfToWord } from '@/lib/tools/pdfToWord';
import { convertPdfToPowerPoint } from '@/lib/tools/pdfToPowerPoint';
import { preparePdfA } from '@/lib/tools/pdfToPdfA';
import { repairPdf, RepairPdfResult } from '@/lib/tools/repairPdf';
import { performPdfOcr, OcrResult } from '@/lib/tools/ocrPdf';
import { performPdfCompression, CompressResult } from '@/lib/tools/compressPdf';
import { detectPdfFormFields, fillPdfForm, FormFieldInfo } from '@/lib/tools/pdfForms';
import {
  convertExcelToPdf,
  convertWordToPdf,
  convertPowerPointToPdf,
  convertHtmlToPdf
} from '@/lib/tools/officeToPdf';
import {
  summarizePdfDocument,
  ChunkedSummaryResult,
  formatSummaryAsMarkdown,
  formatSummaryAsPlainText
} from '@/lib/tools/aiSummarizer';
import { translatePdfDocument, TranslationResult } from '@/lib/tools/translatePdf';
import {
  SUPPORTED_LANGUAGES_MATRIX
} from '@/lib/tools/translationProvider';
import { convertPdfToMarkdown, MarkdownResult } from '@/lib/tools/pdfToMarkdown';
import { compileScanFilesToPdf } from '@/lib/tools/scanToPdf';
import { getToolDefinition } from '@/lib/tools/toolRegistry';
import { normalizePdfInput } from '@/lib/pdfInputNormalizer';
import { assertToolExecutionAccess } from '@/lib/tools/clientAccess';
import { parsePdfPageSelectionInput, resolvePdfPageSelection } from '@/lib/tools/pdfPageSelection';

export default function UniversalToolPage() {
  const params = useParams();
  const slug = params?.slug as string;
  const tool = getToolBySlug(slug);

  // ----------------------------------------------------
  // REACT RULES OF HOOKS COMPLIANCE:
  // All hooks MUST execute unconditionally at the very top.
  // ----------------------------------------------------
  const [selectedFiles, setSelectedFiles] = useState<File[]>([]);
  const [fileBuffers, setFileBuffers] = useState<ArrayBuffer[]>([]);
  const [totalPages, setTotalPages] = useState<number>(0);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [progress, setProgress] = useState<number>(0);
  const [processingStatus, setProcessingStatus] = useState<string>('');
  const [resultFiles, setResultFiles] = useState<ResultFileItem[] | null>(null);

  // Tool-specific configuration states
  const [splitMode, setSplitMode] = useState<'ranges' | 'every-n'>('ranges');
  const [rangeInput, setRangeInput] = useState<string>('1-5, 6-10');
  const [everyN, setEveryN] = useState<number>(2);
  const [selectedPageNumbers, setSelectedPageNumbers] = useState<number[]>([]);
  const [rotateAngle, setRotateAngle] = useState<number>(90);
  const [numberPosition, setNumberPosition] = useState<'bottom-center' | 'bottom-right' | 'bottom-left' | 'top-right' | 'top-center'>('bottom-center');
  const [numberFormat, setNumberFormat] = useState<'number' | 'page-of-total'>('page-of-total');
  const [startNumber, setStartNumber] = useState<number>(1);
  const [watermarkText, setWatermarkText] = useState<string>('CONFIDENTIAL');
  const [watermarkOpacity, setWatermarkOpacity] = useState<number>(0.3);
  const [watermarkRotation, setWatermarkRotation] = useState<number>(45);
  const [compressLevel, setCompressLevel] = useState<'low' | 'balanced' | 'strong'>('balanced');
  const [accurateCompressStats, setAccurateCompressStats] = useState<CompressResult | null>(null);
  const [ocrLanguage, setOcrLanguage] = useState<'eng' | 'amh'>('eng');
  const [ocrResult, setOcrResult] = useState<OcrResult | null>(null);
  const [formFields, setFormFields] = useState<FormFieldInfo[] | null>(null);
  const [formValues, setFormValues] = useState<Record<string, string | boolean>>({});
  const [hasScannedFormNotice, setHasScannedFormNotice] = useState<boolean>(false);
  const [xfaNotice, setXfaNotice] = useState<string | null>(null);
  const [repairDiagnostic, setRepairDiagnostic] = useState<RepairPdfResult | null>(null);
  const [aiSummary, setAiSummary] = useState<ChunkedSummaryResult | null>(null);
  const [aiMarkdown, setAiMarkdown] = useState<MarkdownResult | null>(null);
  const [targetLang, setTargetLang] = useState<string>('amh');
  const [translationResult, setTranslationResult] = useState<TranslationResult | null>(null);
  const [excelResult, setExcelResult] = useState<ExcelConversionResult | null>(null);
  const [organizeConfigs, setOrganizeConfigs] = useState<OrganizePageConfig[]>([]);
  const [pdfToJpgScope, setPdfToJpgScope] = useState<'all' | 'single' | 'range' | 'custom'>('all');
  const [pdfToJpgPages, setPdfToJpgPages] = useState<number[]>([]);
  const [pdfToJpgPageInput, setPdfToJpgPageInput] = useState<string>('');
  const [pdfToJpgScale, setPdfToJpgScale] = useState<1.0 | 1.5 | 2.0 | 3.0>(1.5);
  const [pdfToJpgFormat, setPdfToJpgFormat] = useState<'jpeg' | 'png'>('jpeg');
  const [pdfToWordScope, setPdfToWordScope] = useState<'all' | 'single' | 'range' | 'custom'>('all');
  const [pdfToWordPages, setPdfToWordPages] = useState<number[]>([]);
  const [pdfToWordPageInput, setPdfToWordPageInput] = useState<string>('');
  const [pdfToExcelScope, setPdfToExcelScope] = useState<'all' | 'single' | 'range' | 'custom'>('all');
  const [pdfToExcelPages, setPdfToExcelPages] = useState<number[]>([]);
  const [pdfToExcelPageInput, setPdfToExcelPageInput] = useState<string>('');
  const [pdfToPowerPointScope, setPdfToPowerPointScope] = useState<'all' | 'single' | 'range' | 'custom'>('all');
  const [pdfToPowerPointPages, setPdfToPowerPointPages] = useState<number[]>([]);
  const [pdfToPowerPointPageInput, setPdfToPowerPointPageInput] = useState<string>('');
  const [pageSelectionErrors, setPageSelectionErrors] = useState<Record<string, string>>({});

  type PageSelectionToolId = 'pdf-to-jpg' | 'pdf-to-word' | 'pdf-to-excel' | 'pdf-to-powerpoint';
  const updatePageSelectionInput = (toolId: PageSelectionToolId, input: string) => {
    let pages: number[] | undefined;
    try {
      pages = parsePdfPageSelectionInput(input, totalPages, toolId);
      setPageSelectionErrors((previous) => ({ ...previous, [toolId]: '' }));
    } catch (cause) {
      setPageSelectionErrors((previous) => ({
        ...previous,
        [toolId]: cause instanceof Error ? cause.message : 'Invalid page selection.',
      }));
      pages = [];
    }

    const scope = pages === undefined ? 'all' : 'custom';
    if (toolId === 'pdf-to-jpg') {
      setPdfToJpgScope(scope); setPdfToJpgPages(pages || []); setPdfToJpgPageInput(input);
    } else if (toolId === 'pdf-to-word') {
      setPdfToWordScope(scope); setPdfToWordPages(pages || []); setPdfToWordPageInput(input);
    } else if (toolId === 'pdf-to-excel') {
      setPdfToExcelScope(scope); setPdfToExcelPages(pages || []); setPdfToExcelPageInput(input);
    } else {
      setPdfToPowerPointScope(scope); setPdfToPowerPointPages(pages || []); setPdfToPowerPointPageInput(input);
    }
  };

  // Revalidate typed page selections whenever the PDF page count changes.
  // Users can type a selection while the upload is still being analyzed; a
  // temporary "page 2 is out of range" error must not remain after page count loads.
  useEffect(() => {
    const selections: Array<{ toolId: PageSelectionToolId; input: string }> = [
      { toolId: 'pdf-to-jpg', input: pdfToJpgPageInput },
      { toolId: 'pdf-to-word', input: pdfToWordPageInput },
      { toolId: 'pdf-to-excel', input: pdfToExcelPageInput },
      { toolId: 'pdf-to-powerpoint', input: pdfToPowerPointPageInput },
    ];

    for (const { toolId, input } of selections) {
      if (!input.trim()) continue;
      try {
        const pages = parsePdfPageSelectionInput(input, totalPages, toolId);
        setPageSelectionErrors((previous) => ({ ...previous, [toolId]: '' }));
        const scope = pages === undefined ? 'all' : 'custom';
        const selectedPages = pages || [];
        if (toolId === 'pdf-to-jpg') {
          setPdfToJpgScope(scope); setPdfToJpgPages(selectedPages);
        } else if (toolId === 'pdf-to-word') {
          setPdfToWordScope(scope); setPdfToWordPages(selectedPages);
        } else if (toolId === 'pdf-to-excel') {
          setPdfToExcelScope(scope); setPdfToExcelPages(selectedPages);
        } else {
          setPdfToPowerPointScope(scope); setPdfToPowerPointPages(selectedPages);
        }
      } catch (cause) {
        setPageSelectionErrors((previous) => ({
          ...previous,
          [toolId]: cause instanceof Error ? cause.message : 'Invalid page selection.',
        }));
        if (toolId === 'pdf-to-jpg') setPdfToJpgPages([]);
        else if (toolId === 'pdf-to-word') setPdfToWordPages([]);
        else if (toolId === 'pdf-to-excel') setPdfToExcelPages([]);
        else setPdfToPowerPointPages([]);
      }
    }
  }, [
    totalPages,
    pdfToJpgPageInput,
    pdfToWordPageInput,
    pdfToExcelPageInput,
    pdfToPowerPointPageInput,
  ]);

  const validateSuggestedPageSelection = (
    toolId: PageSelectionToolId,
    scope: 'all' | 'single' | 'range' | 'custom',
    pages: number[]
  ): boolean => {
    if (scope === 'all') {
      setPageSelectionErrors((previous) => ({ ...previous, [toolId]: '' }));
      return true;
    }
    try {
      resolvePdfPageSelection(pages, totalPages, toolId);
      setPageSelectionErrors((previous) => ({ ...previous, [toolId]: '' }));
      return true;
    } catch (cause) {
      setPageSelectionErrors((previous) => ({
        ...previous,
        [toolId]: cause instanceof Error ? cause.message : 'Invalid page selection from the instruction.',
      }));
      return false;
    }
  };

  if (!tool || tool.isHidden) {
    notFound();
  }

  if (tool.id === 'batch-pdf-processing') {
    return (
      <ToolLayout tool={tool}>
        <div className="max-w-4xl mx-auto space-y-6">
          <AdSlot placement="banner" className="mb-2" />
          <BatchPdfProcessingTool />
          <AdSlot placement="banner" className="mt-6" />
        </div>
      </ToolLayout>
    );
  }

  if (tool.id === 'pdf-metadata-editor') {
    return <ToolLayout tool={tool}><PdfMetadataEditorTool /></ToolLayout>;
  }

  if (tool.id === 'flatten-pdf') {
    return <ToolLayout tool={tool}><FlattenPdfTool /></ToolLayout>;
  }

  if (tool.id === 'pdf-accessibility-checker') {
    return <ToolLayout tool={tool}><PdfAccessibilityCheckerTool /></ToolLayout>;
  }

  if (tool.id === 'extract-images-from-pdf') {
    return <ToolLayout tool={tool}><ExtractImagesFromPdfTool /></ToolLayout>;
  }

  if (tool.id === 'chat-with-pdf') {
    return <ToolLayout tool={tool}><ChatWithPdfTool /></ToolLayout>;
  }

  if (tool.id === 'ai-humanizer') {
    return <ToolLayout tool={tool}><AiHumanizerTool /></ToolLayout>;
  }

  if (tool.id === 'ai-writing-detector') {
    return <ToolLayout tool={tool}><AiWritingDetectorTool /></ToolLayout>;
  }

  if (tool.id === 'ai-pdf-translator') {
    return <ToolLayout tool={tool}><AiPdfTranslatorTool /></ToolLayout>;
  }

  if (tool.id === 'secure-pdf-redaction') {
    return <ToolLayout tool={tool}><RedactPdfTool toolId="secure-pdf-redaction" /></ToolLayout>;
  }

  // Dedicated security and specialized tools rendered after hooks execute
  if (tool.id === 'protect-pdf') {
    return (
      <ToolLayout tool={tool}>
        <div className="max-w-4xl mx-auto space-y-6">
          <AdSlot placement="banner" className="mb-2" />
          <ProtectPdfTool />
          <AdSlot placement="banner" className="mt-6" />
        </div>
      </ToolLayout>
    );
  }

  if (tool.id === 'unlock-pdf') {
    return (
      <ToolLayout tool={tool}>
        <div className="max-w-4xl mx-auto space-y-6">
          <AdSlot placement="banner" className="mb-2" />
          <UnlockPdfTool />
          <AdSlot placement="banner" className="mt-6" />
        </div>
      </ToolLayout>
    );
  }

  if (tool.id === 'sign-pdf') {
    return (
      <ToolLayout tool={tool}>
        <div className="max-w-4xl mx-auto space-y-6">
          <AdSlot placement="banner" className="mb-2" />
          <SignPdfTool />
          <AdSlot placement="banner" className="mt-6" />
        </div>
      </ToolLayout>
    );
  }

  if (tool.id === 'redact-pdf') {
    return (
      <ToolLayout tool={tool}>
        <div className="max-w-4xl mx-auto space-y-6">
          <AdSlot placement="banner" className="mb-2" />
          <RedactPdfTool />
          <AdSlot placement="banner" className="mt-6" />
        </div>
      </ToolLayout>
    );
  }

  if (tool.id === 'compare-pdf') {
    return (
      <ToolLayout tool={tool}>
        <div className="max-w-4xl mx-auto space-y-6">
          <AdSlot placement="banner" className="mb-2" />
          <ComparePdfTool />
          <AdSlot placement="banner" className="mt-6" />
        </div>
      </ToolLayout>
    );
  }

  if (tool.id === 'crop-pdf') {
    return (
      <ToolLayout tool={tool}>
        <div className="max-w-4xl mx-auto space-y-6">
          <AdSlot placement="banner" className="mb-2" />
          <CropPdfTool />
          <AdSlot placement="banner" className="mt-6" />
        </div>
      </ToolLayout>
    );
  }

  if (tool.id === 'add-watermark') {
    return (
      <ToolLayout tool={tool}>
        <div className="max-w-4xl mx-auto space-y-6">
          <AdSlot placement="banner" className="mb-2" />
          <WatermarkPdfTool />
          <AdSlot placement="banner" className="mt-6" />
        </div>
      </ToolLayout>
    );
  }

  if (tool.id === 'rotate-pdf') {
    return (
      <ToolLayout tool={tool}>
        <div className="max-w-4xl mx-auto space-y-6">
          <AdSlot placement="banner" className="mb-2" />
          <RotatePdfTool />
          <AdSlot placement="banner" className="mt-6" />
        </div>
      </ToolLayout>
    );
  }

  if (tool.id === 'add-page-numbers') {
    return (
      <ToolLayout tool={tool}>
        <div className="max-w-4xl mx-auto space-y-6">
          <AdSlot placement="banner" className="mb-2" />
          <PageNumbersTool />
          <AdSlot placement="banner" className="mt-6" />
        </div>
      </ToolLayout>
    );
  }

  if (tool.id === 'pdf-forms') {
    return (
      <ToolLayout tool={tool}>
        <div className="max-w-4xl mx-auto space-y-6">
          <AdSlot placement="banner" className="mb-2" />
          <PdfFormsTool />
          <AdSlot placement="banner" className="mt-6" />
        </div>
      </ToolLayout>
    );
  }

  if (tool.id === 'edit-pdf') {
    return (
      <ToolLayout tool={tool}>
        <div className="max-w-4xl mx-auto space-y-6">
          <AdSlot placement="banner" className="mb-2" />
          <EditPdfTool />
          <AdSlot placement="banner" className="mt-6" />
        </div>
      </ToolLayout>
    );
  }

  if (tool.id === 'pdf-to-pdfa') {
    return (
      <ToolLayout tool={tool}>
        <div className="max-w-4xl mx-auto space-y-6">
          <AdSlot placement="banner" className="mb-2" />
          <PdfToPdfaTool />
          <AdSlot placement="banner" className="mt-6" />
        </div>
      </ToolLayout>
    );
  }

  const toolDef = getToolDefinition(tool.id);

  // Handle file selection / drop
  const handleFilesSelected = async (files: File[]) => {
    // Clear the previous document before reading a replacement. If the new
    // selection cannot be read, stale buffers must never remain processable.
    setSelectedFiles([]);
    setFileBuffers([]);
    setTotalPages(0);
    setSelectedFiles(files);
    setResultFiles(null);
    setExcelResult(null);
    setOcrResult(null);
    setAiSummary(null);
    setAiMarkdown(null);
    setTranslationResult(null);
    setRepairDiagnostic(null);
    setAccurateCompressStats(null);
    setProcessingStatus('');
    setPageSelectionErrors({});
    setPdfToJpgScope('all'); setPdfToJpgPages([]); setPdfToJpgPageInput('all');
    setPdfToWordScope('all'); setPdfToWordPages([]); setPdfToWordPageInput('all');
    setPdfToExcelScope('all'); setPdfToExcelPages([]); setPdfToExcelPageInput('all');
    setPdfToPowerPointScope('all'); setPdfToPowerPointPages([]); setPdfToPowerPointPageInput('all');

    try {
      const buffers = await Promise.all(files.map((f) => f.arrayBuffer()));
      setFileBuffers(buffers);

      if (files[0] && files[0].name.toLowerCase().endsWith('.pdf')) {
        try {
          const pdfjs = await getPdfJs();
          const loadingTask = pdfjs.getDocument(getPdfJsDocumentParams(buffers[0].slice(0)));
          let pdfDoc: any = null;
          try {
            pdfDoc = await loadingTask.promise;
            setTotalPages(pdfDoc.numPages);
            if (tool.id === 'organize-pdf') {
              setOrganizeConfigs(Array.from({ length: pdfDoc.numPages }, (_, i) => ({ pageNumber: i + 1, rotation: 0 })));
            }
          } finally {
            try { if (pdfDoc && typeof pdfDoc.destroy === 'function') await pdfDoc.destroy(); } catch { /* best-effort cleanup */ }
            try { if (typeof loadingTask.destroy === 'function') await loadingTask.destroy(); } catch { /* best-effort cleanup */ }
          }
        } catch (previewErr) {
          // If the tool is repair-pdf or file is damaged, don't crash preview initialization
          if (tool.id !== 'repair-pdf') {
            console.warn('PDF preview parser notice:', previewErr);
          }
        }

        // Pre-scan AcroForm fields if on pdf-forms tool
        if (tool.id === 'pdf-forms') {
          try {
            const formDetect = await detectPdfFormFields(buffers[0].slice(0));
            if (formDetect.isXfa) {
              setFormFields([]);
              setHasScannedFormNotice(false);
              setXfaNotice(formDetect.xfaNotice || 'Adobe XFA proprietary forms are not supported client-side.');
            } else if (formDetect.hasForm) {
              setFormFields(formDetect.fields);
              const initialVals: Record<string, string | boolean> = {};
              formDetect.fields.forEach((f) => {
                initialVals[f.name] = f.value;
              });
              setFormValues(initialVals);
              setHasScannedFormNotice(false);
              setXfaNotice(null);
            } else {
              setFormFields([]);
              setHasScannedFormNotice(true);
              setXfaNotice(null);
            }
          } catch {
            setFormFields([]);
            setHasScannedFormNotice(true);
          }
        }
      } else if (files[0] && tool.id === 'powerpoint-to-pdf' && files[0].name.toLowerCase().endsWith('.pptx')) {
        try {
          const JSZip = (await import('jszip')).default;
          const zip = await JSZip.loadAsync(buffers[0].slice(0));
          const slides = Object.keys(zip.files).filter((f) => /^ppt\/slides\/slide\d+\.xml$/.test(f));
          setTotalPages(slides.length);
        } catch { }
      } else if (files[0] && tool.id === 'word-to-pdf' && files[0].name.toLowerCase().endsWith('.docx')) {
        try {
          const JSZip = (await import('jszip')).default;
          const zip = await JSZip.loadAsync(buffers[0].slice(0));
          if (zip.files['word/document.xml']) {
            const xml = await zip.files['word/document.xml'].async('string');
            const pCount = (xml.match(/<w:p[\s>]/g) || []).length;
            setTotalPages(Math.max(1, Math.ceil(pCount / 35)));
          }
        } catch { }
      } else if (
        files[0] &&
        (tool.id === 'scan-to-pdf' ||
          tool.id === 'jpg-to-pdf' ||
          files[0].type.startsWith('image/') ||
          /\.(jpe?g|png|webp|bmp|gif)$/i.test(files[0].name))
      ) {
        setTotalPages(files.length);
      }
    } catch (err) {
      setSelectedFiles([]);
      setFileBuffers([]);
      setTotalPages(0);
      console.error('File read error:', err);
      throw err;
    }
  };

  const handleReset = () => {
    setSelectedFiles([]);
    setFileBuffers([]);
    setTotalPages(0);
    setResultFiles(null);
    setExcelResult(null);
    setOcrResult(null);
    setAccurateCompressStats(null);
    setRepairDiagnostic(null);
    setFormFields(null);
    setFormValues({});
    setHasScannedFormNotice(false);
    setXfaNotice(null);
    setAiSummary(null);
    setAiMarkdown(null);
    setTranslationResult(null);
    setProgress(0);
    setProcessingStatus('');
  };

  const getDisabledReason = (): string | null => {
    if (selectedFiles.length === 0 || fileBuffers.length === 0) {
      return 'Please upload a document to proceed';
    }
    if (tool.id === 'merge-pdf' && selectedFiles.length < 2) {
      return 'Please add at least 2 PDF documents to merge';
    }
    if ((tool.id === 'remove-pages' || tool.id === 'extract-pages') && selectedPageNumbers.length === 0) {
      return tool.id === 'remove-pages'
        ? 'Please click one or more pages in the preview grid to remove'
        : 'Please click one or more pages in the preview grid to extract';
    }
    if (tool.id === 'split-pdf' && splitMode === 'ranges') {
      if (!rangeInput.trim()) return 'Please enter valid page ranges (e.g. 1-5, 6-10)';
      const parts = rangeInput.split(',').map((value) => value.trim());
      if (parts.length === 0 || parts.some((part) => part.length === 0)) {
        return 'Enter page ranges such as 1-5, 6-10. Empty ranges are not allowed.';
      }
      for (const part of parts) {
        const match = /^(\\d+)(?:\\s*-\\s*(\\d+))?$/.exec(part);
        if (!match) {
          return 'Invalid page range "' + part + '". Use a whole page number or an inclusive range such as 2-5.';
        }
        const start = Number(match[1]);
        const end = Number(match[2] || match[1]);
        if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > totalPages) {
          return 'Page range "' + part + '" is invalid. This PDF contains ' + totalPages + ' page(s); ranges must be within 1-' + totalPages + ' and start no later than they end.';
        }
      }
    }
    if (tool.id === 'split-pdf' && splitMode === 'every-n' && (!Number.isInteger(everyN) || everyN < 1)) {
      return 'Enter a positive whole number of pages per split part.';
    }
    if (tool.id === 'organize-pdf') {
      if (organizeConfigs.length === 0) return 'Organize PDF has no pages selected. Restore at least one page before processing.';
      if (organizeConfigs.some((cfg) =>
        !Number.isInteger(cfg.pageNumber) ||
        cfg.pageNumber < 1 ||
        cfg.pageNumber > totalPages ||
        !Number.isInteger(cfg.rotation) ||
        cfg.rotation % 90 !== 0
      )) {
        return 'Organize PDF contains an invalid page number or rotation. Review the page order and use only 0°, 90°, 180°, or 270° rotations.';
      }
    }
    if (pageSelectionErrors[tool.id]) return pageSelectionErrors[tool.id];
    if (tool.id === 'pdf-to-jpg' && pdfToJpgScope !== 'all' && pdfToJpgPages.length === 0) return 'Choose at least one valid PDF page to convert.';
    if (tool.id === 'pdf-to-word' && pdfToWordScope !== 'all' && pdfToWordPages.length === 0) return 'Choose at least one valid PDF page to convert.';
    if (tool.id === 'pdf-to-excel' && pdfToExcelScope !== 'all' && pdfToExcelPages.length === 0) return 'Choose at least one valid PDF page to convert.';
    if (tool.id === 'pdf-to-powerpoint' && pdfToPowerPointScope !== 'all' && pdfToPowerPointPages.length === 0) return 'Choose at least one valid PDF page to convert.';
    if (tool.id === 'pdf-forms') {
      if (xfaNotice) {
        return 'Unsupported Form Technology (Adobe XFA)';
      }
      if (formFields && formFields.length === 0) {
        return 'This document contains no interactive AcroForm fields';
      }
      if (formFields === null) {
        return 'Scanning document for interactive form fields...';
      }
      const editableFields = formFields.filter((f) => !f.isReadOnly);
      if (editableFields.length === 0) {
        return 'All form fields in this document are read-only';
      }
    }
    return null;
  };

  // ----------------------------------------------------
  // Execution Handlers per Tool (NO Generic Fallback)
  // ----------------------------------------------------
  const handleProcessTool = async () => {
    // All cheap input and operation-setting checks must pass before quota is charged.
    if (getDisabledReason()) return;

    setIsProcessing(true);
    setProgress(5);
    setProcessingStatus('Validating uploaded documents...');

    try {
      const isNonPdfInputTool = [
        'word-to-pdf',
        'powerpoint-to-pdf',
        'excel-to-pdf',
        'jpg-to-pdf',
        'html-to-pdf',
        'scan-to-pdf',
        'repair-pdf',
        'ocr-pdf',
      ].includes(tool.id);

      // Normalize every selected file before charging a daily run. This rejects
      // empty, oversized, malformed, or wrong-type inputs without spending quota.
      const freshBuffers = await Promise.all(
        selectedFiles.map(async (f) => {
          const norm = await normalizePdfInput(f, {
            requirePdfHeader: !isNonPdfInputTool,
            toolName: tool.name,
            // Repair PDF must inspect the original preamble before normalization strips it.
            preserveOriginalBytes: tool.id === 'repair-pdf',
          });
          return norm.arrayBuffer;
        })
      );

      // Verify authentication, entitlement, and the per-tool daily allowance
      // only after input and operation configuration have passed preflight.
      const access = await assertToolExecutionAccess(tool.id);
      if (!access.allowed) {
        alert(access.error || 'Authentication required. Please sign in or create an account to use this tool.');
        return;
      }

      setProgress(10);
      setProcessingStatus('Preparing document processor...');
      const primaryBuf = freshBuffers[0];
      const baseName = sanitizeBaseName(selectedFiles[0]?.name || 'document');

      switch (tool.id) {
        // 1. MERGE PDF
        case 'merge-pdf': {
          setProgress(30);
          setProcessingStatus('Merging documents in selected sequence...');
          const mergedBytes = await mergePdfs(freshBuffers);
          setProgress(100);
          setResultFiles([
            {
              name: `${baseName} - Merged.pdf`,
              bytes: mergedBytes,
            },
          ]);
          break;
        }

        // 2. SPLIT PDF
        case 'split-pdf': {
          setProgress(40);
          setProcessingStatus('Partitioning document pages...');
          if (splitMode === 'ranges') {
            const parts = rangeInput.split(',').map((value) => value.trim());
            if (parts.length === 0 || parts.some((part) => part.length === 0)) {
              throw new Error('Enter page ranges such as 1-5, 6-10. Empty ranges are not allowed.');
            }
            const parsedRanges: { start: number; end: number; name: string }[] = parts.map((part, idx) => {
              const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
              if (!match) {
                throw new Error('Invalid page range "' + part + '". Use a whole page number or an inclusive range such as 2-5.');
              }
              const start = Number(match[1]);
              const end = Number(match[2] || match[1]);
              if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > totalPages) {
                throw new Error('Page range "' + part + '" is invalid. This PDF contains ' + totalPages + ' page(s); ranges must be within 1-' + totalPages + ' and start no later than they end.');
              }
              const label = start === end ? 'Page ' + start : 'Part ' + (idx + 1) + ' (pp ' + start + '-' + end + ')';
              return { start, end, name: `${baseName} - ${label}.pdf` };
            });
            const splitParts = await splitPdfByRanges(primaryBuf, parsedRanges);
            setProgress(100);
            setResultFiles(
              splitParts.map((p) => ({
                name: p.name,
                bytes: p.bytes,
              }))
            );
          } else {
            const splitParts = await splitPdfEveryNPages(primaryBuf, everyN, baseName);
            setProgress(100);
            setResultFiles(
              splitParts.map((p) => ({
                name: p.name,
                bytes: p.bytes,
              }))
            );
          }
          break;
        }

        // 3. REMOVE PAGES
        case 'remove-pages': {
          setProgress(50);
          setProcessingStatus(`Removing ${selectedPageNumbers.length} selected pages...`);
          const remainingBytes = await removePdfPages(primaryBuf, selectedPageNumbers);
          setProgress(100);
          setResultFiles([
            {
              name: `${baseName} - (Pages Removed).pdf`,
              bytes: remainingBytes,
            },
          ]);
          break;
        }

        // 4. EXTRACT PAGES
        case 'extract-pages': {
          setProgress(50);
          setProcessingStatus(`Extracting ${selectedPageNumbers.length} isolated pages...`);
          const extractedBytes = await extractPdfPages(primaryBuf, selectedPageNumbers);
          setProgress(100);
          setResultFiles([
            {
              name: `${baseName} - (Extracted Pages).pdf`,
              bytes: extractedBytes,
            },
          ]);
          break;
        }

        // 5. ORGANIZE PDF
        case 'organize-pdf': {
          setProgress(50);
          setProcessingStatus('Reordering, rotating, and compiling pages...');
          if (organizeConfigs.some((cfg) =>
            !Number.isInteger(cfg.pageNumber) ||
            cfg.pageNumber < 1 ||
            cfg.pageNumber > totalPages ||
            !Number.isInteger(cfg.rotation) ||
            cfg.rotation % 90 !== 0
          )) {
            throw new Error('Organize PDF contains an invalid page number or rotation. Review the page order and use only 0°, 90°, 180°, or 270° rotations.');
          }
          if (organizeConfigs.length === 0) {
            throw new Error('Organize PDF has no pages selected. Restore at least one page before processing.');
          }
          const configsToRun = organizeConfigs.map((cfg) => ({
            pageIndex: cfg.pageNumber - 1,
            rotation: cfg.rotation,
          }));

          const organizedBytes = await organizePdfPages(primaryBuf, configsToRun);
          setProgress(100);
          setResultFiles([
            {
              name: `${baseName} - (Organized).pdf`,
              bytes: organizedBytes,
            },
          ]);
          break;
        }

        // 6. ROTATE PDF
        case 'rotate-pdf': {
          setProgress(50);
          setProcessingStatus(`Rotating all pages by ${rotateAngle}°...`);
          const rotatedBytes = await rotatePdf(primaryBuf, rotateAngle);
          setProgress(100);
          setResultFiles([
            {
              name: `${baseName} - (Rotated ${rotateAngle}deg).pdf`,
              bytes: rotatedBytes,
            },
          ]);
          break;
        }

        // 7. ADD PAGE NUMBERS
        case 'add-page-numbers': {
          setProgress(50);
          setProcessingStatus('Applying vector page number stamps...');
          const numberedBytes = await addPageNumbersToPdf(primaryBuf, {
            position: numberPosition,
            format: numberFormat,
            startNumber: startNumber,
            fontSize: 10,
          });
          setProgress(100);
          setResultFiles([
            {
              name: `${baseName} - (Numbered).pdf`,
              bytes: numberedBytes,
            },
          ]);
          break;
        }

        // 8. ADD WATERMARK
        case 'add-watermark': {
          setProgress(50);
          setProcessingStatus('Stamping diagonal watermark overlay...');
          const watermarkedBytes = await addWatermarkToPdf(primaryBuf, {
            text: watermarkText,
            opacity: watermarkOpacity,
            rotation: watermarkRotation,
            fontSize: 48,
          });
          setProgress(100);
          setResultFiles([
            {
              name: `${baseName} - (Watermarked).pdf`,
              bytes: watermarkedBytes,
            },
          ]);
          break;
        }

        // 9. COMPRESS PDF (Unfabricated Delta & Dual Parser Validation)
        case 'compress-pdf': {
          const compRes = await performPdfCompression(primaryBuf, baseName, compressLevel, (pct, msg) => {
            setProgress(pct);
            setProcessingStatus(msg);
          });
          setProgress(100);
          setAccurateCompressStats(compRes);
          setResultFiles([
            {
              name: compRes.filename,
              bytes: compRes.bytes,
            },
          ]);
          break;
        }

        // 10. REPAIR PDF (4 Honest Diagnostic States)
        case 'repair-pdf': {
          const repRes = await repairPdf(primaryBuf, baseName, (pct, msg) => {
            setProgress(pct);
            setProcessingStatus(msg);
          });
          setProgress(100);
          setRepairDiagnostic(repRes);
          if (repRes.bytes) {
            setResultFiles([
              {
                name: repRes.filename,
                bytes: repRes.bytes,
              },
            ]);
          } else {
            setResultFiles(null);
          }
          break;
        }

        // 11. PDF TO EXCEL (Real SheetJS XLSX with Repeated Grid Evidence)
        case 'pdf-to-excel': {
          const excelOptions = pdfToExcelScope === 'all' ? undefined : { pages: pdfToExcelPages };
          const excelRes = await convertPdfToExcel(
            primaryBuf,
            baseName,
            (pct, msg) => {
              setProgress(pct);
              setProcessingStatus(msg);
            },
            excelOptions
          );
          setProgress(100);
          setExcelResult(excelRes);
          if (excelRes.canDownload && excelRes.bytes) {
            setResultFiles([
              {
                name: excelRes.filename,
                bytes: excelRes.bytes,
              },
            ]);
          } else {
            setResultFiles(null);
          }
          break;
        }

        // 12. PDF TO WORD (Genuine .docx Open XML)
        case 'pdf-to-word': {
          const wordOptions = pdfToWordScope === 'all' ? undefined : { pages: pdfToWordPages };
          const wordRes = await convertPdfToWord(
            primaryBuf,
            baseName,
            (pct, msg) => {
              setProgress(pct);
              setProcessingStatus(msg);
            },
            wordOptions
          );
          setProgress(100);
          setResultFiles([
            {
              name: wordRes.filename,
              bytes: wordRes.bytes,
            },
          ]);
          break;
        }

        // 13. PDF TO POWERPOINT (Real .pptx Slide Deck)
        case 'pdf-to-powerpoint': {
          const pptOptions = pdfToPowerPointScope === 'all' ? undefined : { pages: pdfToPowerPointPages };
          const pptRes = await convertPdfToPowerPoint(
            primaryBuf,
            baseName,
            (pct, msg) => {
              setProgress(pct);
              setProcessingStatus(msg);
            },
            pptOptions
          );
          setProgress(100);
          setResultFiles([
            {
              name: pptRes.filename,
              bytes: pptRes.bytes,
            },
          ]);
          break;
        }

        // 14. PDF TO PDF/A (Experimental Metadata Preparation)
        case 'pdf-to-pdfa': {
          setProgress(50);
          setProcessingStatus('Injecting archival preservation metadata (Experimental)...');
          const pdfaRes = await preparePdfA(primaryBuf, baseName);
          setProgress(100);
          setResultFiles([
            {
              name: pdfaRes.filename,
              bytes: pdfaRes.bytes,
            },
          ]);
          break;
        }

        // 15. OCR PDF (Web Worker Tesseract.js & UTF-8 Transcript)
        case 'ocr-pdf': {
          const ocrRes = await performPdfOcr(primaryBuf, baseName, ocrLanguage, (pct, msg) => {
            setProgress(pct);
            setProcessingStatus(msg);
          });
          setProgress(100);
          setOcrResult(ocrRes);
          if (ocrRes.hasReadableText && ocrRes.bytes) {
            setResultFiles([
              {
                name: ocrRes.filename,
                bytes: ocrRes.bytes,
              },
            ]);
          } else {
            setResultFiles(null);
          }
          break;
        }

        // 16. PDF FORMS (Genuine AcroForm Filler)
        case 'pdf-forms': {
          setProgress(60);
          setProcessingStatus('Populating interactive form fields...');
          const formRes = await fillPdfForm(primaryBuf, formValues, baseName);
          setProgress(100);
          setResultFiles([
            {
              name: formRes.filename,
              bytes: formRes.bytes,
            },
          ]);
          break;
        }

        // 17. EXCEL TO PDF
        case 'excel-to-pdf': {
          setProgress(50);
          setProcessingStatus('Reconstructing spreadsheet tables into paginated PDF...');
          const res = await convertExcelToPdf(primaryBuf, baseName);
          setProgress(100);
          setResultFiles([
            {
              name: res.filename,
              bytes: res.bytes,
            },
          ]);
          break;
        }

        // 18. WORD TO PDF
        case 'word-to-pdf': {
          setProgress(50);
          setProcessingStatus('Converting Word document into printable PDF...');
          const res = await convertWordToPdf(primaryBuf, baseName);
          setProgress(100);
          setResultFiles([
            {
              name: res.filename,
              bytes: res.bytes,
            },
          ]);
          break;
        }

        // 19. POWERPOINT TO PDF
        case 'powerpoint-to-pdf': {
          setProgress(50);
          setProcessingStatus('Extracting presentation slides into landscape PDF...');
          const res = await convertPowerPointToPdf(primaryBuf, baseName);
          setProgress(100);
          setResultFiles([
            {
              name: res.filename,
              bytes: res.bytes,
            },
          ]);
          break;
        }

        // 20. HTML TO PDF
        case 'html-to-pdf': {
          setProgress(50);
          setProcessingStatus('Rendering HTML markup to formatted PDF...');
          const htmlContent = new TextDecoder().decode(primaryBuf);
          const res = await convertHtmlToPdf(htmlContent, baseName);
          setProgress(100);
          setResultFiles([
            {
              name: res.filename,
              bytes: res.bytes,
            },
          ]);
          break;
        }

        // 21. JPG TO PDF
        case 'jpg-to-pdf': {
          setProgress(60);
          setProcessingStatus('Compiling images into PDF document...');
          const compiledPdf = await imagesToPdf(selectedFiles);
          setProgress(100);
          setResultFiles([
            {
              name: `Images_Converted.pdf`,
              bytes: compiledPdf,
            },
          ]);
          break;
        }

        // 22. PDF TO JPG
        case 'pdf-to-jpg': {
          setProgress(30);
          const formatMime = pdfToJpgFormat === 'png' ? 'image/png' : 'image/jpeg';
          const ext = pdfToJpgFormat === 'png' ? 'png' : 'jpg';
          setProcessingStatus(`Rendering pages to ${pdfToJpgScale}x ${pdfToJpgFormat.toUpperCase()} images...`);
          const pagesToRender = pdfToJpgScope === 'all' ? undefined : pdfToJpgPages;
          const images = await pdfToImages(
            primaryBuf,
            {
              pages: pagesToRender,
              scale: pdfToJpgScale,
              format: formatMime,
              skipDataUrl: true,
            },
            (cur, tot) => {
              setProgress(Math.round(30 + (cur / tot) * 60));
              setProcessingStatus(`Rendering page ${cur} of ${tot} to ${pdfToJpgFormat.toUpperCase()}...`);
            }
          );
          setProgress(100);
          setResultFiles(
            images.map((img) => ({
              name: `${baseName} - Page ${img.pageNumber}.${ext}`,
              bytes: img.blob,
            }))
          );
          break;
        }

        // 23. LOCAL DOCUMENT SUMMARIZER
        case 'ai-summarizer': {
          const sumRes = await summarizePdfDocument(primaryBuf, baseName, (pct, msg) => {
            setProgress(pct);
            setProcessingStatus(msg);
          });
          setAiSummary(sumRes);
          setProgress(100);
          break;
        }

        // 24. TRANSLATE PDF (25-Language Matrix & Strict Honesty)
        case 'translate-pdf': {
          const transRes = await translatePdfDocument(primaryBuf, targetLang, (pct, msg) => {
            setProgress(pct);
            setProcessingStatus(msg);
          });
          setTranslationResult(transRes);
          setProgress(100);
          break;
        }

        // 25. PDF TO MARKDOWN
        case 'pdf-to-markdown': {
          const mdRes = await convertPdfToMarkdown(primaryBuf, baseName, (pct, msg) => {
            setProgress(pct);
            setProcessingStatus(msg);
          });
          setAiMarkdown(mdRes);
          setProgress(100);
          setResultFiles([
            {
              name: mdRes.filename,
              bytes: mdRes.bytes,
            },
          ]);
          break;
        }

        // 26. SCAN TO PDF (Compile an ordered mix of captured images and PDFs)
        case 'scan-to-pdf': {
          setProgress(10);
          setProcessingStatus('Converting image captures and validating PDF inputs in selection order...');
          const resultBytes = await compileScanFilesToPdf(
            selectedFiles.map((file, index) => ({
              buffer: freshBuffers[index],
              name: file.name,
              type: file.type,
            }))
          );
          setProgress(100);
          setResultFiles([
            {
              name: `${baseName} - Scanned.pdf`,
              bytes: resultBytes,
            },
          ]);
          break;
        }

        // 27. EDIT PDF (Annotate and stamp PDF document)
        case 'edit-pdf': {
          setProgress(50);
          setProcessingStatus('Embedding text annotations into PDF document...');
          const annotatedBytes = await addWatermarkToPdf(primaryBuf, {
            text: watermarkText || 'DocuNexa Annotations',
            opacity: watermarkOpacity || 0.4,
            rotation: 0,
            fontSize: 28,
          });
          setProgress(100);
          setResultFiles([
            {
              name: `${baseName} - Edited.pdf`,
              bytes: annotatedBytes,
            },
          ]);
          break;
        }

        default: {
          throw new Error(`Tool '${tool.id}' does not have a registered processor.`);
        }
      }
    } catch (err: any) {
      console.error('Processing error:', err);
      alert(`Operation failed: ${err.message || err}`);
    } finally {
      setIsProcessing(false);
    }
  };

  const selectedLangObj = SUPPORTED_LANGUAGES_MATRIX.find((l) => l.code === targetLang);

  return (
    <ToolLayout tool={tool}>
      <div className="space-y-8 max-w-4xl mx-auto">
        {/* Responsive Non-Intrusive Top Ad Slot */}
        <AdSlot placement="banner" className="mb-2" />

        {/* Step 1: File Dropzone (if no files chosen) */}
        {selectedFiles.length === 0 ? (
          <PdfDropzone
            multiple={tool.id === 'merge-pdf' || tool.id === 'jpg-to-pdf' || tool.id === 'scan-to-pdf'}
            accept={tool.supportedInputTypes.join(',')}
            title={tool.id === 'ocr-pdf' ? 'Select or drop a PDF or image' : `Select or drop ${tool.supportedInputTypes.includes('.pdf') ? 'PDF document' : 'files'}`}
            subtitle={`Choose files from your device to begin ${tool.name.toLowerCase()}`}
            supportedFormats={tool.supportedInputTypes.join(', ').toUpperCase() + ' · Supported file types'}
            onFilesSelected={handleFilesSelected}
          />
        ) : (
          /* Step 2: Settings & Working Workspace */
          <div className="space-y-6">
            {/* Selected File Header Card */}
            <div className="p-4 rounded-md bg-surface border border-border shadow-sm flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-md bg-brand-50 dark:bg-brand-950/60 text-brand flex items-center justify-center shrink-0">
                  <FileText size={20} />
                </div>
                <div className="min-w-0">
                  <h4 className="font-bold text-sm text-ink truncate">
                    {selectedFiles.length === 1 ? selectedFiles[0].name : `${selectedFiles.length} files selected`}
                  </h4>
                  <p className="text-xs text-ink mt-0.5">
                    {totalPages > 0 ? `${totalPages} pages • ` : ''}
                    {(selectedFiles.reduce((acc, f) => acc + f.size, 0) / (1024 * 1024)).toFixed(2)} MB total
                  </p>
                </div>
              </div>

              <button
                onClick={handleReset}
                className="text-xs font-semibold text-slate-600 hover:text-rose-500 hover:bg-slate-100 dark:hover:bg-surface px-3 py-1.5 rounded-md transition-colors"
              >
                Change Files
              </button>
            </div>

            {/* Honest Technical Notice Banner */}
            {toolDef?.limitations && (
              <div className="p-4 rounded-md bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-3 text-xs text-amber-900 dark:text-amber-200">
                <Info size={16} className="text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <span className="font-bold">Technical Notice: </span>
                  {toolDef.limitations}
                </div>
              </div>
            )}

            {/* A. MERGE PDF, SCAN TO PDF & JPG TO PDF File Reordering List */}
            {(tool.id === 'merge-pdf' || tool.id === 'scan-to-pdf' || tool.id === 'jpg-to-pdf') && (
              <div className="p-5 rounded-md bg-surface border border-border shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-sm text-ink">
                    {tool.id === 'merge-pdf' ? 'Arrange Merge Order' : 'Arrange Page Sequence'}
                  </h4>
                  <span className="text-xs text-muted">
                    {selectedFiles.length} {tool.id === 'merge-pdf' ? 'documents' : 'pages'}
                  </span>
                </div>

                {tool.id === 'merge-pdf' && selectedFiles.length >= 2 && (
                  <ToolInstructionBar
                    toolId="merge-pdf"
                    files={selectedFiles.map((f, i) => ({
                      fileIndex: i + 1,
                      pageCount: 1,
                      sizeBytes: f.size,
                    }))}
                    onApplyFileOrder={(order) => {
                      if (!Array.isArray(order) || order.length === 0) return;
                      // Pair file and buffer to ensure 100% synchronized atomic reordering
                      const pairs = selectedFiles.map((file, i) => ({
                        file,
                        buffer: fileBuffers[i],
                      }));
                      const seen = new Set();
                      const reorderedPairs = [];

                      for (const idx of order) {
                        const num = Number(idx);
                        if (Number.isInteger(num) && num >= 1 && num <= pairs.length && !seen.has(num)) {
                          seen.add(num);
                          reorderedPairs.push(pairs[num - 1]);
                        }
                      }

                      // Auto-append unmentioned files in original sequence
                      pairs.forEach((p, i) => {
                        if (!seen.has(i + 1)) {
                          reorderedPairs.push(p);
                        }
                      });

                      if (reorderedPairs.length === pairs.length) {
                        setSelectedFiles(reorderedPairs.map((p) => p.file));
                        setFileBuffers(reorderedPairs.map((p) => p.buffer));
                      }
                    }}
                  />
                )}

                {(tool.id === 'jpg-to-pdf' || tool.id === 'scan-to-pdf') && selectedFiles.length >= 2 && (
                  <ToolInstructionBar
                    toolId={tool.id as 'jpg-to-pdf' | 'scan-to-pdf'}
                    imageCount={selectedFiles.length}
                    onApplyScanOrder={(order) => {
                      if (!Array.isArray(order) || order.length === 0) return;
                      // Pair file and buffer to ensure 100% synchronized atomic reordering
                      const pairs = selectedFiles.map((file, i) => ({
                        file,
                        buffer: fileBuffers[i],
                      }));
                      const seen = new Set();
                      const reorderedPairs = [];

                      for (const idx of order) {
                        const num = Number(idx);
                        if (Number.isInteger(num) && num >= 1 && num <= pairs.length && !seen.has(num)) {
                          seen.add(num);
                          reorderedPairs.push(pairs[num - 1]);
                        }
                      }

                      // Auto-append unmentioned files in original sequence
                      pairs.forEach((p, i) => {
                        if (!seen.has(i + 1)) {
                          reorderedPairs.push(p);
                        }
                      });

                      if (reorderedPairs.length === pairs.length) {
                        setSelectedFiles(reorderedPairs.map((p) => p.file));
                        setFileBuffers(reorderedPairs.map((p) => p.buffer));
                      }
                    }}
                    onApplyFileOrder={(order) => {
                      if (!Array.isArray(order) || order.length === 0) return;
                      // Pair file and buffer to ensure 100% synchronized atomic reordering
                      const pairs = selectedFiles.map((file, i) => ({
                        file,
                        buffer: fileBuffers[i],
                      }));
                      const seen = new Set();
                      const reorderedPairs = [];

                      for (const idx of order) {
                        const num = Number(idx);
                        if (Number.isInteger(num) && num >= 1 && num <= pairs.length && !seen.has(num)) {
                          seen.add(num);
                          reorderedPairs.push(pairs[num - 1]);
                        }
                      }

                      // Auto-append unmentioned files in original sequence
                      pairs.forEach((p, i) => {
                        if (!seen.has(i + 1)) {
                          reorderedPairs.push(p);
                        }
                      });

                      if (reorderedPairs.length === pairs.length) {
                        setSelectedFiles(reorderedPairs.map((p) => p.file));
                        setFileBuffers(reorderedPairs.map((p) => p.buffer));
                      }
                    }}
                  />
                )}
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {selectedFiles.map((file, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between p-3 rounded-md bg-paper border border-border dark:border-slate-700/80 text-xs font-medium"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-5 h-5 rounded-full bg-slate-200 dark:bg-slate-700 flex items-center justify-center text-[10px] font-bold text-muted">
                          {idx + 1}
                        </span>
                        <span className="truncate text-ink font-semibold">{file.name}</span>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          disabled={idx === 0}
                          onClick={() => {
                            const newFiles = [...selectedFiles];
                            const newBufs = [...fileBuffers];
                            [newFiles[idx - 1], newFiles[idx]] = [newFiles[idx], newFiles[idx - 1]];
                            [newBufs[idx - 1], newBufs[idx]] = [newBufs[idx], newBufs[idx - 1]];
                            setSelectedFiles(newFiles);
                            setFileBuffers(newBufs);
                          }}
                          className="p-1 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                        >
                          <MoveUp size={14} />
                        </button>
                        <button
                          disabled={idx === selectedFiles.length - 1}
                          onClick={() => {
                            const newFiles = [...selectedFiles];
                            const newBufs = [...fileBuffers];
                            [newFiles[idx + 1], newFiles[idx]] = [newFiles[idx], newFiles[idx + 1]];
                            [newBufs[idx + 1], newBufs[idx]] = [newBufs[idx], newBufs[idx + 1]];
                            setSelectedFiles(newFiles);
                            setFileBuffers(newBufs);
                          }}
                          className="p-1 rounded-md hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-30"
                        >
                          <MoveDown size={14} />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* B. SPLIT PDF Mode Selector */}
            {tool.id === 'split-pdf' && (
              <div className="p-5 rounded-md bg-surface border border-border shadow-sm space-y-4">
                <ToolInstructionBar
                  toolId="split-pdf"
                  totalPages={totalPages}
                  onApplySplitRanges={(str, mode) => {
                    setSplitMode(mode);
                    setRangeInput(str);
                  }}
                  onApplySplitEveryN={(n, mode) => {
                    setSplitMode(mode);
                    setEveryN(n);
                  }}
                />

                <div className="flex gap-2">
                  <button
                    onClick={() => setSplitMode('ranges')}
                    className={`flex-1 py-2 rounded-md text-xs font-bold transition-all ${splitMode === 'ranges'
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'bg-paper text-ink'
                      }`}
                  >
                    Custom Ranges
                  </button>
                  <button
                    onClick={() => setSplitMode('every-n')}
                    className={`flex-1 py-2 rounded-md text-xs font-bold transition-all ${splitMode === 'every-n'
                      ? 'bg-brand-600 text-white shadow-sm'
                      : 'bg-paper text-ink'
                      }`}
                  >
                    Every N Pages
                  </button>
                </div>

                {splitMode === 'ranges' ? (
                  <div>
                    <label className="text-xs font-semibold text-ink block mb-1.5">
                      Page Ranges (Comma-separated)
                    </label>
                    <input
                      type="text"
                      value={rangeInput}
                      onChange={(e) => setRangeInput(e.target.value)}
                      placeholder="e.g. 1-5, 6-10, 15"
                      className="w-full px-4 py-2.5 rounded-md border border-border bg-surface text-sm font-semibold text-ink focus:ring-2 focus:ring-brand"
                    />
                    <span className="text-[11px] text-muted mt-1 block">
                      Total pages in document: {totalPages}
                    </span>
                  </div>
                ) : (
                  <div>
                    <label className="text-xs font-semibold text-ink block mb-1.5">
                      Chunk Size (Pages per file)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={totalPages || 100}
                      value={everyN}
                      onChange={(e) => setEveryN(Math.max(1, parseInt(e.target.value, 10) || 1))}
                      className="w-32 px-4 py-2 rounded-md border border-border bg-surface text-sm font-semibold"
                    />
                  </div>
                )}
              </div>
            )}

            {/* C. PAGE SELECTION (Remove / Extract Pages) */}
            {(tool.id === 'remove-pages' || tool.id === 'extract-pages' || tool.id === 'organize-pdf') && fileBuffers[0] && totalPages > 0 && (
              <div className="p-5 rounded-md bg-surface border border-border shadow-sm space-y-4">
                {tool.id === 'remove-pages' && (
                  <ToolInstructionBar
                    toolId="remove-pages"
                    totalPages={totalPages}
                    onApplySelectedPages={(pages) => setSelectedPageNumbers(pages)}
                  />
                )}

                {tool.id === 'extract-pages' && (
                  <ToolInstructionBar
                    toolId="extract-pages"
                    totalPages={totalPages}
                    onApplySelectedPages={(pages) => setSelectedPageNumbers(pages)}
                  />
                )}

                {tool.id === 'organize-pdf' && (
                  <div className="space-y-3">
                    <ToolInstructionBar
                      toolId="organize-pdf"
                      totalPages={totalPages}
                      onApplyOrganizeConfigs={(configs) => {
                        const validConfigs = configs.filter(
                          (cfg) => Number.isInteger(cfg.pageNumber) && cfg.pageNumber >= 1 && cfg.pageNumber <= totalPages
                        );
                        if (validConfigs.length > 0) {
                          setOrganizeConfigs(validConfigs);
                        }
                      }}
                    />

                    {organizeConfigs.length > 0 && (
                      <div className="p-3.5 rounded-md bg-paper border border-border text-xs space-y-2">
                        <div className="font-semibold text-ink flex items-center justify-between">
                          <span className="flex items-center gap-1.5 flex-wrap">
                            <span>Target Page Sequence ({organizeConfigs.length} pages):</span>
                            {organizeConfigs.length < totalPages && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-rose-100 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300 font-medium">
                                {totalPages - organizeConfigs.length} page(s) removed
                              </span>
                            )}
                            {organizeConfigs.length > totalPages && (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-100 dark:bg-indigo-950/40 text-indigo-700 dark:text-indigo-300 font-medium">
                                {organizeConfigs.length - totalPages} duplicate(s)
                              </span>
                            )}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setOrganizeConfigs(
                                Array.from({ length: totalPages }, (_, i) => ({ pageNumber: i + 1, rotation: 0 }))
                              )
                            }
                            className="text-[11px] text-brand hover:underline font-normal shrink-0"
                          >
                            Reset Sequence
                          </button>
                        </div>

                        <div className="flex flex-wrap gap-1.5 max-h-32 overflow-y-auto p-1 bg-surface rounded border border-border/60">
                          {organizeConfigs.map((cfg, idx) => {
                            const isDup = organizeConfigs.filter((c) => c.pageNumber === cfg.pageNumber).length > 1;
                            return (
                              <span
                                key={idx}
                                className={`px-2 py-1 rounded border text-[11px] font-mono flex items-center gap-1.5 ${isDup
                                  ? 'bg-indigo-50/70 dark:bg-indigo-950/30 border-indigo-200 dark:border-indigo-800 text-indigo-900 dark:text-indigo-200'
                                  : 'bg-paper border-border text-ink'
                                  }`}
                              >
                                <span className="font-bold">p.{cfg.pageNumber}</span>
                                {cfg.rotation > 0 && (
                                  <span className="text-amber-600 dark:text-amber-400 font-semibold text-[10px]">
                                    ({cfg.rotation}°)
                                  </span>
                                )}
                                {isDup && (
                                  <span className="text-[9px] px-1 rounded bg-indigo-200/60 dark:bg-indigo-800/60 text-indigo-800 dark:text-indigo-100 font-sans">
                                    copy
                                  </span>
                                )}
                              </span>
                            );
                          })}
                        </div>
                        <p className="text-[10px] text-muted">
                          Review the sequence above. Click &quot;Process Document&quot; below to compile your organized PDF.
                        </p>
                      </div>
                    )}
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-sm text-ink">
                    {tool.id === 'remove-pages'
                      ? 'Click pages to remove'
                      : tool.id === 'extract-pages'
                        ? 'Click pages to extract'
                        : 'Preview & Reorder Pages'}
                  </h4>
                  <span className="text-xs font-semibold text-muted">
                    {selectedPageNumbers.length} of {totalPages} pages selected
                  </span>
                </div>

                <PdfThumbnailGrid
                  fileBuffer={fileBuffers[0]}
                  totalPages={totalPages}
                  selectedPages={selectedPageNumbers}
                  onTogglePage={(num: number) => {
                    setSelectedPageNumbers((prev) =>
                      prev.includes(num) ? prev.filter((p) => p !== num) : [...prev, num].sort((a, b) => a - b)
                    );
                  }}
                  actionType="select"
                />
              </div>
            )}

            {/* D. ROTATE CONTROLS */}
            {tool.id === 'rotate-pdf' && (
              <div className="p-5 rounded-md bg-surface border border-border shadow-sm space-y-3">
                <label className="text-xs font-semibold text-ink">Rotation Angle</label>
                <div className="flex gap-3">
                  {[
                    { angle: 90, label: '90° Clockwise' },
                    { angle: 180, label: '180° Flip' },
                    { angle: 270, label: '270° Counter-Clockwise' },
                  ].map((btn) => (
                    <button
                      key={btn.angle}
                      onClick={() => setRotateAngle(btn.angle)}
                      className={`px-4 py-2.5 rounded-md text-xs font-bold transition-all ${rotateAngle === btn.angle
                        ? 'bg-brand-600 text-white shadow-sm'
                        : 'bg-paper text-ink'
                        }`}
                    >
                      {btn.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* E. WATERMARK & ANNOTATION CONTROLS */}
            {(tool.id === 'add-watermark' || tool.id === 'edit-pdf') && (
              <div className="p-5 rounded-md bg-surface border border-border shadow-sm space-y-4">
                <div>
                  <label className="text-xs font-semibold text-ink block mb-1.5">
                    {tool.id === 'edit-pdf' ? 'Annotation / Header Text' : 'Watermark Text'}
                  </label>
                  <input
                    type="text"
                    value={watermarkText}
                    onChange={(e) => setWatermarkText(e.target.value)}
                    placeholder="Enter text to stamp on pages..."
                    className="w-full px-4 py-2.5 rounded-md border border-border text-sm font-semibold bg-surface text-ink"
                  />
                </div>
                <div>
                  <label className="text-xs font-semibold text-ink block mb-1.5">
                    Opacity ({Math.round(watermarkOpacity * 100)}%)
                  </label>
                  <input
                    type="range"
                    min="0.05"
                    max="0.9"
                    step="0.05"
                    value={watermarkOpacity}
                    onChange={(e) => setWatermarkOpacity(parseFloat(e.target.value))}
                    className="w-full"
                  />
                </div>
              </div>
            )}

            {/* SCAN TO PDF Controls */}
            {tool.id === 'scan-to-pdf' && (
              <div className="p-5 rounded-md bg-surface border border-border shadow-sm space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-semibold text-ink">
                    Scanned Pages ({selectedFiles.length} file{selectedFiles.length > 1 ? 's' : ''})
                  </label>
                  <label className="px-3 py-1.5 rounded-md bg-brand-50 dark:bg-brand-950/60 text-brand text-xs font-bold cursor-pointer hover:bg-brand-100 flex items-center gap-1.5">
                    <Camera size={14} />
                    <span>Add Scan / Photo</span>
                    <input
                      type="file"
                      accept="image/*,application/pdf"
                      capture="environment"
                      multiple
                      className="hidden"
                      onChange={(e) => {
                        if (e.target.files && e.target.files.length > 0) {
                          const newFiles = Array.from(e.target.files);
                          handleFilesSelected([...selectedFiles, ...newFiles]);
                        }
                      }}
                    />
                  </label>
                </div>
                <p className="text-[11px] text-muted">
                  Each scanned document photo or image will be neatly framed and compiled into a high-resolution PDF document.
                </p>
                <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 text-[11px] text-muted space-y-1">
                  <p className="font-semibold text-ink">Client-Side Privacy & Camera Safety:</p>
                  <p>
                    Scanned images and photos are compiled directly into a PDF inside your browser. Natural-language reordering runs locally on image count metadata only. Scanned images never leave your browser.
                  </p>
                </div>
              </div>
            )}

            {/* F. COMPRESS PDF Level */}
            {tool.id === 'compress-pdf' && (
              <div className="p-5 rounded-md bg-surface border border-border shadow-sm space-y-4">
                <ToolInstructionBar
                  toolId="compress-pdf"
                  totalPages={totalPages}
                  onApplyCompressConfig={(cfg) => setCompressLevel(cfg.level === 'low' ? 'low' : 'balanced')}
                />

                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <label className="text-xs font-semibold text-ink">Compression Preset</label>
                    <span className="text-[11px] text-muted">Client-side lossless compaction</span>
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                    {[
                      { id: 'low', label: 'Standard serialization', desc: 'Prioritizes broad PDF reader compatibility' },
                      { id: 'balanced', label: 'Object-stream compaction', desc: 'Uses lossless PDF object streams for a more compact structure' },
                    ].map((lvl) => (
                      <button
                        key={lvl.id}
                        onClick={() => setCompressLevel(lvl.id as any)}
                        className={`p-4 rounded-md border text-left transition-all ${compressLevel === lvl.id
                          ? 'border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-100 shadow-sm'
                          : 'border-border text-ink hover:bg-slate-50 dark:hover:bg-surface'
                          }`}
                      >
                        <span className="font-bold text-xs block">{lvl.label}</span>
                        <span className="text-[11px] text-muted mt-1 block">{lvl.desc}</span>
                      </button>
                    ))}
                  </div>

                  {/* Engine Technical Capability Disclosure */}
                  <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 text-[11px] text-muted space-y-1">
                    <p className="font-semibold text-ink">Engine Technical Capability Note:</p>
                    <p>
                      This is lossless structural re-serialization, not image recompression. It does not downsample embedded images, so a PDF may become smaller, stay the same size, or grow. The output report shows the measured byte difference.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* PDF TO JPG Options & Viewport Scale Presets */}
            {tool.id === 'pdf-to-jpg' && (
              <div className="p-5 rounded-md bg-surface border border-border shadow-sm space-y-4">
                <ToolInstructionBar
                  toolId="pdf-to-jpg"
                  totalPages={totalPages}
                  onApplyPdfToImagesConfig={(cfg) => {
                    if (!validateSuggestedPageSelection('pdf-to-jpg', cfg.pageScope, cfg.selectedPages)) return;
                    setPdfToJpgScope(cfg.pageScope);
                    setPdfToJpgPages(cfg.selectedPages);
                    if (cfg.pageScope === 'all') {
                      setPdfToJpgPageInput('all');
                    } else {
                      setPdfToJpgPageInput(cfg.selectedPages.join(', '));
                    }
                    setPdfToJpgScale(cfg.scale);
                    setPdfToJpgFormat(cfg.format);
                  }}
                />

                <div className="space-y-4">
                  {/* 1. Page Selection */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-ink">Pages to Convert</label>
                      <span className="text-[11px] text-muted">
                        {pdfToJpgScope === 'all'
                          ? `All ${totalPages} pages`
                          : `${pdfToJpgPages.length} of ${totalPages} page(s) selected`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPdfToJpgScope('all');
                          setPageSelectionErrors((previous) => ({ ...previous, 'pdf-to-jpg': '' }));
                          setPdfToJpgPages([]);
                          setPdfToJpgPageInput('all');
                        }}
                        className={`px-3 py-2 rounded-md text-xs font-bold transition-all ${pdfToJpgScope === 'all'
                          ? 'bg-brand text-white shadow-sm'
                          : 'bg-paper text-ink border border-border'
                          }`}
                      >
                        All Pages
                      </button>
                      <input
                        type="text"
                        value={pdfToJpgPageInput}
                        onChange={(e) => updatePageSelectionInput('pdf-to-jpg', e.target.value)}
                        placeholder="e.g. 1, 3-5 or 'all'"
                        className="flex-1 px-3 py-2 rounded-md border border-border text-xs bg-surface text-ink font-mono"
                      />
                    </div>
                    {pageSelectionErrors['pdf-to-jpg'] && <p role="alert" className="text-xs text-red-600">{pageSelectionErrors['pdf-to-jpg']}</p>}
                  </div>

                  {/* 2. Viewport Scale / Resolution Presets */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-ink">Resolution Preset (Viewport Scale)</label>
                      <span className="text-[11px] text-muted">Canvas rendering multiplier (not fixed print DPI)</span>
                    </div>
                    <div className="grid grid-cols-4 gap-2">
                      {[
                        { scale: 1.0, label: '1.0x', desc: 'Baseline / Web' },
                        { scale: 1.5, label: '1.5x', desc: 'Standard (Default)' },
                        { scale: 2.0, label: '2.0x', desc: 'High Resolution' },
                        { scale: 3.0, label: '3.0x', desc: 'Maximum Detail' },
                      ].map((preset) => (
                        <button
                          key={preset.scale}
                          type="button"
                          onClick={() => setPdfToJpgScale(preset.scale as any)}
                          className={`p-2.5 rounded-md border text-center transition-all ${pdfToJpgScale === preset.scale
                            ? 'border-brand bg-brand-50 dark:bg-brand-950/40 text-brand font-bold shadow-sm'
                            : 'border-border text-ink hover:bg-slate-50 dark:hover:bg-surface'
                            }`}
                        >
                          <span className="text-xs block">{preset.label}</span>
                          <span className="text-[10px] text-muted block mt-0.5">{preset.desc}</span>
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* 3. Output Format */}
                  <div className="space-y-1.5">
                    <label className="text-xs font-semibold text-ink">Image Format</label>
                    <div className="flex gap-2">
                      {[
                        { id: 'jpeg', label: 'JPEG (.jpg)' },
                        { id: 'png', label: 'PNG (.png)' },
                      ].map((fmt) => (
                        <button
                          key={fmt.id}
                          type="button"
                          onClick={() => setPdfToJpgFormat(fmt.id as any)}
                          className={`px-4 py-2 rounded-md text-xs font-bold transition-all ${pdfToJpgFormat === fmt.id
                            ? 'bg-brand text-white shadow-sm'
                            : 'bg-paper text-ink border border-border'
                            }`}
                        >
                          {fmt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* PDF TO WORD Page Selection */}
            {tool.id === 'pdf-to-word' && (
              <div className="p-5 rounded-md bg-surface border border-border shadow-sm space-y-4">
                <ToolInstructionBar
                  toolId="pdf-to-word"
                  totalPages={totalPages}
                  onApplyPdfToWordConfig={(cfg) => {
                    if (!validateSuggestedPageSelection('pdf-to-word', cfg.pageScope, cfg.selectedPages)) return;
                    setPdfToWordScope(cfg.pageScope);
                    setPdfToWordPages(cfg.selectedPages);
                    if (cfg.pageScope === 'all') {
                      setPdfToWordPageInput('all');
                    } else {
                      setPdfToWordPageInput(cfg.selectedPages.join(', '));
                    }
                  }}
                  onApplySelectedPages={(pages) => {
                    if (!validateSuggestedPageSelection('pdf-to-word', 'custom', pages)) return;
                    setPdfToWordScope('custom');
                    setPdfToWordPages(pages);
                    setPdfToWordPageInput(pages.join(', '));
                  }}
                />

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-ink">Pages to Convert</label>
                      <span className="text-[11px] text-muted">
                        {pdfToWordScope === 'all'
                          ? `All ${totalPages} pages`
                          : `${pdfToWordPages.length} of ${totalPages} page(s) selected`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPdfToWordScope('all');
                          setPageSelectionErrors((previous) => ({ ...previous, 'pdf-to-word': '' }));
                          setPdfToWordPages([]);
                          setPdfToWordPageInput('all');
                        }}
                        className={`px-3 py-2 rounded-md text-xs font-bold transition-all ${pdfToWordScope === 'all'
                          ? 'bg-brand text-white shadow-sm'
                          : 'bg-paper text-ink border border-border'
                          }`}
                      >
                        All Pages
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPdfToWordScope('single');
                          setPageSelectionErrors((previous) => ({ ...previous, 'pdf-to-word': '' }));
                          setPdfToWordPages([1]);
                          setPdfToWordPageInput('1');
                        }}
                        className={`px-3 py-2 rounded-md text-xs font-bold transition-all ${pdfToWordScope === 'single' && pdfToWordPages.length === 1 && pdfToWordPages[0] === 1
                          ? 'bg-brand text-white shadow-sm'
                          : 'bg-paper text-ink border border-border'
                          }`}
                      >
                        First Page Only
                      </button>
                      <input
                        type="text"
                        value={pdfToWordPageInput}
                        onChange={(e) => updatePageSelectionInput('pdf-to-word', e.target.value)}
                        placeholder="e.g. 1, 3-5 or 'all'"
                        className="flex-1 px-3 py-2 rounded-md border border-border text-xs bg-surface text-ink font-mono"
                      />
                    </div>
                    {pageSelectionErrors['pdf-to-word'] && <p role="alert" className="text-xs text-red-600">{pageSelectionErrors['pdf-to-word']}</p>}
                  </div>

                  <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 text-[11px] text-muted space-y-1">
                    <p className="font-semibold text-ink">Client-Side Privacy & Conversion Disclosure:</p>
                    <p>
                      DocuNexa converts document text, layout, and headings into an editable Microsoft Word (.docx) file locally in your browser. Document contents are never sent to external servers. Natural-language planning transmits only page numbers and user commands.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* PDF TO EXCEL Page Selection */}
            {tool.id === 'pdf-to-excel' && (
              <div className="p-5 rounded-md bg-surface border border-border shadow-sm space-y-4">
                <ToolInstructionBar
                  toolId="pdf-to-excel"
                  totalPages={totalPages}
                  onApplyPdfToExcelConfig={(cfg) => {
                    if (!validateSuggestedPageSelection('pdf-to-excel', cfg.pageScope, cfg.selectedPages)) return;
                    setPdfToExcelScope(cfg.pageScope);
                    setPdfToExcelPages(cfg.selectedPages);
                    if (cfg.pageScope === 'all') {
                      setPdfToExcelPageInput('all');
                    } else {
                      setPdfToExcelPageInput(cfg.selectedPages.join(', '));
                    }
                  }}
                  onApplySelectedPages={(pages) => {
                    if (!validateSuggestedPageSelection('pdf-to-excel', 'custom', pages)) return;
                    setPdfToExcelScope('custom');
                    setPdfToExcelPages(pages);
                    setPdfToExcelPageInput(pages.join(', '));
                  }}
                />

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-ink">Pages to Convert</label>
                      <span className="text-[11px] text-muted">
                        {pdfToExcelScope === 'all'
                          ? `All ${totalPages} pages`
                          : `${pdfToExcelPages.length} of ${totalPages} page(s) selected`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPdfToExcelScope('all');
                          setPageSelectionErrors((previous) => ({ ...previous, 'pdf-to-excel': '' }));
                          setPdfToExcelPages([]);
                          setPdfToExcelPageInput('all');
                        }}
                        className={`px-3 py-2 rounded-md text-xs font-bold transition-all ${pdfToExcelScope === 'all'
                          ? 'bg-brand text-white shadow-sm'
                          : 'bg-paper text-ink border border-border'
                          }`}
                      >
                        All Pages
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPdfToExcelScope('single');
                          setPageSelectionErrors((previous) => ({ ...previous, 'pdf-to-excel': '' }));
                          setPdfToExcelPages([1]);
                          setPdfToExcelPageInput('1');
                        }}
                        className={`px-3 py-2 rounded-md text-xs font-bold transition-all ${pdfToExcelScope === 'single' && pdfToExcelPages.length === 1 && pdfToExcelPages[0] === 1
                          ? 'bg-brand text-white shadow-sm'
                          : 'bg-paper text-ink border border-border'
                          }`}
                      >
                        First Page Only
                      </button>
                      <input
                        type="text"
                        value={pdfToExcelPageInput}
                        onChange={(e) => updatePageSelectionInput('pdf-to-excel', e.target.value)}
                        placeholder="e.g. 1, 3-5 or 'all'"
                        className="flex-1 px-3 py-2 rounded-md border border-border text-xs bg-surface text-ink font-mono"
                      />
                    </div>
                    {pageSelectionErrors['pdf-to-excel'] && <p role="alert" className="text-xs text-red-600">{pageSelectionErrors['pdf-to-excel']}</p>}
                  </div>

                  <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 text-[11px] text-muted space-y-1">
                    <p className="font-semibold text-ink">Client-Side Privacy & Table Grid Analysis Note:</p>
                    <p>
                      DocuNexa parses table text and coordinate alignments into a Microsoft Excel (.xlsx) workbook directly in your browser. Document contents and cell values are never transmitted to external servers. Natural-language planning transmits only page numbers and user commands.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* PDF TO POWERPOINT Slide Selection */}
            {tool.id === 'pdf-to-powerpoint' && (
              <div className="p-5 rounded-md bg-surface border border-border shadow-sm space-y-4">
                <ToolInstructionBar
                  toolId="pdf-to-powerpoint"
                  totalPages={totalPages}
                  onApplyPdfToPowerPointConfig={(cfg) => {
                    if (!validateSuggestedPageSelection('pdf-to-powerpoint', cfg.pageScope, cfg.selectedPages)) return;
                    setPdfToPowerPointScope(cfg.pageScope);
                    setPdfToPowerPointPages(cfg.selectedPages);
                    if (cfg.pageScope === 'all') {
                      setPdfToPowerPointPageInput('all');
                    } else {
                      setPdfToPowerPointPageInput(cfg.selectedPages.join(', '));
                    }
                  }}
                  onApplySelectedPages={(pages) => {
                    if (!validateSuggestedPageSelection('pdf-to-powerpoint', 'custom', pages)) return;
                    setPdfToPowerPointScope('custom');
                    setPdfToPowerPointPages(pages);
                    setPdfToPowerPointPageInput(pages.join(', '));
                  }}
                />

                <div className="space-y-4">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-semibold text-ink">Slides to Convert</label>
                      <span className="text-[11px] text-muted">
                        {pdfToPowerPointScope === 'all'
                          ? `All ${totalPages} slides`
                          : `${pdfToPowerPointPages.length} of ${totalPages} slide(s) selected`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setPdfToPowerPointScope('all');
                          setPageSelectionErrors((previous) => ({ ...previous, 'pdf-to-powerpoint': '' }));
                          setPdfToPowerPointPages([]);
                          setPdfToPowerPointPageInput('all');
                        }}
                        className={`px-3 py-2 rounded-md text-xs font-bold transition-all ${pdfToPowerPointScope === 'all'
                          ? 'bg-brand text-white shadow-sm'
                          : 'bg-paper text-ink border border-border'
                          }`}
                      >
                        All Slides
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setPdfToPowerPointScope('single');
                          setPageSelectionErrors((previous) => ({ ...previous, 'pdf-to-powerpoint': '' }));
                          setPdfToPowerPointPages([1]);
                          setPdfToPowerPointPageInput('1');
                        }}
                        className={`px-3 py-2 rounded-md text-xs font-bold transition-all ${pdfToPowerPointScope === 'single' && pdfToPowerPointPages.length === 1 && pdfToPowerPointPages[0] === 1
                          ? 'bg-brand text-white shadow-sm'
                          : 'bg-paper text-ink border border-border'
                          }`}
                      >
                        First Slide Only
                      </button>
                      <input
                        type="text"
                        value={pdfToPowerPointPageInput}
                        onChange={(e) => updatePageSelectionInput('pdf-to-powerpoint', e.target.value)}
                        placeholder="e.g. 1, 3-5 or 'all'"
                        className="flex-1 px-3 py-2 rounded-md border border-border text-xs bg-surface text-ink font-mono"
                      />
                    </div>
                    {pageSelectionErrors['pdf-to-powerpoint'] && <p role="alert" className="text-xs text-red-600">{pageSelectionErrors['pdf-to-powerpoint']}</p>}
                  </div>

                  <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 text-[11px] text-muted space-y-1">
                    <p className="font-semibold text-ink">Client-Side Privacy & PowerPoint Conversion Note:</p>
                    <p>
                      DocuNexa renders slides into a Microsoft PowerPoint (.pptx) presentation directly in your browser. Document contents, notes, and slide images are never transmitted to external servers. Natural-language planning transmits only slide count metadata and user commands.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {/* G. OCR LANGUAGE PICKER & TRANSPARENCY NOTICE */}
            {tool.id === 'ocr-pdf' && (
              <div className="p-5 rounded-md bg-surface border border-border shadow-sm space-y-3">
                <label className="text-xs font-semibold text-ink">OCR Recognition Language</label>
                <div className="flex gap-3">
                  {[
                    { id: 'eng', label: 'English' },
                    { id: 'amh', label: 'Amharic (አማርኛ)' },
                  ].map((l) => (
                    <button
                      key={l.id}
                      onClick={() => setOcrLanguage(l.id as any)}
                      className={`px-4 py-2.5 rounded-md text-xs font-bold transition-all ${ocrLanguage === l.id
                        ? 'bg-emerald-600 text-white shadow-sm'
                        : 'bg-paper text-ink'
                        }`}
                    >
                      {l.label}
                    </button>
                  ))}
                </div>
                <div className="p-3.5 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                  <div className="font-semibold flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                    <ShieldCheck size={14} />
                    <span>Local WebAssembly OCR • Public Model Download Only</span>
                  </div>
                  <p className="text-[11px] text-muted leading-relaxed">
                    Character recognition executes locally in a browser Web Worker via Tesseract.js. On first use, the engine downloads public open-source language dictionary weights (.traineddata.gz) from jsDelivr CDN. Zero document bytes, images, or extracted text leave your browser.
                  </p>
                </div>
                <p className="text-[11px] text-muted">
                  Preserves the complete OCR transcript as UTF-8 without silently removing Ethiopic/Amharic characters.
                </p>
              </div>
            )}

            {/* H. PDF FORMS Interactive Field List */}
            {tool.id === 'pdf-forms' && (
              <div className="p-5 rounded-md bg-surface border border-border shadow-sm space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-sm text-ink">Interactive AcroForm Fields</h4>
                  <span className="text-xs text-muted">
                    {formFields ? `${formFields.length} fields detected` : 'Scanning...'}
                  </span>
                </div>

                {xfaNotice ? (
                  <div className="p-4 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                    <p className="font-bold">Unsupported Form Technology (Adobe XFA)</p>
                    <p className="text-muted">
                      {xfaNotice}
                    </p>
                  </div>
                ) : hasScannedFormNotice ? (
                  <div className="p-4 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                    <p className="font-bold">This document contains no interactive AcroForm fields.</p>
                    <p className="text-muted">
                      Standard visual form lines in scanned or flattened PDFs do not contain digital form widgets.
                    </p>
                  </div>
                ) : formFields && formFields.length > 0 ? (
                  <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
                    {formFields.map((f, idx) => (
                      <div key={idx} className="p-3 rounded-md bg-paper border border-border text-xs space-y-1.5">
                        <label className="font-bold text-ink block truncate">
                          {f.name} <span className="font-normal text-muted">({f.type})</span>
                        </label>
                        {f.type === 'checkbox' ? (
                          <label className="flex items-center gap-2 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(formValues[f.name])}
                              disabled={f.isReadOnly}
                              onChange={(e) => setFormValues({ ...formValues, [f.name]: e.target.checked })}
                              className="rounded border-border text-brand focus:ring-brand w-4 h-4"
                            />
                            <span className="text-xs text-ink">Checked</span>
                          </label>
                        ) : f.type === 'radio' && f.options && f.options.length > 0 ? (
                          <fieldset className="space-y-2" disabled={f.isReadOnly}>
                            <legend className="sr-only">{f.name} choices</legend>
                            {f.options.map((option, optionIndex) => (
                              <label key={optionIndex} className="flex items-center gap-2 cursor-pointer text-xs text-ink">
                                <input
                                  type="radio"
                                  name={'pdf-form-' + f.name}
                                  value={option}
                                  checked={String(formValues[f.name] || '') === option}
                                  disabled={f.isReadOnly}
                                  onChange={() => setFormValues({ ...formValues, [f.name]: option })}
                                  className="h-4 w-4 border-border text-brand focus:ring-brand"
                                />
                                <span>{option}</span>
                              </label>
                            ))}
                          </fieldset>
                        ) : f.type === 'dropdown' && f.options && f.options.length > 0 ? (
                          <select
                            value={String(formValues[f.name] || '')}
                            disabled={f.isReadOnly}
                            onChange={(e) => setFormValues({ ...formValues, [f.name]: e.target.value })}
                            className="w-full px-3 py-2 rounded-lg bg-surface border border-border text-xs font-medium text-ink"
                          >
                            {f.options.map((opt, oIdx) => (
                              <option key={oIdx} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <input
                            type="text"
                            value={String(formValues[f.name] || '')}
                            disabled={f.isReadOnly}
                            onChange={(e) => setFormValues({ ...formValues, [f.name]: e.target.value })}
                            className="w-full px-3 py-2 rounded-lg bg-surface border border-border text-xs text-ink"
                          />
                        )}
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-muted">Scanning document for AcroForm fields...</p>
                )}
              </div>
            )}

            {/* I. TRANSLATE PDF: 25-Language Selector & Strict Support Indicators */}
            {tool.id === 'translate-pdf' && (
              <div className="p-5 rounded-md bg-surface border border-border shadow-sm space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                  <label className="text-xs font-semibold text-ink block">
                    Target language (local glossary support)
                  </label>
                  <span className="text-[10px] font-medium text-amber-700 dark:text-amber-400">
                    Amharic glossary beta • other target languages are not enabled locally
                  </span>
                </div>
                <select
                  value={targetLang}
                  onChange={(e) => setTargetLang(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-md border border-border bg-surface text-sm font-semibold text-ink focus:ring-2 focus:ring-brand"
                >
                  {SUPPORTED_LANGUAGES_MATRIX.filter((lang) => lang.isLocallySupported).map((lang) => (
                    <option key={lang.code} value={lang.code}>
                      {lang.name} — {lang.nativeName} [{lang.statusTier}] {lang.isLocallySupported ? '✓ (Locally Supported)' : '• (Requires External Provider)'}
                    </option>
                  ))}
                </select>

                {selectedLangObj?.isLocallySupported ? (
                  <div className="p-3.5 rounded-md bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800/60 text-xs text-emerald-900 dark:text-emerald-200 space-y-1">
                    <div className="font-semibold flex items-center gap-1.5 text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 size={14} />
                      <span>Locally Supported via In-Memory Glossary (Beta Tier)</span>
                    </div>
                    <p className="text-[11px] text-muted">
                      Vocabulary transformation executes 100% inside your browser RAM. Zero document text is transmitted to external translation APIs. Translation quality is not certified.
                    </p>
                  </div>
                ) : (
                  <div className="p-3.5 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 space-y-1">
                    <div className="font-semibold flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                      <Info size={14} />
                      <span>
                        {selectedLangObj?.statusTier === 'Experimental'
                          ? 'Experimental Language Tier (In Development)'
                          : 'Requires External Provider (Not Connected)'}
                      </span>
                    </div>
                    <p className="text-[11px] text-muted">
                      {selectedLangObj?.statusTier === 'Experimental'
                        ? `Afaan Oromo and Tigrinya are Experimental language tiers with in-browser glossaries in active development. Document text is not transmitted externally.`
                        : `The local engine does not have a verified in-browser translation model for ${selectedLangObj?.name} [${selectedLangObj?.statusTier}]. To safeguard document confidentiality and prevent unauthorized external text transmission, this language returns an honest availability notice without sending your document data anywhere.`}
                    </p>
                  </div>
                )}
              </div>
            )}

            {/* J. DOCUMENT SUMMARIZER: Client-Side Engine & Zero External AI Notice */}
            {tool.id === 'ai-summarizer' && (
              <div className="p-5 rounded-md bg-surface border border-border shadow-sm space-y-3">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-md bg-brand/10 text-brand flex items-center justify-center shrink-0">
                    <Sparkles size={18} />
                  </div>
                  <div>
                    <h4 className="text-xs font-bold text-ink">Local Heuristic Summarizer</h4>
                    <span className="text-[11px] text-muted">In-Browser Analysis • Zero External AI Data Transmission</span>
                  </div>
                </div>
                <div className="p-3.5 rounded-md bg-brand/10 border border-brand/20 text-xs text-ink space-y-1.5">
                  <p className="font-semibold flex items-center gap-1.5 text-brand">
                    <ShieldCheck size={14} />
                    <span>100% Client-Side In-Memory Execution</span>
                  </p>
                  <p className="text-[11px] text-muted leading-relaxed">
                    This tool analyzes structural patterns, section headings, and key sentences directly within your browser&apos;s volatile RAM. Your document file and extracted text are NEVER sent to external AI providers (such as OpenAI, Anthropic, or Google Gemini).
                  </p>
                </div>
              </div>
            )}

            {/* K. ARCHIVE-READY PDF (BETA): Limitations & Pre-Press Advisory */}
            {tool.id === 'pdf-to-pdfa' && (
              <div className="p-5 rounded-md bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                <div className="font-semibold flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                  <AlertTriangle size={15} />
                  <span>PDF to PDF/A (Beta) — Archival Metadata Notice</span>
                </div>
                <p className="text-[11px] text-muted leading-relaxed">
                  This tool injects basic archival XMP metadata dictionaries for long-term storage workflows.
                  <strong> It does NOT certify formal ISO 19005 (PDF/A) conformance.</strong> Strict PDF/A validation requires pre-press checks (such as veraPDF) to verify 100% font subset embedding, ICC color profiles, and transparency elimination, which cannot be guaranteed in client-side browser processing.
                </p>
              </div>
            )}

            {/* L. WORD TO PDF (BETA): Layout Advisory */}
            {tool.id === 'word-to-pdf' && (
              <div className="p-4 rounded-md bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
                <div className="font-semibold flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                  <AlertTriangle size={15} />
                  <span>Word to PDF (Beta) — Layout & Formatting Advisory</span>
                </div>
                <p className="text-[11px] text-muted leading-relaxed">
                  Converts Microsoft Word (.docx) OpenXML to PDF in browser. Reconstructs text, basic formatting, and paragraphs. Complex WordArt, multicolumn layouts, macros, and desktop typography may vary.
                </p>
              </div>
            )}

            {/* M. POWERPOINT TO PDF (BETA): Vector & Shape Advisory */}
            {tool.id === 'powerpoint-to-pdf' && (
              <div className="p-4 rounded-md bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
                <div className="font-semibold flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                  <AlertTriangle size={15} />
                  <span>PowerPoint to PDF (Beta) — Presentation Slides Advisory</span>
                </div>
                <p className="text-[11px] text-muted leading-relaxed">
                  Converts PowerPoint (.pptx) slides to landscape PDF pages. Slide layouts and basic shapes are supported; complex vector graphics, 3D elements, and slide transition animations are not reproduced.
                </p>
              </div>
            )}

            {/* N. EXCEL TO PDF (BETA): Spreadsheet Grid Advisory */}
            {tool.id === 'excel-to-pdf' && (
              <div className="p-4 rounded-md bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
                <div className="font-semibold flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                  <AlertTriangle size={15} />
                  <span>Excel to PDF (Beta) — Table & Grid Advisory</span>
                </div>
                <p className="text-[11px] text-muted leading-relaxed">
                  Transforms spreadsheets (.xlsx, .csv) into clean PDF tables. Large sheets with extensive columns or nested pivot grids may require layout adjustment or pagination across sheets.
                </p>
              </div>
            )}

            {/* O. REPAIR PDF (BETA): Structural Recovery Advisory */}
            {tool.id === 'repair-pdf' && (
              <div className="p-4 rounded-md bg-amber-50/70 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 space-y-1.5">
                <div className="font-semibold flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                  <AlertTriangle size={15} />
                  <span>Repair PDF (Beta) — Structural Diagnostic Advisory</span>
                </div>
                <p className="text-[11px] text-muted leading-relaxed">
                  Checks whether PDF parsers can read the file and creates a normalized copy when possible. It can remove leading junk bytes or restore a missing EOF marker; it cannot rebuild damaged cross-reference tables or recover lost page streams.
                </p>
              </div>
            )}

            {/* Main Action Process Button */}
            {!resultFiles && !aiSummary && !aiMarkdown && !translationResult && !excelResult && (
              <div className="pt-2">
                <button
                  disabled={Boolean(getDisabledReason()) || isProcessing}
                  onClick={handleProcessTool}
                  className={`w-full py-4 rounded-md font-bold text-sm shadow-md transition-all flex items-center justify-center gap-2 ${getDisabledReason() || isProcessing
                    ? 'bg-border text-slate-400 dark:text-slate-600 cursor-not-allowed'
                    : 'bg-brand-600 hover:bg-brand-700 text-white hover:scale-[1.01]'
                    }`}
                >
                  {isProcessing ? 'Processing Document...' : `${tool.name} →`}
                </button>
                {getDisabledReason() && (
                  <p className="text-xs text-center text-muted font-medium mt-2">
                    {getDisabledReason()}
                  </p>
                )}
              </div>
            )}

            {/* Progress Display */}
            {isProcessing && (
              <ProcessingProgress
                progress={progress}
                statusText={processingStatus || 'Analyzing document stream...'}
              />
            )}

            {/* ----------------- RESULT VIEWS ----------------- */}

            {/* 1. PDF TO EXCEL DEDICATED RESULT CARD WITH LIVE TABLE PREVIEW */}
            {excelResult && (excelResult.isScannedOnly || !excelResult.canDownload || !excelResult.bytes) && (
              <div className="p-6 md:p-8 rounded-md bg-surface border border-amber-300 dark:border-amber-700/60 shadow-subtle space-y-6 text-left animate-in fade-in duration-200">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <AlertTriangle size={26} />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-lg font-bold text-ink">
                      Scanned / Image-Only Document Detected
                    </h3>
                    <p className="text-sm text-muted leading-relaxed">
                      {excelResult.message || 'This document contains zero selectable text across all pages. A blank spreadsheet was not generated.'}
                    </p>
                  </div>
                </div>

                <div className="p-4 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                  <div className="font-bold uppercase tracking-wider text-[11px] flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                    <span>💡 Recommendation</span>
                  </div>
                  <p>
                    Because this document consists of image scans rather than native digital text, optical character recognition is required to extract rows and columns.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Link
                    href="/tools/ocr-pdf"
                    className="px-5 py-2.5 rounded-md bg-brand-600 hover:bg-brand-700 text-white font-bold text-xs inline-flex items-center gap-2 shadow-md shadow-brand-600/20"
                  >
                    <span>Run OCR PDF on This File</span>
                    <ArrowRight size={14} />
                  </Link>
                  <button
                    onClick={handleReset}
                    className="px-4 py-2.5 rounded-md border border-border text-ink hover:bg-slate-50 dark:hover:bg-surface text-xs font-semibold"
                  >
                    ← Select another PDF
                  </button>
                </div>
              </div>
            )}

            {excelResult && excelResult.canDownload && excelResult.bytes && (
              <div className="p-6 md:p-8 rounded-md bg-surface border border-emerald-200 dark:border-emerald-800 shadow-subtle space-y-6 text-left animate-in fade-in duration-200">
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-border">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-md bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                      <FileSpreadsheet size={22} />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-ink">{excelResult.filename}</h3>
                      <span className="text-xs text-muted font-medium">
                        {((excelResult.bytes?.byteLength || 0) / 1024).toFixed(1)} KB • Open XML Workbook (.xlsx)
                      </span>
                    </div>
                  </div>

                  <AnimatedDownloadButton
                    compact
                    label="Download .xlsx Workbook"
                    successLabel="Started"
                    ariaLabel={`Download Excel workbook ${excelResult.filename}`}
                    onDownload={() => {
                      if (excelResult.bytes) downloadFile(excelResult.bytes, excelResult.filename, 'xlsx');
                    }}
                  />
                </div>

                {/* Metrics Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-md bg-paper border border-border">
                    <span className="text-[10px] uppercase font-bold text-muted block">Pages Processed</span>
                    <span className="text-base font-bold text-ink">{excelResult.pagesProcessed}</span>
                  </div>
                  <div className="p-3.5 rounded-md bg-paper border border-border">
                    <span className="text-[10px] uppercase font-bold text-muted block">Worksheets</span>
                    <span className="text-base font-bold text-ink">{excelResult.sheetCount}</span>
                  </div>
                  <div className="p-3.5 rounded-md bg-paper border border-border">
                    <span className="text-[10px] uppercase font-bold text-muted block">Rows Detected</span>
                    <span className="text-base font-bold text-ink">{excelResult.rowCount}</span>
                  </div>
                  <div className="p-3.5 rounded-md bg-paper border border-border">
                    <span className="text-[10px] uppercase font-bold text-muted block">Grid Confidence</span>
                    <span className="text-base font-bold text-ink">{excelResult.confidence}%</span>
                  </div>
                </div>

                {/* Structure Confidence Badge */}
                <div className="flex items-center gap-2">
                  <span
                    className={`px-3 py-1 rounded-lg text-xs font-bold ${excelResult.isTableStructured
                      ? 'bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                      : 'bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-200 dark:border-amber-800'
                      }`}
                  >
                    {excelResult.isTableStructured ? '✓ Structured Table Grid Inferred' : '• Narrative Text Layout Preserved'}
                  </span>
                </div>

                {/* Warnings if any */}
                {excelResult.warnings && excelResult.warnings.length > 0 && (
                  <div className="p-3 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 space-y-1">
                    {excelResult.warnings.map((w, idx) => (
                      <p key={idx}>• {w}</p>
                    ))}
                  </div>
                )}

                {/* Interactive Table Preview */}
                {excelResult.previewRows && excelResult.previewRows.length > 0 && (
                  <div className="space-y-2">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted">
                      Worksheet Table Preview (First {excelResult.previewRows.length} rows)
                    </h4>
                    <div className="border border-border rounded-md overflow-x-auto max-h-64">
                      <table className="w-full text-xs text-left border-collapse">
                        <tbody>
                          {excelResult.previewRows.map((row, rIdx) => (
                            <tr
                              key={rIdx}
                              className={
                                rIdx === 0
                                  ? 'bg-paper font-bold border-b border-border'
                                  : rIdx % 2 === 0
                                    ? 'bg-surface border-b border-border/60'
                                    : 'bg-slate-50/60 dark:bg-slate-800/40 border-b border-border/60'
                              }
                            >
                              {row.map((cell, cIdx) => (
                                <td key={cIdx} className="p-2.5 border-r border-border dark:border-slate-700/60 truncate max-w-xs">
                                  {cell || <span className="text-slate-300 dark:text-slate-600">—</span>}
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}

                <div className="pt-2 flex justify-between items-center">
                  <button onClick={handleReset} className="text-xs font-semibold text-muted hover:text-emerald-600">
                    ← Convert another document
                  </button>
                  <AnimatedDownloadButton
                    compact
                    label={`Download ${excelResult.filename}`}
                    successLabel="Started"
                    ariaLabel={`Download Excel workbook ${excelResult.filename}`}
                    onDownload={() => {
                      if (excelResult.bytes) downloadFile(excelResult.bytes, excelResult.filename, 'xlsx');
                    }}
                  />
                </div>
              </div>
            )}

            {/* 2. REPAIR PDF DIAGNOSTIC CARD */}
            {repairDiagnostic && (
              <div className="p-6 md:p-8 rounded-md bg-surface border border-border shadow-subtle space-y-4 text-left animate-in fade-in duration-200">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-md flex items-center justify-center shrink-0 ${repairDiagnostic.status === 'Healthy' || repairDiagnostic.status === 'Repaired'
                      ? 'bg-emerald-50 text-emerald-600'
                      : repairDiagnostic.status === 'Partially Recovered' || repairDiagnostic.status === 'Parsed, Not Verified'
                        ? 'bg-amber-50 text-amber-600'
                        : 'bg-rose-50 text-rose-600'
                      }`}
                  >
                    <Wrench size={20} />
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-ink">
                      Diagnostic Result: {repairDiagnostic.status}
                    </h3>
                    <span className="text-xs text-muted">
                      {repairDiagnostic.recoveredPages} page(s) parsed/recovered • {repairDiagnostic.failedPages} failed • {repairDiagnostic.dualParserVerified ? 'Dual-parser verified' : 'Not dual-parser verified'}
                    </span>
                  </div>
                </div>

                <div className="p-4 rounded-md bg-paper space-y-2 text-xs font-mono text-ink">
                  <h4 className="font-bold text-muted uppercase tracking-wider text-[10px]">Parser Diagnostics</h4>
                  {repairDiagnostic.diagnostics.map((d, i) => (
                    <p key={i}>• {d}</p>
                  ))}
                </div>

                <button onClick={handleReset} className="text-xs font-semibold text-muted hover:text-brand">
                  Analyze another file
                </button>
              </div>
            )}

            {/* 3. OCR RESULT CARD WITH UTF-8 TRANSCRIPT EXPORT & ZERO-CHARACTER DIAGNOSTICS */}
            {ocrResult && (!ocrResult.hasReadableText || !ocrResult.bytes) && (
              <div className="p-6 md:p-8 rounded-md bg-surface border border-amber-300 dark:border-amber-700/60 shadow-subtle space-y-5 text-left animate-in fade-in duration-200">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <AlertTriangle size={26} />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-lg font-bold text-ink">
                      No Readable Characters Detected
                    </h3>
                    <p className="text-sm text-muted leading-relaxed">
                      {ocrResult.disclaimer}
                    </p>
                  </div>
                </div>

                <div className="p-4 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                  <div className="font-bold uppercase tracking-wider text-[11px] flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                    <span>💡 Scan Quality Recommendation</span>
                  </div>
                  <p>
                    {ocrResult.recommendation ||
                      'Please ensure the scan has sufficient resolution (150–300 DPI), clear contrast, upright orientation, and is not a blank sheet.'}
                  </p>
                </div>

                <div className="pt-2">
                  <button
                    onClick={handleReset}
                    className="px-5 py-2.5 rounded-md border border-border text-ink hover:bg-slate-50 dark:hover:bg-surface text-xs font-semibold"
                  >
                    ← Try another file or scan
                  </button>
                </div>
              </div>
            )}

            {ocrResult && ocrResult.hasReadableText && ocrResult.bytes && (
              <div className="p-6 md:p-8 rounded-md bg-surface border border-emerald-200 dark:border-emerald-800 shadow-subtle space-y-4 text-left animate-in fade-in duration-200">
                <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-border">
                  <div>
                    <h3 className="text-base font-bold text-ink">{ocrResult.verifiedSearchable ? 'Searchable OCR PDF & Transcript Ready' : 'OCR PDF & UTF-8 Transcript Ready — PDF search layer not fully verified'}</h3>
                    <span className="text-xs text-muted">
                      {ocrResult.totalPages} pages processed • {ocrResult.recognizedCharCount} characters recognized
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <AnimatedDownloadButton
                      compact
                      label="Download Transcript (.txt)"
                      successLabel="Started"
                      ariaLabel="Download OCR transcript as a text file"
                      onDownload={() => {
                        downloadFile(
                          new TextEncoder().encode(ocrResult.transcriptText),
                          sanitizeDownloadFilename(ocrResult.transcriptFilename, 'txt'),
                          'txt'
                        );
                      }}
                    />
                    <AnimatedDownloadButton
                      compact
                      label={ocrResult.verifiedSearchable ? 'Download Searchable PDF' : 'Download OCR PDF (search limits apply)'}
                      successLabel="Started"
                      ariaLabel={`Download OCR PDF ${ocrResult.filename}; full searchability: ${ocrResult.verifiedSearchable ? 'verified' : 'not verified'}`}
                      disabled={!ocrResult.bytes}
                      onDownload={() => {
                        if (ocrResult.bytes) {
                          downloadFile(ocrResult.bytes, sanitizeDownloadFilename(ocrResult.filename, 'pdf'), 'pdf');
                        }
                      }}
                    />
                  </div>
                </div>
                <p className="text-xs text-muted italic">{ocrResult.disclaimer}</p>
                <div className="p-3.5 rounded-md bg-paper max-h-48 overflow-y-auto font-mono text-xs text-ink whitespace-pre-wrap">
                  {ocrResult.transcriptText.slice(0, 1200)}...
                </div>
              </div>
            )}

            {/* 4. GENERIC RESULT PANEL FOR BINARY FILES */}
            {resultFiles && !excelResult && !ocrResult && (
              <ResultPanel
                files={resultFiles}
                originalSize={accurateCompressStats?.originalSize}
                newSize={accurateCompressStats?.newSize}
                onReset={handleReset}
              />
            )}

            {/* 5. LOCAL DOCUMENT SUMMARIZER RESULT VIEW WITH .MD AND .TXT EXPORTS */}
            {aiSummary && aiSummary.isScannedWarning && (
              <div className="p-6 md:p-8 rounded-md bg-surface border border-amber-300 dark:border-amber-700/60 shadow-subtle space-y-5 text-left animate-in fade-in duration-200">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <AlertTriangle size={26} />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-lg font-bold text-ink">
                      Scanned / Image-Only Document Detected
                    </h3>
                    <p className="text-sm text-muted leading-relaxed">
                      {aiSummary.summary.overview}
                    </p>
                  </div>
                </div>

                <div className="p-4 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                  <div className="font-bold uppercase tracking-wider text-[11px] flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
                    <span>💡 Recommendation</span>
                  </div>
                  <p>
                    Because this document contains no selectable digital text, an executive summary cannot be generated from image pixels. Please run OCR PDF first to recognize the text.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Link
                    href="/tools/ocr-pdf"
                    className="px-5 py-2.5 rounded-md bg-brand-600 hover:bg-brand-700 text-white font-bold text-xs inline-flex items-center gap-2 shadow-md shadow-brand-600/20"
                  >
                    <span>Run OCR PDF on This File</span>
                    <ArrowRight size={14} />
                  </Link>
                  <button
                    onClick={handleReset}
                    className="px-4 py-2.5 rounded-md border border-border text-ink hover:bg-slate-50 dark:hover:bg-surface text-xs font-semibold"
                  >
                    ← Select another PDF
                  </button>
                </div>
              </div>
            )}

            {aiSummary && !aiSummary.isScannedWarning && (
              <div className="p-6 md:p-8 rounded-md bg-surface border border-indigo-200 dark:border-indigo-800 shadow-subtle space-y-6 animate-in fade-in duration-200 text-left">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-border">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-md bg-brand/10 text-brand flex items-center justify-center">
                      <Sparkles size={18} />
                    </div>
                    <div>
                      <h3 className="text-base font-bold text-ink">Structured Document Overview</h3>
                      <span className="text-[11px] text-muted font-medium">{aiSummary.engineLabel}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <AnimatedDownloadButton
                      compact
                      label="Download .md"
                      successLabel="Started"
                      ariaLabel="Download AI document summary as Markdown"
                      onDownload={() => {
                        const cleanBase = sanitizeBaseName(selectedFiles[0]?.name || 'Document');
                        const mdContent = formatSummaryAsMarkdown(aiSummary, cleanBase);
                        downloadFile(
                          new TextEncoder().encode(mdContent),
                          sanitizeDownloadFilename(cleanBase, 'md', 'Summary'),
                          'md'
                        );
                      }}
                    />
                    <AnimatedDownloadButton
                      compact
                      label="Download .txt"
                      successLabel="Started"
                      ariaLabel="Download AI document summary as plain text"
                      onDownload={() => {
                        const cleanBase = sanitizeBaseName(selectedFiles[0]?.name || 'Document');
                        const txtContent = formatSummaryAsPlainText(aiSummary, cleanBase);
                        downloadFile(
                          new TextEncoder().encode(txtContent),
                          sanitizeDownloadFilename(cleanBase, 'txt', 'Summary'),
                          'txt'
                        );
                      }}
                    />
                    <button
                      onClick={() => {
                        navigator.clipboard.writeText(JSON.stringify(aiSummary.summary, null, 2));
                        alert('Copied summary to clipboard!');
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs font-semibold text-brand hover:underline inline-flex items-center gap-1"
                    >
                      <Copy size={13} />
                      <span>Copy</span>
                    </button>
                  </div>
                </div>

                <div className="rounded-md border border-border bg-paper px-3 py-2 text-xs text-muted">
                  <p className="font-semibold text-ink">Extraction coverage</p>
                  <p>{aiSummary.progressMessage}</p>
                  {(aiSummary.pagesFailed > 0 || aiSummary.pagesWithoutText > 0) && (
                    <p className="mt-1 text-amber-800 dark:text-amber-300">
                      This summary is based only on pages with successfully extracted selectable text. Check the source PDF for blank, scanned, or unreadable pages.
                    </p>
                  )}
                </div>

                <div className="space-y-4">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-muted mb-1">Executive Overview</h4>
                    <p className="text-sm text-ink leading-relaxed">{aiSummary.summary.overview}</p>
                  </div>

                  {aiSummary.summary.keyPoints && aiSummary.summary.keyPoints.length > 0 && (
                    <div>
                      <h4 className="text-xs font-bold uppercase tracking-wider text-muted mb-2">Key Takeaways</h4>
                      <ul className="space-y-1.5">
                        {aiSummary.summary.keyPoints.map((pt, idx) => (
                          <li key={idx} className="text-xs text-ink flex items-start gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-brand text-brand-fg mt-1.5 shrink-0" />
                            <span>{pt}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <button onClick={handleReset} className="text-xs font-semibold text-muted hover:text-brand">
                  Analyze another document
                </button>
              </div>
            )}

            {/* 6. TRANSLATION RESULT VIEW */}
            {translationResult && translationResult.isScannedWarning && (
              <div className="p-6 md:p-8 rounded-md bg-surface border border-amber-300 dark:border-amber-700/60 shadow-subtle space-y-5 text-left animate-in fade-in duration-200">
                <div className="flex items-start gap-4">
                  <div className="w-12 h-12 rounded-md bg-amber-100 dark:bg-amber-950/70 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                    <AlertTriangle size={26} />
                  </div>
                  <div className="space-y-1">
                    <h3 className="text-lg font-bold text-ink">
                      Scanned / Image-Only Document Detected
                    </h3>
                    <p className="text-sm text-muted leading-relaxed">
                      {translationResult.unsupportedMessage ||
                        'This document contains zero selectable text across all analyzed pages. Please run OCR PDF first.'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Link
                    href="/tools/ocr-pdf"
                    className="px-5 py-2.5 rounded-md bg-brand-600 hover:bg-brand-700 text-white font-bold text-xs inline-flex items-center gap-2 shadow-md shadow-brand-600/20"
                  >
                    <span>Run OCR PDF on This File</span>
                    <ArrowRight size={14} />
                  </Link>
                  <button
                    onClick={handleReset}
                    className="px-4 py-2.5 rounded-md border border-border text-ink hover:bg-slate-50 dark:hover:bg-surface text-xs font-semibold"
                  >
                    ← Select another PDF
                  </button>
                </div>
              </div>
            )}

            {translationResult && !translationResult.isScannedWarning && (
              <div className="p-6 md:p-8 rounded-md bg-surface border border-indigo-200 dark:border-indigo-800 shadow-subtle space-y-4 text-left animate-in fade-in duration-200">
                <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-border">
                  <div>
                    <h3 className="text-base font-bold text-ink">
                      Glossary-Based Text Review ({translationResult.targetLang})
                    </h3>
                    <span className="text-xs text-muted">{translationResult.engineLabel}</span>
                  </div>
                  {translationResult.translatedText && (
                    <div className="flex gap-2">
                      <AnimatedDownloadButton
                        compact
                        label="Download text review"
                        successLabel="Started"
                        ariaLabel={`Download glossary text review for ${translationResult.targetLang}`}
                        onDownload={() => {
                          const cleanBase = sanitizeBaseName(selectedFiles[0]?.name || 'Document');
                          downloadFile(
                            new TextEncoder().encode(translationResult.translatedText),
                            sanitizeDownloadFilename(cleanBase, 'txt', 'Translated'),
                            'txt'
                          );
                        }}
                      />
                      <button
                        onClick={() => {
                          navigator.clipboard.writeText(translationResult.translatedText);
                          alert('Translation copied to clipboard!');
                        }}
                        className="px-3 py-1.5 rounded-lg text-xs font-semibold text-brand hover:underline inline-flex items-center gap-1"
                      >
                        <Copy size={13} />
                        <span>Copy</span>
                      </button>
                    </div>
                  )}
                </div>

                <p className="rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/30 dark:text-amber-200">
                  This is a local terminology glossary, not full-sentence machine translation. Only matched terms are substituted. Original English, blank/scanned pages, and pages with extraction failures are explicitly marked; review the source PDF before relying on this text.
                </p>

                {translationResult.translatedText ? (
                  <textarea
                    readOnly
                    value={translationResult.translatedText}
                    rows={12}
                    className="w-full p-4 rounded-md bg-paper font-mono text-xs text-ink border border-border resize-y"
                  />
                ) : (
                  <div className="p-4 rounded-md bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800 text-xs text-amber-900 dark:text-amber-200 space-y-2">
                    <p className="font-bold">No text could be exported from the analyzed pages</p>
                    <p>{translationResult.unsupportedMessage}</p>
                  </div>
                )}

                <button onClick={handleReset} className="text-xs font-semibold text-muted hover:text-brand">
                  Translate another document
                </button>
              </div>
            )}

            {/* Responsive Bottom Ad Slot */}
            <AdSlot placement="banner" className="mt-6" />
          </div>
        )}
      </div>
    </ToolLayout>
  );
}
