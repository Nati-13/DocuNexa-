import crypto from 'node:crypto';
import { getReceiptStorageBucket } from './config';
import { recordSystemError } from '@/lib/monitoring/errorTracker';

export interface StoredPdfObject {
  storagePath: string;
  sha256: string;
  sizeBytes: number;
}

export interface ReceiptStorageAdapter {
  putPdf(storagePath: string, pdfBytes: Buffer): Promise<StoredPdfObject>;
  getPdf(storagePath: string): Promise<Buffer | null>;
  deletePdf(storagePath: string): Promise<void>;
}

/**
 * Generates a safe, non-predictable private object path containing zero customer PII.
 */
export function buildSafeReceiptObjectPath(receiptId: string): string {
  const randomSuffix = crypto.randomBytes(12).toString('hex');
  return `receipts/${receiptId}-${randomSuffix}.pdf`;
}

/**
 * In-memory storage adapter for isolated unit/integration tests.
 */
export class InMemoryReceiptStorageAdapter implements ReceiptStorageAdapter {
  private readonly store = new Map<string, Buffer>();

  async putPdf(storagePath: string, pdfBytes: Buffer): Promise<StoredPdfObject> {
    const copy = Buffer.from(pdfBytes);
    this.store.set(storagePath, copy);
    const sha256 = crypto.createHash('sha256').update(copy).digest('hex');
    return { storagePath, sha256, sizeBytes: copy.length };
  }

  async getPdf(storagePath: string): Promise<Buffer | null> {
    const found = this.store.get(storagePath);
    return found ? Buffer.from(found) : null;
  }

  async deletePdf(storagePath: string): Promise<void> {
    this.store.delete(storagePath);
  }
}

/**
 * Server-only Supabase private bucket storage adapter.
 * Never exposes public URLs or service credentials to clients.
 */
function isMissingPrivateReceiptObjectError(error: any): boolean {
  // Supabase's current Storage error model uses NoSuchKey (404). The legacy
  // response shape may expose not_found/httpStatusCode instead. Do not treat
  // NoSuchBucket, AccessDenied, or service errors as a missing PDF.
  const code = [
    error?.error,
    error?.code,
    error?.name,
  ].find((value) => typeof value === 'string') as string | undefined;
  const status = Number(error?.statusCode ?? error?.status ?? error?.httpStatusCode);
  return code === 'NoSuchKey' || code === 'not_found' || (!code && status === 404);
}

export class SupabasePrivateReceiptStorageAdapter implements ReceiptStorageAdapter {
  constructor(
    private readonly adminSupabase: any,
    private readonly bucket = getReceiptStorageBucket()
  ) {}

  async putPdf(storagePath: string, pdfBytes: Buffer): Promise<StoredPdfObject> {
    let error: any = null;
    try {
      const result = await this.adminSupabase.storage
        .from(this.bucket)
        .upload(storagePath, pdfBytes, {
          contentType: 'application/pdf',
          upsert: false,
        });
      error = result.error;
    } catch {
      await recordSystemError({
        source: 'database',
        severity: 'critical',
        code: 'RECEIPT_STORAGE_UPLOAD_EXCEPTION',
        message: 'An exception interrupted the private receipt PDF upload.',
        route: '/internal/receipt-storage',
      });
      throw new Error('RECEIPT_STORAGE_UPLOAD_FAILED');
    }

    if (error) {
      await recordSystemError({
        source: 'database',
        severity: 'critical',
        code: 'RECEIPT_STORAGE_UPLOAD_FAILED',
        message: 'A signed receipt PDF could not be uploaded to private storage.',
        route: '/internal/receipt-storage',
        details: {
          storageCode: typeof error.statusCode === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.statusCode)
            ? error.statusCode
            : 'STORAGE_UPLOAD_FAILED',
        },
      });
      throw new Error('RECEIPT_STORAGE_UPLOAD_FAILED');
    }

    const sha256 = crypto.createHash('sha256').update(pdfBytes).digest('hex');
    return { storagePath, sha256, sizeBytes: pdfBytes.length };
  }

  async getPdf(storagePath: string): Promise<Buffer | null> {
    let data: any = null;
    let error: any = null;
    try {
      const result = await this.adminSupabase.storage
        .from(this.bucket)
        .download(storagePath);
      data = result.data;
      error = result.error;
    } catch {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'RECEIPT_STORAGE_DOWNLOAD_EXCEPTION',
        message: 'An exception interrupted the private receipt PDF download.',
        route: '/internal/receipt-storage',
      });
      throw new Error('RECEIPT_STORAGE_DOWNLOAD_FAILED');
    }

    if (error) {
      if (isMissingPrivateReceiptObjectError(error)) {
        await recordSystemError({
          source: 'database',
          severity: 'warning',
          code: 'RECEIPT_STORAGE_OBJECT_MISSING',
          message: 'A receipt record references a private PDF object that is not present in storage.',
          route: '/internal/receipt-storage',
          details: {
            storageCode: typeof error.statusCode === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.statusCode)
              ? error.statusCode
              : 'NoSuchKey',
          },
        });
        return null;
      }

      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'RECEIPT_STORAGE_DOWNLOAD_FAILED',
        message: 'A private receipt PDF could not be downloaded from storage.',
        route: '/internal/receipt-storage',
        details: {
          storageCode: typeof error.statusCode === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.statusCode)
            ? error.statusCode
            : 'STORAGE_DOWNLOAD_FAILED',
        },
      });
      throw new Error('RECEIPT_STORAGE_DOWNLOAD_FAILED');
    }

    if (!data) {
      await recordSystemError({
        source: 'database',
        severity: 'warning',
        code: 'RECEIPT_STORAGE_OBJECT_MISSING',
        message: 'A receipt record references a private PDF object that is not present in storage.',
        route: '/internal/receipt-storage',
      });
      return null;
    }

    try {
      const arrayBuffer = await data.arrayBuffer();
      return Buffer.from(arrayBuffer);
    } catch {
      await recordSystemError({
        source: 'database',
        severity: 'error',
        code: 'RECEIPT_STORAGE_BUFFER_READ_FAILED',
        message: 'The private receipt PDF response could not be read into memory.',
        route: '/internal/receipt-storage',
      });
      throw new Error('RECEIPT_STORAGE_BUFFER_READ_FAILED');
    }
  }

  async deletePdf(storagePath: string): Promise<void> {
    try {
      const { error } = await this.adminSupabase.storage.from(this.bucket).remove([storagePath]);
      if (error) {
        await recordSystemError({
          source: 'database',
          severity: 'warning',
          code: 'RECEIPT_STORAGE_DELETE_FAILED',
          message: 'An orphaned or superseded private receipt PDF object could not be removed.',
          route: '/internal/receipt-storage',
          details: {
            storageCode: typeof error.statusCode === 'string' && /^[A-Z0-9_]{1,40}$/.test(error.statusCode)
              ? error.statusCode
              : 'STORAGE_DELETE_FAILED',
          },
        });
      }
    } catch {
      await recordSystemError({
        source: 'database',
        severity: 'warning',
        code: 'RECEIPT_STORAGE_DELETE_EXCEPTION',
        message: 'An exception prevented a private receipt PDF object from being removed.',
        route: '/internal/receipt-storage',
      });
    }
  }
}
