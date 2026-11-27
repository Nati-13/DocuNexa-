/**
 * DocuNexa — Level 2 Upload Defense & Binary Security Engine
 *
 * Implements Level 2 file and upload defense:
 * 1. Magic-byte (file signature) validation across supported file types.
 * 2. Instant neutralization & rejection of executables, scripts, and EICAR payloads.
 * 3. File complexity & zip bomb decompression protection with stream-bounded extraction.
 * 4. Active content inspection in PDFs (JavaScript, Launch, EmbeddedFiles).
 * 5. Strict rejection of empty or detached byte buffers.
 *
 * Note on Malware Scanning Scope:
 * This engine performs deterministic binary signature validation, executable header
 * rejection (DOS MZ/PE, ELF, shell scripts), and standard EICAR test string detection.
 * It is NOT a full heuristic antivirus engine (such as ClamAV or commercial AV scanners).
 * Enterprise-grade multi-engine antivirus scanning for production server workloads requires
 * an external sandboxed scanning pipeline.
 */

import JSZip from 'jszip';
import { isUploadsEnabled } from './killSwitches';

export type SupportedFileType = 'pdf' | 'jpg' | 'png' | 'docx' | 'xlsx' | 'pptx' | 'html';

export interface FileValidationResult {
  valid: boolean;
  detectedType?: string;
  error?: string;
  errorCode?: 'INVALID_SIGNATURE' | 'MALICIOUS_EXECUTABLE' | 'EICAR_DETECTED' | 'EXCEEDS_SIZE_LIMIT' | 'ZIP_BOMB_DETECTED' | 'EMPTY_FILE' | 'UPLOADS_PAUSED';
  hasActiveContent?: boolean;
  activeContentFlags?: string[];
}

export interface UploadDefenseOptions {
  maxSizeBytes?: number;
  expectedType?: SupportedFileType;
  allowActiveContent?: boolean;
  maxDecompressionRatio?: number;
  isServerUpload?: boolean;
}

const DEFAULT_MAX_SIZE_BYTES = 100 * 1024 * 1024; // 100 MB
const DEFAULT_MAX_DECOMPRESSION_RATIO = 100; // 100:1 ratio limit

// Common magic bytes signatures
const SIGNATURES = {
  PDF: [0x25, 0x50, 0x44, 0x46, 0x2d], // %PDF-
  PNG: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], // \x89PNG\r\n\x1a\n
  JPEG: [0xff, 0xd8, 0xff], // \xFF\xD8\xFF
  ZIP: [0x50, 0x4b, 0x03, 0x04], // PK\x03\x04 (ZIP / OpenXML)
  DOS_MZ: [0x4d, 0x5a], // MZ (DOS/PE executable)
  ELF: [0x7f, 0x45, 0x4c, 0x46], // \x7FELF (Linux/Unix binary)
  SHELL: [0x23, 0x21], // #! (Unix shell script)
};

// EICAR standard antivirus test file signature (first 28 chars)
const EICAR_PREFIX = 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$';

/**
 * Validates any raw binary buffer against Level 2 upload defense rules.
 */
