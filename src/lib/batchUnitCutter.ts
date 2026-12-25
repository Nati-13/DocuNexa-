import { inspectPdfDocument, extractPdfTextPages } from '@/lib/pdfReader';
import { detectDocumentUnits } from '@/lib/detector';
import { executeCutPlan, createZipBundle } from '@/lib/cutter';

type BatchPart = ReturnType<typeof detectDocumentUnits>['parts'][number];
type BatchSlice = { filename: string; bytes: Uint8Array };

export type BatchJobStatus =
  | 'queued'
  | 'analyzing'
  | 'ready'
  | 'cutting'
  | 'done'
  | 'error'
  | 'cancelled';

export interface BatchUnitCutterJob {
  id: string;
  file: File;
  baseName: string;
  status: BatchJobStatus;
  progress: number;
  pageCount: number;
  parts: BatchPart[];
  isUncertain: boolean;
  isBoundariesConfirmed: boolean;
  failedPages?: number[];
  isExtractionIncomplete?: boolean;
  slices: BatchSlice[];
  error?: string;
  abortController: AbortController;
}

export function computeRecommendedConcurrency(
  hardwareConcurrency?: number,
  deviceMemoryGb?: number,
): number {
  const cores = hardwareConcurrency ?? (typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : 4) ?? 4;
  const mem =
    deviceMemoryGb ??
    (typeof navigator !== 'undefined'
      ? (navigator as Navigator & { deviceMemory?: number }).deviceMemory
      : undefined);

  let limit = cores <= 2 ? 1 : cores <= 4 ? 2 : 3;
  if (typeof mem === 'number') {
    if (mem <= 2) limit = 1;
    else if (mem <= 4) limit = Math.min(limit, 2);
  }
  return Math.max(1, Math.min(3, limit));
}

export function sanitizeBaseName(fileName: string): string {
  return fileName.replace(/\.pdf$/i, '').replace(/[^a-zA-Z0-9._-]+/g, '_').replace(/^_+|_+$/g, '') || 'document';
}

export function createBatchJobs(files: File[]): BatchUnitCutterJob[] {
  const usedNames = new Map<string, number>();
  return files.map((file, idx) => {
    const rawBase = sanitizeBaseName(file.name);
    const count = usedNames.get(rawBase) ?? 0;
    usedNames.set(rawBase, count + 1);
    const baseName = count === 0 ? rawBase : `${rawBase}_${count + 1}`;
    return {
      id: `batch-job-${idx}-${Date.now()}`,
      file,
      baseName,
      status: 'queued',
      progress: 0,
      pageCount: 0,
      parts: [],
      isUncertain: false,
      isBoundariesConfirmed: false,
      failedPages: [],
      isExtractionIncomplete: false,
      slices: [],
      abortController: new AbortController(),
    };
  });
}

export async function runBatchPool<T>(
  items: T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<void>,
  shouldStop?: () => boolean,
): Promise<void> {
  const limit = Math.max(1, Math.min(3, concurrency));
  let nextIndex = 0;

  async function runNext(): Promise<void> {
    while (nextIndex < items.length) {
      if (shouldStop?.()) return;
      const current = nextIndex++;
      await worker(items[current], current);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => runNext());
  await Promise.all(workers);
}

export async function analyzeBatchJob(
  job: BatchUnitCutterJob,
  onUpdate: (job: BatchUnitCutterJob) => void,
): Promise<void> {
  if (job.abortController.signal.aborted) {
    job.status = 'cancelled';
    onUpdate({ ...job });
    return;
  }

  job.status = 'analyzing';
  job.progress = 5;
  onUpdate({ ...job });

  try {
    const buffer = await job.file.arrayBuffer();
    if (job.abortController.signal.aborted) {
      job.status = 'cancelled';
      onUpdate({ ...job });
      return;
    }

    const inspection = await inspectPdfDocument(buffer);
    job.pageCount = inspection.totalPages;
    job.progress = 20;
    onUpdate({ ...job });

    const extraction = await extractPdfTextPages(
      buffer,
      (currentPage: number) => {
        job.progress = 20 + Math.round((currentPage / Math.max(1, job.pageCount)) * 65);
        onUpdate({ ...job });
      },
      () => job.abortController.signal.aborted,
    );

    if (job.abortController.signal.aborted) {
      job.status = 'cancelled';
      onUpdate({ ...job });
      return;
    }

    const detected = detectDocumentUnits(
      extraction.pages,
      extraction.totalPages,
      job.file.name,
      extraction.outlines ?? undefined,
    );
    job.failedPages = extraction.failedPages ?? [];
    job.isExtractionIncomplete = Boolean(extraction.isExtractionIncomplete);
    job.parts = detected.parts;
    job.isUncertain = detected.isUncertain || job.isExtractionIncomplete;
    job.isBoundariesConfirmed = !job.isUncertain;
    job.status = 'ready';
    job.progress = 100;
    onUpdate({ ...job });
  } catch (err) {
    if (job.abortController.signal.aborted) {
      job.status = 'cancelled';
    } else {
      job.status = 'error';
      job.error = err instanceof Error ? err.message : 'Failed to analyze PDF.';
    }
    onUpdate({ ...job });
  }
}

export async function cutBatchJob(
  job: BatchUnitCutterJob,
  onUpdate: (job: BatchUnitCutterJob) => void,
): Promise<void> {
  if (job.abortController.signal.aborted || job.status !== 'ready') return;
  job.status = 'cutting';
  job.progress = 10;
  onUpdate({ ...job });

  try {
    const buffer = await job.file.arrayBuffer();
    const slices = await executeCutPlan(
      buffer,
      job.parts,
      (state) => {
        const doneCount = state.items.filter((i) => i.status === 'done').length;
        job.progress = 10 + Math.round((doneCount / Math.max(1, state.items.length)) * 85);
        onUpdate({ ...job });
      },
      () => job.abortController.signal.aborted,
      { isUncertain: job.isUncertain, isConfirmed: job.isBoundariesConfirmed },
    );

    if (job.abortController.signal.aborted) {
      job.status = 'cancelled';
      job.slices = [];
      onUpdate({ ...job });
      return;
    }

    const completedItems = slices.filter(
      (s) => s.status === 'done' && Boolean(s.bytes && s.bytes.length > 0),
    );

    if (
      slices.length === job.parts.length &&
      completedItems.length === job.parts.length
    ) {
      job.slices = completedItems.map((s) => ({
        filename: `${job.baseName}/${s.filename}`,
        bytes: s.bytes!,
      }));
      job.status = 'done';
      job.progress = 100;
    } else {
      const failedItem = slices.find((s) => s.status === 'error' && s.error);
      const failedCount = Math.max(1, job.parts.length - completedItems.length);
      job.slices = [];
      job.status = 'error';
      job.error =
        failedItem?.error ??
        `Failed to cut ${failedCount} of ${job.parts.length} chapters.`;
    }
    onUpdate({ ...job });
  } catch (err) {
    job.slices = [];
    if (job.abortController.signal.aborted) {
      job.status = 'cancelled';
    } else {
      job.status = 'error';
      job.error = err instanceof Error ? err.message : 'Failed to cut PDF.';
    }
    onUpdate({ ...job });
  }
}

export async function buildCombinedBatchZip(jobs: BatchUnitCutterJob[]): Promise<Blob> {
  const allSlices = jobs.filter((j) => j.status === 'done').flatMap((j) => j.slices);
  if (allSlices.length === 0) {
    throw new Error('No completed PDF slices available to bundle.');
  }
  return createZipBundle(allSlices);
}
