const fs = require('fs');
const path = require('path');

const srcDir = path.join(__dirname, '..', 'node_modules', 'pdfjs-dist', 'standard_fonts');
const destDir = path.join(__dirname, '..', 'public', 'standard_fonts');

if (!fs.existsSync(srcDir)) {
  console.warn(`[copy-pdf-assets] Source directory not found: ${srcDir}`);
  process.exit(0);
}

if (!fs.existsSync(destDir)) {
  fs.mkdirSync(destDir, { recursive: true });
}

const files = fs.readdirSync(srcDir);
let copied = 0;

for (const file of files) {
  const srcFile = path.join(srcDir, file);
  const destFile = path.join(destDir, file);
  const stat = fs.statSync(srcFile);

  if (stat.isFile()) {
    fs.copyFileSync(srcFile, destFile);
    copied++;
  }
}

// Normalize whitespace in LICENSE_LIBERATION if present
const licensePath = path.join(destDir, 'LICENSE_LIBERATION');
if (fs.existsSync(licensePath)) {
  const content = fs.readFileSync(licensePath, 'utf8');
  const normalized = content
    .split(/\r?\n/)
    .map(line => line.replace(/[ \t]+$/, ''))
    .join('\n')
    .replace(/\n+$/, '') + '\n';
  fs.writeFileSync(licensePath, normalized, 'utf8');
}

// Copy local PDF.js worker to public/ to eliminate external CDN dependency
const srcWorker = path.join(__dirname, '..', 'node_modules', 'pdfjs-dist', 'build', 'pdf.worker.min.mjs');
const destWorker = path.join(__dirname, '..', 'public', 'pdf.worker.min.mjs');
if (fs.existsSync(srcWorker)) {
  fs.copyFileSync(srcWorker, destWorker);
  console.log('[copy-pdf-assets] Successfully copied local pdf.worker.min.mjs to public/');
}

// Copy local PDF.js CMaps to public/cmaps/ to ensure local Unicode / CMap decoding without external CDN
const srcCmaps = path.join(__dirname, '..', 'node_modules', 'pdfjs-dist', 'cmaps');
const destCmaps = path.join(__dirname, '..', 'public', 'cmaps');
let cmapsCopied = 0;
if (fs.existsSync(srcCmaps)) {
  if (!fs.existsSync(destCmaps)) {
    fs.mkdirSync(destCmaps, { recursive: true });
  }
  const cmapFiles = fs.readdirSync(srcCmaps);
  for (const file of cmapFiles) {
    const srcFile = path.join(srcCmaps, file);
    const destFile = path.join(destCmaps, file);
    if (fs.statSync(srcFile).isFile()) {
      fs.copyFileSync(srcFile, destFile);
      cmapsCopied++;
    }
  }
  console.log(`[copy-pdf-assets] Successfully copied ${cmapsCopied} CMap files to public/cmaps/`);
}

console.log(`[copy-pdf-assets] Successfully copied ${copied} standard font assets to public/standard_fonts/`);

/**
 * Tesseract.js defaults to resolving its worker script through its bundled
 * module URL. That resolution is fragile in bundled Next.js client chunks.
 * Copy the worker and every matching WebAssembly core build to stable same-origin
 * paths so the browser worker can load without depending on the CDN for its code.
 */
const ocrPublicDir = path.join(__dirname, '..', 'public', 'ocr');
const ocrCorePublicDir = path.join(ocrPublicDir, 'core');
const tesseractPackageDir = path.join(__dirname, '..', 'node_modules', 'tesseract.js');
const tesseractCoreDir = path.join(__dirname, '..', 'node_modules', 'tesseract.js-core');
const tesseractWorkerSource = path.join(tesseractPackageDir, 'dist', 'worker.min.js');
const tesseractWorkerDestination = path.join(ocrPublicDir, 'worker.min.js');

if (fs.existsSync(tesseractWorkerSource) && fs.existsSync(tesseractCoreDir)) {
  fs.mkdirSync(ocrCorePublicDir, { recursive: true });
  fs.copyFileSync(tesseractWorkerSource, tesseractWorkerDestination);

  const coreFiles = fs.readdirSync(tesseractCoreDir).filter((file) =>
    /^tesseract-core.*\\.(?:js|wasm)$/.test(file)
  );
  for (const file of coreFiles) {
    fs.copyFileSync(
      path.join(tesseractCoreDir, file),
      path.join(ocrCorePublicDir, file)
    );
  }

  for (const [source, destination] of [
    [path.join(tesseractPackageDir, 'LICENSE'), path.join(ocrPublicDir, 'TESSERACT-LICENSE.txt')],
    [path.join(tesseractCoreDir, 'LICENSE'), path.join(ocrPublicDir, 'TESSERACT-CORE-LICENSE.txt')],
  ]) {
    if (fs.existsSync(source)) fs.copyFileSync(source, destination);
  }

  console.log(`[copy-pdf-assets] Copied Tesseract worker and ${coreFiles.length} WASM core assets to public/ocr/.`);
} else {
  console.warn('[copy-pdf-assets] Tesseract OCR assets were not found in node_modules; OCR worker will not be available.');
}