export function validateUploadBinary(
  bytes: Uint8Array | ArrayBuffer,
  options: UploadDefenseOptions = {}
): FileValidationResult {
  // 0. Operational Kill Switch Check (fail-closed ONLY if server uploads are explicitly requested)
  if (options.isServerUpload && !isUploadsEnabled()) {
    return {
      valid: false,
      error: 'Security alert: Server file uploads are temporarily disabled by administrator kill switch (DOCUNEXA_KILL_SWITCH_UPLOADS).',
      errorCode: 'UPLOADS_PAUSED',
    };
  }

  const rawBytes = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const {
    maxSizeBytes = DEFAULT_MAX_SIZE_BYTES,
    expectedType,
    allowActiveContent = true,
  } = options;

  // 1. Zero-byte check
  if (rawBytes.byteLength === 0) {
    return {
      valid: false,
      error: 'The uploaded file is empty (0 bytes).',
      errorCode: 'EMPTY_FILE',
    };
  }

  // 2. Maximum file size check
  if (rawBytes.byteLength > maxSizeBytes) {
    const maxMb = Math.round(maxSizeBytes / (1024 * 1024));
    return {
      valid: false,
      error: `File size exceeds the allowable limit of ${maxMb} MB.`,
      errorCode: 'EXCEEDS_SIZE_LIMIT',
    };
  }

  // 3. Scan for malicious executable headers (DOS/PE, ELF, Shell scripts)
  if (matchesSignature(rawBytes, SIGNATURES.DOS_MZ, 0)) {
    return {
      valid: false,
      error: 'Security violation: Upload of executable binaries (DOS/Windows PE) is strictly prohibited.',
      errorCode: 'MALICIOUS_EXECUTABLE',
    };
  }

  if (matchesSignature(rawBytes, SIGNATURES.ELF, 0)) {
    return {
      valid: false,
      error: 'Security violation: Upload of Unix/Linux ELF executable binaries is strictly prohibited.',
      errorCode: 'MALICIOUS_EXECUTABLE',
    };
  }

  if (matchesSignature(rawBytes, SIGNATURES.SHELL, 0)) {
    return {
      valid: false,
      error: 'Security violation: Upload of executable scripts is strictly prohibited.',
      errorCode: 'MALICIOUS_EXECUTABLE',
    };
  }

  // 4. EICAR Test Virus detection (for security scanner validation)
  const prefixAscii = String.fromCharCode(...rawBytes.slice(0, 68));
  if (prefixAscii.includes(EICAR_PREFIX)) {
    return {
      valid: false,
      error: 'Security alert: Antivirus test payload (EICAR) detected and neutralized.',
      errorCode: 'EICAR_DETECTED',
    };
  }

  // 5. Detect and verify expected file signatures
  let detectedType: SupportedFileType | 'unknown' = 'unknown';

  if (hasPdfSignature(rawBytes)) {
    detectedType = 'pdf';
  } else if (matchesSignature(rawBytes, SIGNATURES.PNG, 0)) {
    detectedType = 'png';
  } else if (matchesSignature(rawBytes, SIGNATURES.JPEG, 0)) {
    detectedType = 'jpg';
  } else if (matchesSignature(rawBytes, SIGNATURES.ZIP, 0)) {
    // OpenXML documents (.docx, .xlsx, .pptx) are zip archives
    detectedType = 'docx'; // Representative OpenXML
  } else if (isHtmlMarkup(rawBytes)) {
    detectedType = 'html';
  }

  // If a specific type was requested, enforce exact match
  if (expectedType) {
    if (expectedType === 'pdf' && detectedType !== 'pdf') {
      return {
        valid: false,
        detectedType,
        error: 'Invalid PDF document: File does not contain a valid PDF header (%PDF-). Expected genuine PDF document.',
        errorCode: 'INVALID_SIGNATURE',
      };
    }
    if ((expectedType === 'png' || expectedType === 'jpg') && detectedType !== expectedType) {
      return {
        valid: false,
        detectedType,
        error: `Invalid file signature: Expected genuine ${expectedType.toUpperCase()} image header.`,
        errorCode: 'INVALID_SIGNATURE',
      };
    }
  }

  // 6. Inspect PDF active content if type is PDF
  const activeContentFlags: string[] = [];
  if (detectedType === 'pdf') {
    const activeFlags = scanPdfActiveContent(rawBytes);
    if (activeFlags.length > 0) {
      activeContentFlags.push(...activeFlags);
      if (!allowActiveContent) {
        return {
          valid: false,
          detectedType,
          hasActiveContent: true,
          activeContentFlags,
          error: `Security alert: Active executable content (${activeFlags.join(', ')}) detected in PDF.`,
          errorCode: 'MALICIOUS_EXECUTABLE',
        };
      }
    }
  }

  return {
    valid: true,
    detectedType: detectedType === 'unknown' ? undefined : detectedType,
    hasActiveContent: activeContentFlags.length > 0,
    activeContentFlags: activeContentFlags.length > 0 ? activeContentFlags : undefined,
  };
}

