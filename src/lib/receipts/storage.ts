import crypto from 'node:crypto';
import { getReceiptStorageBucket } from './config';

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
      throw new Error(`RECEIPT_STORAGE_UPLOAD_FAILED: ${error.message || 'Unknown storage error'}`);
    }

    const sha256 = crypto.createHash('sha256').update(pdfBytes).digest('hex');
    return { storagePath, sha256, sizeBytes: pdfBytes.length };
  }

  async getPdf(storagePath: string): Promise<Buffer | null> {
    const { data, error } = await this.adminSupabase.storage
      .from(this.bucket)
      .download(storagePath);

    if (error || !data) {
      return null;
    }

    const arrayBuffer = await data.arrayBuffer();
    return Buffer.from(arrayBuffer);
  }

  async deletePdf(storagePath: string): Promise<void> {
    await this.adminSupabase.storage.from(this.bucket).remove([storagePath]);
  }
}
