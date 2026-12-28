import assert from 'assert';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import {
  validateUploadBinary,
  safeLoadAndValidateZip,
  safeReadZipEntryString,
  safeReadZipEntryBuffer,
  assertSafeDecompressionRatio,
} from '../src/lib/security/uploadDefense';
import {
  isAiEnabled,
  isTelegramEnabled,
  isUploadsEnabled,
  isSupportChatEnabled,
  getKillSwitchStatus,
} from '../src/lib/security/killSwitches';
import { normalizePdfInput } from '../src/lib/pdfInputNormalizer';
import {
  convertWordToPdf,
  convertPowerPointToPdf,
  convertExcelToPdf,
} from '../src/lib/tools/officeToPdf';
import { validateZipBundle } from '../src/lib/batchReviewProcessor';
import { ALL_TOOLS, getPublicTools } from '../src/config/tools';
import { TELEGRAM_WELCOME_MESSAGE, getTelegramFaqTopics } from '../src/lib/telegram/constants';
import { GET as getTelegramWebhookStatus } from '../src/app/api/telegram/webhook/route';

console.log('================================================================');
console.log('   DOCUNEXA 2.0 — PHASE 1 SECURITY FOUNDATION ACCEPTANCE TEST   ');
console.log('================================================================\n');

async function runTests() {
  let passed = 0;
  let total = 0;

  async function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      await fn();
      console.log(`✓ [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`✗ [FAIL] ${name}:`, err.message);
      throw err;
    }
  }

  // --- 1. UPLOAD DEFENSE & BINARY SECURITY ---
  console.log('--- 1. UPLOAD DEFENSE & BINARY SECURITY ---');

  await test('Valid PDF signature (%PDF-) is accepted', () => {
    const pdfBytes = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    const result = validateUploadBinary(pdfBytes);
    assert.strictEqual(result.valid, true);
    assert.strictEqual(result.detectedType, 'pdf');
  });

  await test('Valid PNG signature (\\x89PNG) is accepted', () => {
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const result = validateUploadBinary(pngHeader);
    assert.strictEqual(result.valid, true);
    assert.strictEqual(result.detectedType, 'png');
  });

  await test('Valid JPEG signature (\\xFF\\xD8\\xFF) is accepted', () => {
    const jpegHeader = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const result = validateUploadBinary(jpegHeader);
    assert.strictEqual(result.valid, true);
    assert.strictEqual(result.detectedType, 'jpg');
  });

  await test('Valid OpenXML ZIP signature (PK\\x03\\x04) is accepted', () => {
    const zipHeader = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
    const result = validateUploadBinary(zipHeader, { expectedType: 'docx' });
    assert.strictEqual(result.valid, true);
    assert.strictEqual(result.detectedType, 'docx');
  });

  await test('Zero-byte empty file is rejected with EMPTY_FILE', () => {
    const emptyBytes = new Uint8Array(0);
    const result = validateUploadBinary(emptyBytes);
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.errorCode, 'EMPTY_FILE');
  });

  await test('DOS/Windows PE executable (MZ) is immediately blocked', () => {
    const mzBinary = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
    const result = validateUploadBinary(mzBinary);
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.errorCode, 'MALICIOUS_EXECUTABLE');
    assert.ok(result.error?.includes('DOS/Windows PE'));
  });

  await test('Linux/Unix ELF executable (\\x7fELF) is immediately blocked', () => {
    const elfBinary = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]);
    const result = validateUploadBinary(elfBinary);
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.errorCode, 'MALICIOUS_EXECUTABLE');
    assert.ok(result.error?.includes('ELF'));
  });

  await test('Shell script (#! /bin/sh) is immediately blocked', () => {
    const shellScript = new TextEncoder().encode('#!/bin/bash\nrm -rf /');
    const result = validateUploadBinary(shellScript);
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.errorCode, 'MALICIOUS_EXECUTABLE');
    assert.ok(result.error?.includes('executable scripts'));
  });

  await test('EICAR antivirus test signature is blocked with EICAR_DETECTED', () => {
    const eicar = new TextEncoder().encode('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
    const result = validateUploadBinary(eicar);
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.errorCode, 'EICAR_DETECTED');
  });

  await test('Enforces maximum file size limit', () => {
    const fakeData = new Uint8Array(2048);
    fakeData[0] = 0x25; fakeData[1] = 0x50; fakeData[2] = 0x44; fakeData[3] = 0x46; fakeData[4] = 0x2d; // %PDF-
    const result = validateUploadBinary(fakeData, { maxSizeBytes: 1024 });
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.errorCode, 'EXCEEDS_SIZE_LIMIT');
  });

  await test('Detects active executable scripts in PDF stream (/JavaScript)', () => {
    const badPdf = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<</Type /Action /S /JavaScript /JS (app.alert("pwned"))>>\nendobj\n%%EOF');
    const result = validateUploadBinary(badPdf, { allowActiveContent: false });
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.hasActiveContent, true);
    assert.ok(result.activeContentFlags?.includes('JAVASCRIPT_ACTIONS'));
  });

  // --- 2. OPERATIONAL KILL SWITCHES & REAL OPERATION ENFORCEMENT ---
  console.log('\n--- 2. OPERATIONAL KILL SWITCHES & REAL OPERATION ENFORCEMENT ---');

  await test('Default kill switch status enforces fail-closed AI and operational document tools', () => {
    delete process.env.DOCUNEXA_AI_ENABLED;
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    delete process.env.DOCUNEXA_KILL_SWITCH_TELEGRAM;
    delete process.env.DOCUNEXA_KILL_SWITCH_UPLOADS;
    delete process.env.DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT;

    const status = getKillSwitchStatus();
    assert.strictEqual(status.aiEnabled, false, 'AI must be fail-closed (disabled) by default when unconfigured');
    assert.strictEqual(status.telegramEnabled, true);
    assert.strictEqual(status.uploadsEnabled, true);
    assert.strictEqual(status.supportChatEnabled, true);
  });

  await test('DOCUNEXA_KILL_SWITCH_AI overrides DOCUNEXA_AI_ENABLED and disables AI features safely', () => {
    process.env.DOCUNEXA_AI_ENABLED = 'true';
    assert.strictEqual(isAiEnabled(), true, 'AI enabled only when DOCUNEXA_AI_ENABLED is explicitly true');
    process.env.DOCUNEXA_KILL_SWITCH_AI = 'true';
    assert.strictEqual(isAiEnabled(), false, 'Emergency kill switch must override affirmative enable flag');
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    delete process.env.DOCUNEXA_AI_ENABLED;
    assert.strictEqual(isAiEnabled(), false, 'AI must return to disabled default when enable flag removed');
  });

  await test('DOCUNEXA_KILL_SWITCH_TELEGRAM disables Telegram bot cleanly', () => {
    process.env.DOCUNEXA_KILL_SWITCH_TELEGRAM = 'true';
    assert.strictEqual(isTelegramEnabled(), false);
    delete process.env.DOCUNEXA_KILL_SWITCH_TELEGRAM;
    assert.strictEqual(isTelegramEnabled(), true);
  });

  await test('DOCUNEXA_KILL_SWITCH_UPLOADS: In-browser local processing (normalizePdfInput) SUCCEEDS when kill switch is active', async () => {
    process.env.DOCUNEXA_KILL_SWITCH_UPLOADS = 'true';
    const fakePdf = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    const norm = await normalizePdfInput(fakePdf); // default local mode
    delete process.env.DOCUNEXA_KILL_SWITCH_UPLOADS;

    assert.strictEqual(norm.hasPdfHeader, true);
    assert.strictEqual(norm.pdfVersion, '1.7');
  });

  await test('DOCUNEXA_KILL_SWITCH_UPLOADS: Server upload mode (normalizePdfInput with isServerUpload: true) is REJECTED', async () => {
    process.env.DOCUNEXA_KILL_SWITCH_UPLOADS = 'true';
    const fakePdf = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    let caught = false;
    try {
      await normalizePdfInput(fakePdf, { isServerUpload: true });
    } catch (err: any) {
      caught = true;
      assert.ok(err.message.includes('DOCUNEXA_KILL_SWITCH_UPLOADS'));
    } finally {
      delete process.env.DOCUNEXA_KILL_SWITCH_UPLOADS;
    }
    assert.strictEqual(caught, true, 'Server upload must be rejected when upload kill switch is active');
  });

  await test('DOCUNEXA_KILL_SWITCH_UPLOADS: Local validateUploadBinary() SUCCEEDS; server mode is REJECTED with UPLOADS_PAUSED', () => {
    process.env.DOCUNEXA_KILL_SWITCH_UPLOADS = 'true';
    const fakePdf = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    
    // Local validation passes
    const localResult = validateUploadBinary(fakePdf);
    assert.strictEqual(localResult.valid, true);

    // Server-side upload validation fails closed
    const serverResult = validateUploadBinary(fakePdf, { isServerUpload: true });
    delete process.env.DOCUNEXA_KILL_SWITCH_UPLOADS;

    assert.strictEqual(serverResult.valid, false);
    assert.strictEqual(serverResult.errorCode, 'UPLOADS_PAUSED');
  });

  await test('DOCUNEXA_KILL_SWITCH_UPLOADS: Core in-browser tools (PDF Unit Cutter, Merge, Split) operate cleanly when uploads are paused', async () => {
    process.env.DOCUNEXA_KILL_SWITCH_UPLOADS = 'true';
    // Simulate creating and manipulating a PDF entirely in browser memory
    const doc = await PDFDocument.create();
    doc.addPage([200, 200]);
    doc.addPage([300, 300]);
    const pdfBytes = await doc.save();

    // Local normalization succeeds
    const norm = await normalizePdfInput(pdfBytes, { toolName: 'PDF Unit Cutter' });
    const loaded = await PDFDocument.load(norm.arrayBuffer);
    delete process.env.DOCUNEXA_KILL_SWITCH_UPLOADS;

    assert.strictEqual(loaded.getPageCount(), 2);
  });

  await test('DOCUNEXA_KILL_SWITCH_UPLOADS actively rejects server conversion endpoints when isServerUpload: true', async () => {
    process.env.DOCUNEXA_KILL_SWITCH_UPLOADS = 'true';
    let caughtWord = false;
    try {
      await convertWordToPdf(new ArrayBuffer(100), 'sample', { isServerUpload: true });
    } catch (err: any) {
      caughtWord = true;
      assert.ok(err.message.includes('DOCUNEXA_KILL_SWITCH_UPLOADS'));
    }

    let caughtPpt = false;
    try {
      await convertPowerPointToPdf(new ArrayBuffer(100), 'sample', { isServerUpload: true });
    } catch (err: any) {
      caughtPpt = true;
      assert.ok(err.message.includes('DOCUNEXA_KILL_SWITCH_UPLOADS'));
    }

    let caughtExcel = false;
    try {
      await convertExcelToPdf(new ArrayBuffer(100), 'sample', { isServerUpload: true });
    } catch (err: any) {
      caughtExcel = true;
      assert.ok(err.message.includes('DOCUNEXA_KILL_SWITCH_UPLOADS'));
    }

    const dummyBlob = new Blob([new Uint8Array([0x50, 0x4b, 0x03, 0x04])]);
    const zipResult = await validateZipBundle(dummyBlob, { isServerUpload: true });
    delete process.env.DOCUNEXA_KILL_SWITCH_UPLOADS;

    assert.strictEqual(caughtWord, true);
    assert.strictEqual(caughtPpt, true);
    assert.strictEqual(caughtExcel, true);
    assert.strictEqual(zipResult.isValid, false);
    assert.ok(zipResult.error?.includes('DOCUNEXA_KILL_SWITCH_UPLOADS'));
  });

  await test('DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT status reflects flag; documented as pending chat implementation', () => {
    process.env.DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT = 'true';
    assert.strictEqual(isSupportChatEnabled(), false);
    delete process.env.DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT;
    assert.strictEqual(isSupportChatEnabled(), true);
  });

  // --- 3. COMPREHENSIVE ZIP-BOMB & ARCHIVE DEFENSE ---
  console.log('\n--- 3. COMPREHENSIVE ZIP-BOMB & ARCHIVE DEFENSE ---');

  await test('ZIP Bomb Fixture: High decompression ratio archive (>100:1) is detected and blocked', async () => {
    const bombZip = new JSZip();
    // 1 MB buffer of zeros compresses to ~1 KB under DEFLATE (ratio ~1000:1)
    const bigZeroes = Buffer.alloc(1024 * 1024, 0);
    bombZip.file('bomb.txt', bigZeroes);
    const bombBuffer = await bombZip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 9 },
    });

    let caught = false;
    try {
      await safeLoadAndValidateZip(bombBuffer, { maxDecompressionRatio: 100 });
    } catch (err: any) {
      caught = true;
      assert.ok(err.message.includes('Potential Zip Bomb'), `Expected zip bomb notice, got: ${err.message}`);
      assert.ok(err.message.includes('decompression ratio'), 'Must cite ratio violation');
    }
    assert.strictEqual(caught, true, 'High-ratio zip bomb must be blocked');
  });

  await test('convertWordToPdf() blocks high-ratio ZIP bomb input', async () => {
    const bombZip = new JSZip();
    const bigZeroes = Buffer.alloc(1024 * 1024, 0);
    bombZip.file('word/document.xml', bigZeroes);
    const bombBuffer = await bombZip.generateAsync({
      type: 'nodebuffer',
      compression: 'DEFLATE',
      compressionOptions: { level: 9 },
    });

    let caught = false;
    try {
      const arrayBuf = bombBuffer.buffer.slice(
        bombBuffer.byteOffset,
        bombBuffer.byteOffset + bombBuffer.byteLength
      ) as ArrayBuffer;
      await convertWordToPdf(arrayBuf, 'bomb-doc');
    } catch (err: any) {
      caught = true;
      assert.ok(err.message.includes('Potential Zip Bomb') || err.message.includes('decompression ratio'));
    }
    assert.strictEqual(caught, true, 'Word processor must block zip-bomb packages');
  });

  await test('Archive Defense: Rejects archive with excessive entry count (>maxEntries)', async () => {
    const multiZip = new JSZip();
    for (let i = 0; i < 25; i++) {
      multiZip.file(`file_${i}.txt`, `Content ${i}`);
    }
    const buf = await multiZip.generateAsync({ type: 'nodebuffer' });

    let caught = false;
    try {
      await safeLoadAndValidateZip(buf, { maxEntries: 20 });
    } catch (err: any) {
      caught = true;
      assert.ok(err.message.includes('Archive contains too many entries (25 > 20)'));
    }
    assert.strictEqual(caught, true, 'Must reject archives exceeding max entry limit');
  });

  await test('Archive Defense: Rejects archive exceeding total uncompressed size limit', async () => {
    const largeZip = new JSZip();
    // 2 entries of 600 KB each = 1.2 MB uncompressed
    largeZip.file('file1.bin', Buffer.alloc(600 * 1024, 1));
    largeZip.file('file2.bin', Buffer.alloc(600 * 1024, 2));
    const buf = await largeZip.generateAsync({ type: 'nodebuffer', compression: 'STORE' });

    let caught = false;
    try {
      await safeLoadAndValidateZip(buf, { maxTotalUncompressedBytes: 1024 * 1024 }); // 1 MB limit
    } catch (err: any) {
      caught = true;
      assert.ok(err.message.includes('total uncompressed size'));
    }
    assert.strictEqual(caught, true, 'Must reject archive exceeding total expanded size');
  });

  await test('Archive Defense: Rejects single entry exceeding maxSingleEntryBytes limit', async () => {
    const bigEntryZip = new JSZip();
    bigEntryZip.file('huge.bin', Buffer.alloc(600 * 1024, 1)); // 600 KB
    const buf = await bigEntryZip.generateAsync({ type: 'nodebuffer', compression: 'STORE' });

    let caught = false;
    try {
      await safeLoadAndValidateZip(buf, { maxSingleEntryBytes: 500 * 1024 }); // 500 KB limit
    } catch (err: any) {
      caught = true;
      assert.ok(err.message.includes('uncompressed size') && err.message.includes('huge.bin'));
    }
    assert.strictEqual(caught, true, 'Must reject archive entry exceeding single entry size limit');
  });

  await test('Archive Defense: Normal archive with safe compression ratio passes cleanly', async () => {
    const safeZip = new JSZip();
    safeZip.file('test.txt', 'This is a normal plain text file that compresses mildly.');
    const buf = await safeZip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });

    const loaded = await safeLoadAndValidateZip(buf);
    assert.ok(loaded.files['test.txt'], 'Legitimate archive should load without errors');
  });

  await test('Archive Defense: Streaming safeReadZipEntryBuffer halts in-flight when actual data exceeds limit despite misleading small declared size', async () => {
    const zip = new JSZip();
    // 64 KB of data
    zip.file('misleading.txt', 'M'.repeat(64 * 1024));
    const file = zip.file('misleading.txt')!;
    // Forcibly spoof internal metadata to simulate forged ZIP header claiming only 20 bytes
    (file as any)._data.uncompressedSize = 20;

    let caught = false;
    try {
      // Limit to 1024 bytes: metadata pre-check (20) passes, but streaming decompression must halt in-flight!
      await safeReadZipEntryBuffer(file, 1024);
    } catch (err: any) {
      caught = true;
      assert.ok(err.message.includes('size exceeds maximum safe limit'), `Expected size limit error, got: ${err.message}`);
    }
    assert.strictEqual(caught, true, 'Streaming bounded decompression must intercept misleading metadata in-flight');
  });

  await test('Archive Defense: Rejects entry with malformed negative uncompressed size metadata', async () => {
    const zip = new JSZip();
    zip.file('negative.txt', 'Valid small payload');
    const file = zip.file('negative.txt')!;
    // Forcibly inject negative size (signed 32-bit wrap or corruption)
    (file as any)._data.uncompressedSize = -500;

    let caught = false;
    try {
      await safeReadZipEntryBuffer(file, 10000);
    } catch (err: any) {
      caught = true;
      assert.ok(err.message.includes('malformed negative uncompressed size'), `Expected negative size error, got: ${err.message}`);
    }
    assert.strictEqual(caught, true, 'Must reject entry with negative uncompressed size');
  });

  await test('Archive Defense: safeReadZipEntryString and safeReadZipEntryBuffer cleanly decompress valid entries', async () => {
    const zip = new JSZip();
    const content = 'DocuNexa Level 2 verified safe extraction test string.';
    zip.file('safe.txt', content);
    const file = zip.file('safe.txt')!;

    const text = await safeReadZipEntryString(file, 1024);
    assert.strictEqual(text, content);

    const buffer = await safeReadZipEntryBuffer(file, 1024);
    assert.strictEqual(buffer.length, new TextEncoder().encode(content).length);
  });

  // --- 4. WEAK TOOLS CLASSIFICATION & REDACT HIDING ---
  console.log('\n--- 4. WEAK TOOLS CLASSIFICATION & REDACT HIDING ---');

  await test('redact-pdf is marked as hidden in tools configuration', () => {
    const redact = ALL_TOOLS.find((t) => t.id === 'redact-pdf');
    assert.ok(redact, 'redact-pdf must exist in tools dictionary');
    assert.strictEqual(redact.status, 'hidden');
    assert.strictEqual(redact.isHidden, true);
  });

  await test('getPublicTools() excludes all safety-held and unvalidated translation tools', () => {
    const publicTools = getPublicTools();
    const heldIds = ['redact-pdf', 'translate-pdf', 'ai-pdf-translator'];
    for (const id of heldIds) {
      const tool = ALL_TOOLS.find((item) => item.id === id);
      assert.ok(tool, `${id} must remain registered for controlled validation`);
      assert.strictEqual(tool?.status, 'hidden', `${id} must remain hidden from public navigation`);
      assert.strictEqual(tool?.isHidden, true, `${id} must not be included in public discovery`);
      assert.strictEqual(publicTools.some((item) => item.id === id), false, `${id} must not appear in public catalogue`);
    }
    assert.strictEqual(publicTools.length, ALL_TOOLS.length - heldIds.length, 'Only the three explicitly held tools are excluded from the public catalogue');
    assert.strictEqual(publicTools.length, 41, 'Exactly 41 validated tools are public; three tools remain hidden or safety-held');
  });

  await test('pdf-to-pdfa is marked as beta/experimental without claiming ISO certification', () => {
    const pdfa = ALL_TOOLS.find((t) => t.id === 'pdf-to-pdfa');
    assert.ok(pdfa);
    assert.strictEqual(pdfa.status, 'beta');
    assert.ok(pdfa.badge === 'Beta' || pdfa.badge === 'Experimental', 'Must be marked Beta or Experimental');
    assert.ok(!pdfa.description.toLowerCase().includes('certified ISO'), 'Must not claim unverified certification');
  });

  await test('Office converters (word, excel, powerpoint) are marked as beta', () => {
    const word = ALL_TOOLS.find((t) => t.id === 'word-to-pdf');
    const excel = ALL_TOOLS.find((t) => t.id === 'excel-to-pdf');
    const ppt = ALL_TOOLS.find((t) => t.id === 'powerpoint-to-pdf');

    assert.strictEqual(word?.status, 'beta');
    assert.strictEqual(excel?.status, 'beta');
    assert.strictEqual(ppt?.status, 'beta');
  });

  // --- 5. TELEGRAM COPY & PRIVACY SANITIZATION ---
  console.log('\n--- 5. TELEGRAM COPY & PRIVACY SANITIZATION ---');

  await test('Telegram welcome message accurately describes optional AI as disabled by default', () => {
    assert.ok(TELEGRAM_WELCOME_MESSAGE.includes('Welcome to DocuNexa Support'));
    assert.ok(TELEGRAM_WELCOME_MESSAGE.includes('Optional AI assistance is disabled by default'));
    assert.ok(TELEGRAM_WELCOME_MESSAGE.includes('Human support'));
    assert.ok(!TELEGRAM_WELCOME_MESSAGE.toLowerCase().includes('nvidia'), 'Must not mention NVIDIA');
    assert.ok(!TELEGRAM_WELCOME_MESSAGE.toLowerCase().includes('nemotron'), 'Must not mention Nemotron');
  });

  await test('Telegram welcome message does not promise an unverified support response time', () => {
    assert.ok(!/within\s+24\s+hours|as soon as possible/i.test(TELEGRAM_WELCOME_MESSAGE));
    assert.ok(TELEGRAM_WELCOME_MESSAGE.includes('submit a support ticket'));
  });

  await test('Official contact and security email addresses are present in support copy', () => {
    const topics = getTelegramFaqTopics('https://docunexa.pro.et');
    assert.ok(topics.support.includes('support@docunexa.pro.et'), 'Must include official support mailbox');
    assert.ok(topics.support.includes('docunexa.security@gmail.com'), 'Must include security disclosure email');
  });

  await test('GET /api/telegram/webhook returns safe public status without leaking NVIDIA or model name', async () => {
    const res = await getTelegramWebhookStatus();
    const data = await res.json();
    assert.strictEqual(typeof data.aiAssistantActive, 'boolean', 'aiAssistantActive must be boolean');
    assert.strictEqual(data.aiModel, undefined, 'aiModel must NOT be exposed in public webhook response');
    const fullJson = JSON.stringify(data).toLowerCase();
    assert.strictEqual(fullJson.includes('nvidia'), false, 'Response must NOT contain provider name "nvidia"');
    assert.strictEqual(fullJson.includes('nemotron'), false, 'Response must NOT contain model name "nemotron"');
  });

  console.log(`\n================================================================`);
  console.log(`RESULT: ${passed} / ${total} tests passed successfully.`);
  console.log(`================================================================\n`);
}

runTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
