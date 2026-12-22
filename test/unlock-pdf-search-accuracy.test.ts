import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { getToolSeoData } from '../src/config/seoInventory';

const seo = getToolSeoData('unlock-pdf');
assert.ok(seo, 'Unlock PDF must have an SEO record');
assert.match(seo.title, /Unlock PDF with Password.*Unencrypted PDF/i);
assert.match(seo.description, /correct document password/i);
assert.match(seo.description, /cannot crack unknown passwords/i);
assert.ok(seo.keywords.includes('unencrypted PDF'), 'Search phrases must include unencrypted PDF intent');
assert.ok(
  seo.keywords.includes('convert encrypted PDF to unencrypted PDF with password'),
  'Search phrases must target the observed encrypted-to-unencrypted task accurately',
);
assert.ok(seo.keywords.length >= 7, 'Unlock PDF must retain diverse task-specific search phrases');

const registry = readFileSync('src/config/tools.ts', 'utf8');
assert.match(
  registry,
  /Unlock password-protected PDFs when you know the correct document password/,
  'Tool-directory description must disclose the correct-password requirement',
);

const tool = readFileSync('src/components/tools/UnlockPdfTool.tsx', 'utf8');
assert.match(
  tool,
  /subtitle="Upload an encrypted PDF and enter its correct document password to create an unencrypted copy"/,
  'Visible upload subtitle must disclose the correct-password requirement',
);
assert.match(tool, /password\.trim\(\)\.length > 0/, 'Unlock operation must require a non-empty password');
assert.match(tool, /decryptPdfFile\(fileBuffer\.slice\(0\), password\)/, 'The provided password must be used for decryption');
assert.match(tool, /Incorrect password or unable to unlock this PDF\./, 'Invalid passwords must fail closed');
assert.match(tool, /setPassword\(''\)/, 'Password state must be cleared after completion');
assert.match(tool, /decryption are executed entirely within your browser RAM/i, 'Tool copy must describe browser-local decryption');

const guide = readFileSync('src/app/guides/unlock-pdf-with-password/page.tsx', 'utf8');
assert.match(guide, /does not recover, guess, brute-force, or crack unknown passwords/i);
assert.match(guide, /authorized to access/i);
assert.match(guide, /unencrypted PDF copy/i);
assert.match(guide, /'@type': 'HowTo'/);
assert.match(guide, /'@type': 'FAQPage'/);

console.log('Unlock PDF search accuracy: observed queries map to the valid-password workflow; unknown-password cracking is not advertised.');