/**
 * Checks if raw bytes contain a %PDF- signature within the first 1024 bytes.
 */
function hasPdfSignature(rawBytes: Uint8Array): boolean {
  const searchLimit = Math.min(rawBytes.byteLength - 4, 1024);
  for (let i = 0; i < searchLimit; i++) {
    if (
      rawBytes[i] === 0x25 && // %
      rawBytes[i + 1] === 0x50 && // P
      rawBytes[i + 2] === 0x44 && // D
      rawBytes[i + 3] === 0x46 && // F
      rawBytes[i + 4] === 0x2d    // -
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Checks for HTML markup signatures.
 */
function isHtmlMarkup(rawBytes: Uint8Array): boolean {
  const sample = String.fromCharCode(...rawBytes.slice(0, 100)).trim().toLowerCase();
  return sample.startsWith('<!doctype html') || sample.startsWith('<html') || sample.startsWith('<head');
}

/**
 * Compares bytes against a known byte sequence at a given offset.
 */
function matchesSignature(rawBytes: Uint8Array, signature: number[], offset = 0): boolean {
  if (rawBytes.byteLength < offset + signature.length) return false;
  for (let i = 0; i < signature.length; i++) {
    if (rawBytes[offset + i] !== signature[i]) {
      return false;
    }
  }
  return true;
}

/**
 * Scans a PDF byte stream for active content triggers (/JavaScript, /JS, /Launch, /EmbeddedFiles).
 */
export function scanPdfActiveContent(rawBytes: Uint8Array): string[] {
  const flags: string[] = [];
  // Sample up to first 2MB or entire file for quick signature matching
  const scanLimit = Math.min(rawBytes.byteLength, 2 * 1024 * 1024);
  const view = rawBytes.subarray(0, scanLimit);
  const textChunk =
    typeof TextDecoder !== 'undefined'
      ? new TextDecoder('latin1').decode(view)
      : (() => {
          let out = '';
          const CHUNK = 32768;
          for (let i = 0; i < view.length; i += CHUNK) {
            out += String.fromCharCode(...view.subarray(i, i + CHUNK));
          }
          return out;
        })();

  if (/\/JavaScript\b|\/JS\b/i.test(textChunk)) {
    flags.push('JAVASCRIPT_ACTIONS');
  }
  if (/\/Launch\b/i.test(textChunk)) {
    flags.push('LAUNCH_ACTIONS');
  }
  if (/\/EmbeddedFiles\b/i.test(textChunk)) {
    flags.push('EMBEDDED_FILES');
  }

  return flags;
}

/**
 * Guards against zip bombs by checking compression ratio of archive entries.
 */
export function assertSafeDecompressionRatio(
  compressedSize: number,
  uncompressedSize: number,
  maxRatio = DEFAULT_MAX_DECOMPRESSION_RATIO
): void {
  if (compressedSize <= 0) return;
  const ratio = uncompressedSize / compressedSize;
  if (ratio > maxRatio) {
    throw new Error(
      `Security violation: Archive decompression ratio (${Math.round(ratio)}:1) exceeds maximum safe threshold of ${maxRatio}:1 (Potential Zip Bomb).`
    );
  }
}

export interface ZipDefenseOptions {
  maxEntries?: number;
  maxTotalUncompressedBytes?: number;
  maxSingleEntryBytes?: number;
  maxDecompressionRatio?: number;
  isServerUpload?: boolean;
}

export const DEFAULT_ZIP_DEFENSE_OPTIONS: Required<ZipDefenseOptions> = {
  maxEntries: 500,
  maxTotalUncompressedBytes: 50 * 1024 * 1024, // 50 MB
  maxSingleEntryBytes: 25 * 1024 * 1024, // 25 MB
  maxDecompressionRatio: 100, // 100:1 ratio limit
  isServerUpload: false,
};

/**
 * Safely loads and audits a ZIP / OpenXML archive against zip-bomb and resource exhaustion attacks.
 * Inspects entry count, declared uncompressed size, and decompression ratio BEFORE full extraction.
 */
export async function safeLoadAndValidateZip(
  input: ArrayBuffer | Uint8Array,
  options: ZipDefenseOptions = {}
): Promise<JSZip> {
  if (options.isServerUpload && !isUploadsEnabled()) {
    throw new Error(
      'Server document conversion and archive extraction are temporarily disabled by administrator kill switch (DOCUNEXA_KILL_SWITCH_UPLOADS).'
    );
  }

  const config = { ...DEFAULT_ZIP_DEFENSE_OPTIONS, ...options };
  const rawBytes = input instanceof Uint8Array ? input : new Uint8Array(input);

  if (rawBytes.byteLength === 0) {
    throw new Error('Archive buffer is empty (0 bytes).');
  }

  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(rawBytes);
  } catch (err: any) {
    throw new Error(`Invalid archive: Failed to parse ZIP package headers: ${err.message || err}`);
  }

  const fileNames = Object.keys(zip.files);
  if (fileNames.length > config.maxEntries) {
    throw new Error(
      `Security violation: Archive contains too many entries (${fileNames.length} > ${config.maxEntries}). Potential zip bomb.`
    );
  }

  let totalDeclaredUncompressed = 0;
  let totalCompressed = 0;

  for (const name of fileNames) {
    const file = zip.files[name];
    if (file.dir) continue;

    const data = (file as any)._data;
    const uncompressedSize = data?.uncompressedSize ?? 0;
    const compressedSize = data?.compressedSize ?? 0;

    // Detect malformed negative size metadata (signed 32-bit wrap or corruption)
    if (uncompressedSize < 0 || compressedSize < 0) {
      throw new Error(
        `Security violation: Archive entry "${name}" contains malformed negative size metadata (uncompressed: ${uncompressedSize}, compressed: ${compressedSize}).`
      );
    }

    // Detect misleading zero size on non-trivial compressed stream
    if (uncompressedSize === 0 && compressedSize > 64) {
      throw new Error(
        `Security violation: Archive entry "${name}" contains misleading metadata (uncompressed size is 0 bytes despite ${compressedSize} compressed bytes).`
      );
    }

    if (uncompressedSize > config.maxSingleEntryBytes) {
      const entryMb = (uncompressedSize / (1024 * 1024)).toFixed(1);
      const limitMb = (config.maxSingleEntryBytes / (1024 * 1024)).toFixed(1);
      throw new Error(
        `Security violation: Archive entry "${name}" uncompressed size (${entryMb} MB) exceeds maximum limit of ${limitMb} MB.`
      );
    }

    totalDeclaredUncompressed += uncompressedSize;
    totalCompressed += compressedSize;

    if (compressedSize > 0) {
      const entryRatio = uncompressedSize / compressedSize;
      if (entryRatio > config.maxDecompressionRatio) {
        throw new Error(
          `Security violation: Archive entry "${name}" decompression ratio (${Math.round(entryRatio)}:1) exceeds maximum safe limit of ${config.maxDecompressionRatio}:1 (Potential Zip Bomb).`
        );
      }
    }
  }

  if (totalDeclaredUncompressed > config.maxTotalUncompressedBytes) {
    const totalMb = (totalDeclaredUncompressed / (1024 * 1024)).toFixed(1);
    const limitMb = (config.maxTotalUncompressedBytes / (1024 * 1024)).toFixed(1);
    throw new Error(
      `Security violation: Archive total uncompressed size (${totalMb} MB) exceeds maximum safe limit of ${limitMb} MB.`
    );
  }

  if (totalCompressed > 0) {
    const totalRatio = totalDeclaredUncompressed / totalCompressed;
    if (totalRatio > config.maxDecompressionRatio) {
      throw new Error(
        `Security violation: Archive overall decompression ratio (${Math.round(totalRatio)}:1) exceeds maximum safe limit of ${config.maxDecompressionRatio}:1 (Potential Zip Bomb).`
      );
    }
  }

  return zip;
}

/**
 * Safely extracts raw bytes from a validated ZIP entry, verifying size limits during decompression.
 * Employs streaming chunk accumulation with immediate abort on threshold overrun, preventing
 * memory exhaustion attacks from archives with misleading or spoofed header metadata.
 */
export async function safeReadZipEntryBuffer(
  file: any,
  maxBytes = DEFAULT_ZIP_DEFENSE_OPTIONS.maxSingleEntryBytes
): Promise<Uint8Array> {
  if (!file) {
    throw new Error('Invalid archive entry: Entry is null or undefined.');
  }

  // 1. Audit declared metadata headers first
  const declaredSize = (file as any)?._data?.uncompressedSize;
  const declaredCompressed = (file as any)?._data?.compressedSize;

  if (typeof declaredSize === 'number') {
    if (declaredSize < 0) {
      throw new Error(
        `Security violation: Archive entry "${file.name}" contains malformed negative uncompressed size (${declaredSize}).`
      );
    }
    if (declaredSize > maxBytes) {
      throw new Error(
        `Security violation: Archive entry "${file.name}" declared uncompressed size (${declaredSize} bytes) exceeds maximum limit of ${maxBytes} bytes.`
      );
    }
  }

  if (typeof declaredCompressed === 'number' && declaredCompressed < 0) {
    throw new Error(
      `Security violation: Archive entry "${file.name}" contains malformed negative compressed size (${declaredCompressed}).`
    );
  }

  // 2. Stream-bounded in-flight decompression
  return new Promise<Uint8Array>((resolve, reject) => {
    let bytesRead = 0;
    let aborted = false;
    const chunks: Uint8Array[] = [];

    // JSZip provides internalStream('uint8array') in all environments
    const stream = file.internalStream('uint8array');

    stream.on('data', (chunk: Uint8Array) => {
      if (aborted) return;
      bytesRead += chunk.length;
      if (bytesRead > maxBytes) {
        aborted = true;
        try {
          stream.pause();
        } catch {
          // Ignore pause error if already stopped
        }
        reject(
          new Error(
            `Security violation: Decompressed entry "${file.name}" size exceeds maximum safe limit of ${maxBytes} bytes.`
          )
        );
        return;
      }
      chunks.push(chunk);
    });

    stream.on('end', () => {
      if (aborted) return;
      const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
      const combined = new Uint8Array(totalLen);
      let offset = 0;
      for (const chunk of chunks) {
        combined.set(chunk, offset);
        offset += chunk.length;
      }
      resolve(combined);
    });

    stream.on('error', (err: any) => {
      if (aborted) return;
      aborted = true;
      reject(err);
    });

    stream.resume();
  });
}

/**
 * Safely extracts text from a validated ZIP entry, verifying size limits during decompression.
 */
export async function safeReadZipEntryString(
  file: any,
  maxChars = DEFAULT_ZIP_DEFENSE_OPTIONS.maxSingleEntryBytes
): Promise<string> {
  const buffer = await safeReadZipEntryBuffer(file, maxChars);
  const decoder = new TextDecoder('utf-8', { fatal: false });
  const text = decoder.decode(buffer);
  if (text.length > maxChars) {
    throw new Error(
      `Security violation: Decompressed entry "${file.name}" length (${text.length} chars) exceeds maximum limit of ${maxChars} chars.`
    );
  }
  return text;
}

