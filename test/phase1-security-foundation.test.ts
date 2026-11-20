import assert from 'assert';
import { validateUploadBinary } from '../src/lib/security/uploadDefense';
import {
  isAiEnabled,
  isTelegramEnabled,
  isUploadsEnabled,
  isSupportChatEnabled,
  getKillSwitchStatus,
} from '../src/lib/security/killSwitches';
import { ALL_TOOLS, getPublicTools } from '../src/config/tools';
import { TELEGRAM_WELCOME_MESSAGE, getTelegramFaqTopics } from '../src/lib/telegram/constants';

console.log('================================================================');
console.log('   DOCUNEXA 2.0 — PHASE 1 SECURITY FOUNDATION ACCEPTANCE TEST   ');
console.log('================================================================\n');

async function runTests() {
  let passed = 0;
  let total = 0;

  function test(name: string, fn: () => void | Promise<void>) {
    total++;
    try {
      fn();
      console.log(`✓ [PASS] ${name}`);
      passed++;
    } catch (err: any) {
      console.error(`✗ [FAIL] ${name}:`, err.message);
      throw err;
    }
  }

  // --- 1. UPLOAD DEFENSE & BINARY SECURITY ---
  console.log('--- 1. UPLOAD DEFENSE & BINARY SECURITY ---');

  test('Valid PDF signature (%PDF-) is accepted', () => {
    const pdfBytes = new TextEncoder().encode('%PDF-1.7\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF');
    const result = validateUploadBinary(pdfBytes);
    assert.strictEqual(result.valid, true);
    assert.strictEqual(result.detectedType, 'pdf');
  });

  test('Valid PNG signature (\\x89PNG) is accepted', () => {
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
    const result = validateUploadBinary(pngHeader);
    assert.strictEqual(result.valid, true);
    assert.strictEqual(result.detectedType, 'png');
  });

  test('Valid JPEG signature (\\xFF\\xD8\\xFF) is accepted', () => {
    const jpegHeader = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46]);
    const result = validateUploadBinary(jpegHeader);
    assert.strictEqual(result.valid, true);
    assert.strictEqual(result.detectedType, 'jpg');
  });

  test('Valid OpenXML ZIP signature (PK\\x03\\x04) is accepted', () => {
    const zipHeader = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00, 0x00, 0x00]);
    const result = validateUploadBinary(zipHeader, { expectedType: 'docx' });
    assert.strictEqual(result.valid, true);
    assert.strictEqual(result.detectedType, 'docx');
  });

  test('Zero-byte empty file is rejected with EMPTY_FILE', () => {
    const emptyBytes = new Uint8Array(0);
    const result = validateUploadBinary(emptyBytes);
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.errorCode, 'EMPTY_FILE');
  });

  test('DOS/Windows PE executable (MZ) is immediately blocked', () => {
    const mzBinary = new Uint8Array([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
    const result = validateUploadBinary(mzBinary);
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.errorCode, 'MALICIOUS_EXECUTABLE');
    assert.ok(result.error?.includes('DOS/Windows PE'));
  });

  test('Linux/Unix ELF executable (\\x7fELF) is immediately blocked', () => {
    const elfBinary = new Uint8Array([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]);
    const result = validateUploadBinary(elfBinary);
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.errorCode, 'MALICIOUS_EXECUTABLE');
    assert.ok(result.error?.includes('ELF'));
  });

  test('Shell script (#! /bin/sh) is immediately blocked', () => {
    const shellScript = new TextEncoder().encode('#!/bin/bash\nrm -rf /');
    const result = validateUploadBinary(shellScript);
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.errorCode, 'MALICIOUS_EXECUTABLE');
    assert.ok(result.error?.includes('executable scripts'));
  });

  test('EICAR antivirus test signature is blocked with EICAR_DETECTED', () => {
    const eicar = new TextEncoder().encode('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*');
    const result = validateUploadBinary(eicar);
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.errorCode, 'EICAR_DETECTED');
  });

  test('Enforces maximum file size limit', () => {
    const fakeData = new Uint8Array(2048);
    fakeData[0] = 0x25; fakeData[1] = 0x50; fakeData[2] = 0x44; fakeData[3] = 0x46; fakeData[4] = 0x2d; // %PDF-
    const result = validateUploadBinary(fakeData, { maxSizeBytes: 1024 });
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.errorCode, 'EXCEEDS_SIZE_LIMIT');
  });

  test('Detects active executable scripts in PDF stream (/JavaScript)', () => {
    const badPdf = new TextEncoder().encode('%PDF-1.4\n1 0 obj\n<</Type /Action /S /JavaScript /JS (app.alert("pwned"))>>\nendobj\n%%EOF');
    const result = validateUploadBinary(badPdf, { allowActiveContent: false });
    assert.strictEqual(result.valid, false);
    assert.strictEqual(result.hasActiveContent, true);
    assert.ok(result.activeContentFlags?.includes('JAVASCRIPT_ACTIONS'));
  });

  // --- 2. OPERATIONAL KILL SWITCHES ---
  console.log('\n--- 2. OPERATIONAL KILL SWITCHES ---');

  test('Default kill switch status is all-enabled (normal operations)', () => {
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    delete process.env.DOCUNEXA_KILL_SWITCH_TELEGRAM;
    delete process.env.DOCUNEXA_KILL_SWITCH_UPLOADS;
    delete process.env.DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT;

    const status = getKillSwitchStatus();
    assert.strictEqual(status.aiEnabled, true);
    assert.strictEqual(status.telegramEnabled, true);
    assert.strictEqual(status.uploadsEnabled, true);
    assert.strictEqual(status.supportChatEnabled, true);
  });

  test('DOCUNEXA_KILL_SWITCH_AI disables AI features safely', () => {
    process.env.DOCUNEXA_KILL_SWITCH_AI = 'true';
    assert.strictEqual(isAiEnabled(), false);
    delete process.env.DOCUNEXA_KILL_SWITCH_AI;
    assert.strictEqual(isAiEnabled(), true);
  });

  test('DOCUNEXA_KILL_SWITCH_TELEGRAM disables Telegram bot cleanly', () => {
    process.env.DOCUNEXA_KILL_SWITCH_TELEGRAM = 'true';
    assert.strictEqual(isTelegramEnabled(), false);
    delete process.env.DOCUNEXA_KILL_SWITCH_TELEGRAM;
    assert.strictEqual(isTelegramEnabled(), true);
  });

  test('DOCUNEXA_KILL_SWITCH_UPLOADS disables uploads', () => {
    process.env.DOCUNEXA_KILL_SWITCH_UPLOADS = 'true';
    assert.strictEqual(isUploadsEnabled(), false);
    delete process.env.DOCUNEXA_KILL_SWITCH_UPLOADS;
    assert.strictEqual(isUploadsEnabled(), true);
  });

  test('DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT disables web chat', () => {
    process.env.DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT = 'true';
    assert.strictEqual(isSupportChatEnabled(), false);
    delete process.env.DOCUNEXA_KILL_SWITCH_SUPPORT_CHAT;
    assert.strictEqual(isSupportChatEnabled(), true);
  });

  // --- 3. WEAK TOOLS CLASSIFICATION & REDACT HIDING ---
  console.log('\n--- 3. WEAK TOOLS CLASSIFICATION & REDACT HIDING ---');

  test('redact-pdf is marked as hidden in tools configuration', () => {
    const redact = ALL_TOOLS.find((t) => t.id === 'redact-pdf');
    assert.ok(redact, 'redact-pdf must exist in tools dictionary');
    assert.strictEqual(redact.status, 'hidden');
    assert.strictEqual(redact.isHidden, true);
  });

  test('getPublicTools() completely excludes redact-pdf from navigation catalog', () => {
    const publicTools = getPublicTools();
    const hasRedact = publicTools.some((t) => t.id === 'redact-pdf');
    assert.strictEqual(hasRedact, false, 'redact-pdf must NOT appear in public catalog');
    assert.strictEqual(publicTools.length, ALL_TOOLS.length - 1, 'Expected all tools except redact-pdf to be public');
  });

  test('pdf-to-pdfa is marked as beta/experimental without claiming ISO certification', () => {
    const pdfa = ALL_TOOLS.find((t) => t.id === 'pdf-to-pdfa');
    assert.ok(pdfa);
    assert.strictEqual(pdfa.status, 'beta');
    assert.strictEqual(pdfa.badge, 'Experimental');
    assert.ok(!pdfa.description.toLowerCase().includes('certified ISO'), 'Must not claim unverified certification');
  });

  test('Office converters (word, excel, powerpoint) are marked as beta', () => {
    const word = ALL_TOOLS.find((t) => t.id === 'word-to-pdf');
    const excel = ALL_TOOLS.find((t) => t.id === 'excel-to-pdf');
    const ppt = ALL_TOOLS.find((t) => t.id === 'powerpoint-to-pdf');

    assert.strictEqual(word?.status, 'beta');
    assert.strictEqual(excel?.status, 'beta');
    assert.strictEqual(ppt?.status, 'beta');
  });

  // --- 4. TELEGRAM COPY & PRIVACY SANITIZATION ---
  console.log('\n--- 4. TELEGRAM COPY & PRIVACY SANITIZATION ---');

  test('Telegram welcome message identifies as DocuNexa AI without leaking provider or model name', () => {
    assert.ok(TELEGRAM_WELCOME_MESSAGE.toLowerCase().includes('docunexa\'s ai support assistant'));
    assert.ok(!TELEGRAM_WELCOME_MESSAGE.toLowerCase().includes('nvidia'), 'Must not mention NVIDIA');
    assert.ok(!TELEGRAM_WELCOME_MESSAGE.toLowerCase().includes('nemotron'), 'Must not mention Nemotron');
  });

  test('Telegram welcome message does not promise an unverified 24-hour response SLA', () => {
    assert.ok(!TELEGRAM_WELCOME_MESSAGE.includes('within 24 hours'));
    assert.ok(TELEGRAM_WELCOME_MESSAGE.includes('as soon as possible'));
  });

  test('Official contact and security email addresses are present in support copy', () => {
    const topics = getTelegramFaqTopics('https://docunexa.pro.et');
    assert.ok(topics.support.includes('support@docunexa.pro.et'), 'Must include official support mailbox');
    assert.ok(topics.support.includes('docunexa.security@gmail.com'), 'Must include security disclosure email');
  });

  console.log(`\n================================================================`);
  console.log(`RESULT: ${passed} / ${total} tests passed successfully.`);
  console.log(`================================================================\n`);
}

runTests().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
