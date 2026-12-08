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
export class SupabasePrivateReceiptStorageAdapter implements ReceiptStorageAdapter {
  constructor(
    private readonly adminSupabase: any,
    private readonly bucket = getReceiptStorageBucket()
  ) {}

  async putPdf(storagePath: string, pdfBytes: Buffer): Promise<StoredPdfObject> {
    const { error } = await this.adminSupabase.storage
      .from(this.bucket)
      .upload(storagePath, pdfBytes, {
        contentType: 'application/pdf',
        upsert: false,
      });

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
    const { data, error } = await this.adminSupabase.storage
      .from(this.bucket)
      .download(storagePath);

    if (error) {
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
      return null;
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

    const arrayBuffer = await data.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  async deletePdf(storagePath: string): Promise<void> {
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
  }
}
