import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const dropzone = read('../src/components/common/PdfDropzone.tsx');
const progress = read('../src/components/common/ProcessingProgress.tsx');
const modal = read('../src/components/ProgressModal.tsx');
const home = read('../src/app/page.tsx');
const css = read('../src/app/globals.css');

// Preparation feedback is tied to the real async file handler, never a cosmetic timer.
assert.match(dropzone, /onFilesSelected: \(files: File\[\]\) => void \| Promise<void>/);
assert.match(dropzone, /await onFilesSelected\(selectedFiles\)/);
assert.match(dropzone, /preparationInFlightRef\.current/);
assert.match(dropzone, /finally \{[\s\S]*?setIsPreparing\(false\)/);
assert.doesNotMatch(dropzone, /setTimeout|preparationTimer/, 'Preparation must not be simulated by an arbitrary timer');
assert.match(dropzone, /aria-busy=\{isPreparing\}/);
assert.match(dropzone, /aria-live="polite"/);
assert.match(dropzone, /role="alert"/);
assert.match(dropzone, /disabled=\{isPreparing\}/);
assert.match(dropzone, /acceptsFile\(file, accept\)/);
assert.match(dropzone, /File preparation failed/);
assert.match(dropzone, /Try again/);

// Progress values are finite and clamped; unknown values are announced as indeterminate.
assert.match(progress, /Number\.isFinite\(progress\)/);
assert.match(progress, /Math\.min\(100, Math\.max\(0/);
assert.match(progress, /role="progressbar"/);
assert.match(progress, /aria-valuenow=\{safeProgress \?\? undefined\}/);
assert.match(progress, /dnx-progress-indeterminate/);
assert.match(progress, /aria-label="Cancel document processing"/);

// Batch progress exposes completed-file progress and clamped per-file progress.
assert.match(modal, /normalizeProgress/);
assert.match(modal, /Files completed/);
assert.match(modal, /role="progressbar"/);
assert.match(modal, /aria-label=\{\`\$\{item\.filename\} processing progress\`\}/);
assert.match(modal, /aria-valuenow=\{itemProgress\}/);
assert.match(modal, /aria-busy="true"/);

// Homepage accepts only advertised types and clearly handles empty, invalid and oversized files.
assert.match(home, /Unsupported file type/);
assert.ok(home.includes(String.raw`if (!/\\.(pdf|jpe?g|png|docx|xlsx|pptx)$/i.test(file.name)`), 'Quick upload must match a literal filename-extension dot so valid files are accepted');
assert.match(home, /file\.size === 0/);
assert.match(home, /file\.size > maxQuickUploadBytes/);
assert.match(home, /This file is larger than the 250 MB limit/);
assert.match(home, /role="alert"/);
assert.match(home, /Ready to process/);
assert.match(home, /tabIndex=\{0\}/);
assert.match(home, /heroFilePickerRef\.current\?\.click\(\)/);

// Motion is restrained and disabled for reduced-motion users.
assert.match(css, /dnx-upload-orbit/);
assert.match(css, /dnx-progress-flow/);
assert.match(css, /dnx-progress-indeterminate/);
assert.match(css, /prefers-reduced-motion:\s*reduce/);
assert.match(css, /\.dnx-progress-indeterminate/);

console.log('PASS: async preparation, validation/retry, keyboard access, bounded progress and reduced-motion feedback.');
