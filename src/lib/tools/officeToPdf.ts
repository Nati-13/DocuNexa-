import { PDFDocument, PDFFont, StandardFonts, rgb } from 'pdf-lib';
import JSZip from 'jszip';
import { sanitizeDownloadFilename } from '../downloadContract';
import { isUploadsEnabled } from '../security/killSwitches';
import { safeLoadAndValidateZip, safeReadZipEntryString } from '../security/uploadDefense';

export interface OfficeConversionResult {
  filename: string;
  bytes: Uint8Array;
  pageCount: number;
  disclaimer: string;
}

/**
 * Reconstructs spreadsheet data (.xlsx, .csv) into paginated PDF tables.
 */
// Security & Resource Constraints for untrusted workbooks
const MAX_EXCEL_BYTES = 50 * 1024 * 1024; // 50 MB
const MAX_SHEETS_TO_PROCESS = 50;
const MAX_ROWS_PER_SHEET = 5000;
const MAX_COLUMNS_PER_PAGE = 8;
const MAX_COLUMNS_PER_SHEET = 256;
const MAX_CELL_CHARACTERS = 600;
const MAX_CELL_LINES = 36;
const MAX_SPREADSHEET_PDF_PAGES = 300;

function wrapSpreadsheetCell(value: string, maxChars = 18): string[] {
  const lines: string[] = [];
  let current = '';
  for (const originalWord of value.split(/\s+/).filter(Boolean)) {
    let word = originalWord;
    while (word.length > maxChars) {
      if (current) { lines.push(current); current = ''; }
      lines.push(word.slice(0, maxChars));
      word = word.slice(maxChars);
    }
    if (!word) continue;
    if (!current) current = word;
    else if ((current + ' ' + word).length <= maxChars) current += ' ' + word;
    else { lines.push(current); current = word; }
  }
  if (current || lines.length === 0) lines.push(current);
  return lines;
}

export async function convertExcelToPdf(
  excelBuffer: ArrayBuffer,
  baseName: string,
  options: { isServerUpload?: boolean; onProgress?: (pct: number) => void; signal?: AbortSignal } = {}
): Promise<OfficeConversionResult> {
  if (options.isServerUpload && !isUploadsEnabled()) {
    throw new Error('Document conversion is temporarily disabled by administrator kill switch (DOCUNEXA_KILL_SWITCH_UPLOADS).');
  }

  if (!excelBuffer || excelBuffer.byteLength === 0) {
    throw new Error('Spreadsheet file is empty (0 bytes).');
  }
  if (excelBuffer.byteLength > MAX_EXCEL_BYTES) {
    throw new Error('Spreadsheet exceeds maximum supported size of 50 MB (file size: ' + (excelBuffer.byteLength / (1024 * 1024)).toFixed(1) + ' MB).');
  }

  // Pre-audit OpenXML ZIP spreadsheets against zip-bomb and decompression attacks.
  const excelU8 = new Uint8Array(excelBuffer);
  if (excelU8.length >= 4 && excelU8[0] === 0x50 && excelU8[1] === 0x4b) {
    await safeLoadAndValidateZip(excelBuffer, {
      maxEntries: 1000,
      maxTotalUncompressedBytes: 50 * 1024 * 1024,
      maxSingleEntryBytes: 25 * 1024 * 1024,
      maxDecompressionRatio: 100,
      isServerUpload: options.isServerUpload,
    });
  }

  const xlsxModule = await import('xlsx');
  const XLSX = (xlsxModule as any).default || xlsxModule;

  let wb: any;
  try {
    wb = XLSX.read(excelBuffer, { type: 'array', dense: true, cellDates: true });
  } catch (parseErr: any) {
    throw new Error('Failed to parse spreadsheet: ' + (parseErr.message || 'File is corrupted, password-protected, or in an unsupported format.'));
  }

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);

  const sheetNames = wb.SheetNames;
  if (!sheetNames || sheetNames.length === 0) {
    throw new Error('Spreadsheet contains no sheets or readable data tables.');
  }
  if (sheetNames.length > MAX_SHEETS_TO_PROCESS) {
    throw new Error('This converter supports up to ' + MAX_SHEETS_TO_PROCESS + ' worksheets. The input has ' + sheetNames.length + '; no worksheets were silently omitted.');
  }

  let generatedPages = 0;
  for (const name of sheetNames) {
    const ws = wb.Sheets[name];
    if (!ws) throw new Error('Worksheet "' + String(name) + '" could not be read. Conversion stopped to avoid omitting a sheet.');

    let rawData: any[][];
    try {
      rawData = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' }) as any[][];
    } catch (parseErr: any) {
      throw new Error('Worksheet "' + String(name) + '" could not be converted into rows: ' + (parseErr?.message || String(parseErr)));
    }

    if (!rawData || rawData.length === 0) continue;
    if (rawData.length > MAX_ROWS_PER_SHEET) {
      throw new Error('Worksheet "' + String(name) + '" contains ' + rawData.length + ' rows; the safe beta limit is ' + MAX_ROWS_PER_SHEET + '. No rows were truncated or omitted.');
    }

    const columnCount = rawData.reduce((maximum, row) => Math.max(maximum, Array.isArray(row) ? row.length : 0), 0);
    if (columnCount > MAX_COLUMNS_PER_SHEET) {
      throw new Error('Worksheet "' + String(name) + '" contains ' + columnCount + ' columns; the safe beta limit is ' + MAX_COLUMNS_PER_SHEET + '. No columns were silently omitted.');
    }
    if (columnCount === 0) continue;

    const headerRow = rawData[0] || [];
    const columnGroups = Math.ceil(columnCount / MAX_COLUMNS_PER_PAGE);

    for (let groupIndex = 0; groupIndex < columnGroups; groupIndex += 1) {
      const firstColumn = groupIndex * MAX_COLUMNS_PER_PAGE;
      const lastColumn = Math.min(columnCount, firstColumn + MAX_COLUMNS_PER_PAGE);
      let page: any = null;
      let yPos = 520;
      let pageInGroup = 0;

      const createPage = () => {
        if (generatedPages >= MAX_SPREADSHEET_PDF_PAGES) {
          throw new Error('Spreadsheet conversion would exceed ' + MAX_SPREADSHEET_PDF_PAGES + ' PDF pages. Narrow the workbook before converting; no partial file was returned.');
        }
        page = doc.addPage([842, 595]); // Landscape A4
        generatedPages += 1;
        pageInGroup += 1;
        page.drawText(sanitizeOfficeText(baseName, true).slice(0, 55) + ' — ' + sanitizeOfficeText(String(name)).slice(0, 35), {
          x: 40, y: 560, size: 12, font: boldFont, color: rgb(0.1, 0.2, 0.4),
        });
        page.drawText('Columns ' + (firstColumn + 1) + '-' + lastColumn + ' of ' + columnCount + ' • page ' + pageInGroup + ' • rows up to ' + rawData.length, {
          x: 40, y: 542, size: 8, font, color: rgb(0.35, 0.4, 0.48),
        });
        yPos = 520;
      };

      const drawRow = (row: any[], isHeader: boolean) => {
        const cells: string[][] = [];
        for (let column = firstColumn; column < lastColumn; column += 1) {
          const rawCell = row?.[column];
          let formatted = '';
          if (rawCell instanceof Date) formatted = rawCell.toISOString().slice(0, 10);
          else if (rawCell !== undefined && rawCell !== null) formatted = sanitizeOfficeText(String(rawCell));
          if (formatted.length > MAX_CELL_CHARACTERS) {
            throw new Error('Worksheet "' + String(name) + '", column ' + (column + 1) + ' contains a cell longer than ' + MAX_CELL_CHARACTERS + ' characters. Shorten that cell before conversion; no text was truncated.');
          }
          const lines = wrapSpreadsheetCell(formatted);
          if (lines.length > MAX_CELL_LINES) {
            throw new Error('Worksheet "' + String(name) + '", column ' + (column + 1) + ' has a cell too tall for this table layout. No cell content was truncated.');
          }
          cells.push(lines);
        }

        const maxLines = Math.max(1, ...cells.map((cell) => cell.length));
        const rowHeight = Math.max(22, maxLines * 10 + 8);
        if (rowHeight > 460) {
          throw new Error('Worksheet "' + String(name) + '" contains a row too tall for the page layout. No partial output was generated.');
        }
        if (!isHeader && yPos - rowHeight < 42) {
          createPage();
          drawRow(headerRow, true);
        }

        if (isHeader) {
          page.drawRectangle({
            x: 35, y: yPos - rowHeight + 3, width: 772, height: rowHeight,
            color: rgb(0.92, 0.94, 0.98),
          });
        }

        const colWidth = 95;
        for (let cellIndex = 0; cellIndex < cells.length; cellIndex += 1) {
          const lines = cells[cellIndex];
          for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
            page.drawText(lines[lineIndex], {
              x: 40 + cellIndex * colWidth,
              y: yPos - lineIndex * 10,
              size: isHeader ? 8.5 : 8,
              font: isHeader ? boldFont : font,
              color: isHeader ? rgb(0.1, 0.15, 0.3) : rgb(0.15, 0.15, 0.15),
            });
          }
        }
        page.drawLine({
          start: { x: 35, y: yPos - rowHeight + 3 },
          end: { x: 807, y: yPos - rowHeight + 3 },
          thickness: 0.5,
          color: rgb(0.85, 0.85, 0.88),
        });
        yPos -= rowHeight;
      };

      createPage();
      drawRow(headerRow, true);
      for (let rowIndex = 1; rowIndex < rawData.length; rowIndex += 1) {
        if (options.signal?.aborted) {
          const err = new Error('Excel conversion was cancelled.');
          err.name = 'AbortError';
          throw err;
        }
        const row = rawData[rowIndex];
        if (!Array.isArray(row)) continue;
        drawRow(row, false);
        if (rowIndex % 150 === 0) {
          options.onProgress?.(Math.min(95, Math.round((rowIndex / rawData.length) * 90)));
          await new Promise((r) => setTimeout(r, 0));
        }
      }
    }
  }

  if (doc.getPageCount() === 0) {
    const page = doc.addPage([842, 595]);
    page.drawText('Spreadsheet contains no non-empty worksheets.', {
      x: 50, y: 500, size: 14, font,
    });
  }

  const outputBytes = await doc.save();
  const pageCount = doc.getPageCount();
  if (
    outputBytes.length < 5 ||
    outputBytes[0] !== 0x25 ||
    outputBytes[1] !== 0x50 ||
    outputBytes[2] !== 0x44 ||
    outputBytes[3] !== 0x46 ||
    outputBytes[4] !== 0x2d ||
    pageCount === 0
  ) {
    throw new Error('Spreadsheet PDF verification failed: invalid generated PDF output.');
  }
  options.onProgress?.(100);
  return {
    filename: sanitizeDownloadFilename(baseName, 'pdf'),
    bytes: outputBytes,
    pageCount,
    disclaimer: 'Worksheet values are preserved as wrapped text across horizontal column groups and vertical pages. Original formulas, formatting, charts, merged-cell presentation, and print settings are not reproduced. This beta supports basic Latin text; files containing unsupported script characters are rejected rather than silently stripped.',
  };
}

/**
 * Sanitizes XML-escaped text and normalizes unicode characters to standard WinAnsi range.
 */
function sanitizeOfficeText(raw: string, allowUnsupported = false): string {
  if (!raw) return '';
  const unescaped = raw
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&#x2F;/g, '/')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2014\u2013]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '-')
    .replace(/\u00A0/g, ' ');

  const unsupported = unescaped.match(/[^\x20-\x7E\u00A0-\u00FF]/u);
  if (unsupported && !allowUnsupported) {
    const codePoint = unsupported[0].codePointAt(0)?.toString(16).toUpperCase() || 'unknown';
    throw new Error('Office conversion stopped because the source contains a character (U+' + codePoint + ') outside the bundled PDF font support. The converter will not silently delete unsupported script text; keep the original file or use a PDF conversion engine with the required font embedded.');
  }

  return unescaped.replace(/[^\x20-\x7E\u00A0-\u00FF]/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Splits text into lines that do not exceed maxChars, breaking on words where possible.
 */
function wrapTextToWidth(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number
): string[] {
  const lines: string[] = [];
  let currentLine = '';

  for (const rawWord of text.split(/\s+/).filter(Boolean)) {
    // Split an over-wide token by measured glyph width, not an approximate
    // character count, so long serials/URLs remain visible on the PDF page.
    const chunks: string[] = [];
    let chunk = '';
    for (const character of Array.from(rawWord)) {
      const candidate = chunk + character;
      if (chunk && font.widthOfTextAtSize(candidate, fontSize) > maxWidth) {
        chunks.push(chunk);
        chunk = character;
      } else {
        chunk = candidate;
      }
    }
    if (chunk) chunks.push(chunk);

    for (const part of chunks) {
      const candidate = currentLine ? currentLine + ' ' + part : part;
      if (currentLine && font.widthOfTextAtSize(candidate, fontSize) > maxWidth) {
        lines.push(currentLine);
        currentLine = part;
      } else {
        currentLine = candidate;
      }
    }
  }

  if (currentLine || lines.length === 0) lines.push(currentLine);
  return lines;
}

/**
 * Reconstructs Word document content (.docx) into a clean, genuine PDF document.
 * Parses OpenXML word/document.xml directly with JSZip, extracting headings,
 * body paragraphs, and table rows without Node-only dependencies.
 */
export async function convertWordToPdf(
  docxBuffer: ArrayBuffer,
  baseName: string,
  options: { isServerUpload?: boolean } = {}
): Promise<OfficeConversionResult> {
  if (options.isServerUpload && !isUploadsEnabled()) {
    throw new Error('Document conversion is temporarily disabled by administrator kill switch (DOCUNEXA_KILL_SWITCH_UPLOADS).');
  }

  if (!docxBuffer || docxBuffer.byteLength === 0) {
    throw new Error('Word document buffer is empty (0 bytes).');
  }

  const u8 = new Uint8Array(docxBuffer);
  if (u8.length >= 4 && u8[0] === 0xd0 && u8[1] === 0xcf && u8[2] === 0x11 && u8[3] === 0xe0) {
    throw new Error(
      'Legacy binary Word (.doc) format is not supported for client-side extraction. Please save or convert your document to modern OpenXML Word (.docx) format.'
    );
  }

  let zip: JSZip;
  try {
    zip = await safeLoadAndValidateZip(docxBuffer, {
      maxEntries: 500,
      maxTotalUncompressedBytes: 50 * 1024 * 1024,
      maxSingleEntryBytes: 25 * 1024 * 1024,
      maxDecompressionRatio: 100,
      isServerUpload: options.isServerUpload,
    });
  } catch (err: any) {
    throw new Error(`Invalid Word document: File is not a valid ZIP/DOCX package: ${err.message || err}`);
  }

  const docXmlFile = zip.files['word/document.xml'];
  if (!docXmlFile) {
    throw new Error('Invalid Word document: word/document.xml is missing from package.');
  }

  const docXml = await safeReadZipEntryString(docXmlFile, 25 * 1024 * 1024);

  // Extract structured paragraph blocks
  const pMatches = docXml.match(/<w:p[\s>][\s\S]*?<\/w:p>/g) || [];
  const parsedItems: { text: string; isHeading: boolean; isBullet: boolean }[] = [];

  for (const pXml of pMatches) {
    const tMatches = pXml.match(/<w:t(?:\s+[^>]*)?>([\s\S]*?)<\/w:t>/g) || [];
    const fullText = tMatches
      .map((t) => t.replace(/<[^>]+>/g, ''))
      .join('')
      .trim();

    const sanitized = sanitizeOfficeText(fullText);
    if (!sanitized) continue;

    const isHeading =
      /w:pStyle\s+w:val=\"Heading[1-4]\"/i.test(pXml) ||
      (sanitized.length < 70 && /^(unit|chapter|lesson|section|part|module)\b/i.test(sanitized)) ||
      (sanitized === sanitized.toUpperCase() && sanitized.length > 3 && sanitized.length < 50);

    const isBullet =
      /w:numPr/i.test(pXml) ||
      sanitized.startsWith('•') ||
      sanitized.startsWith('-') ||
      /^\d+[\.\)]\s/.test(sanitized);

    parsedItems.push({ text: sanitized, isHeading, isBullet });
  }

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);

  if (parsedItems.length === 0) {
    const emptyPage = doc.addPage([595, 842]);
    emptyPage.drawText('Word document contains no extractable text paragraphs.', {
      x: 50,
      y: 750,
      size: 14,
      font,
      color: rgb(0.4, 0.4, 0.4),
    });
  } else {
    // Paginate by actual vertical space, rather than a fixed row count:
    // headings and wrapped paragraphs have different heights.
    const outputPages: any[] = [];
    let currentPage: any = null;
    let yPos = 765;
    const MAX_WORD_PDF_PAGES = 300;

    const createPage = () => {
      if (outputPages.length >= MAX_WORD_PDF_PAGES) {
        throw new Error('Word conversion would exceed ' + MAX_WORD_PDF_PAGES + ' pages. Split the DOCX first; no partial PDF was returned.');
      }
      currentPage = doc.addPage([595, 842]);
      outputPages.push(currentPage);
      currentPage.drawText(sanitizeOfficeText(baseName, true).slice(0, 60), {
        x: 50, y: 800, size: 10, font: boldFont, color: rgb(0.2, 0.3, 0.5),
      });
      currentPage.drawLine({
        start: { x: 50, y: 792 }, end: { x: 545, y: 792 },
        thickness: 0.5, color: rgb(0.85, 0.85, 0.9),
      });
      yPos = 765;
    };

    createPage();
    for (const item of parsedItems) {
      const wrapped = wrapTextToWidth(item.text, item.isHeading ? boldFont : font, item.isHeading ? 13 : 10, 495);
      for (let lineIndex = 0; lineIndex < wrapped.length; lineIndex += 1) {
        const isHeading = item.isHeading && lineIndex === 0;
        const isBullet = item.isBullet && lineIndex === 0;
        const requiredHeight = isHeading ? 30 : 16;
        if (yPos - requiredHeight < 55) createPage();

        if (isHeading) {
          yPos -= 6;
          currentPage.drawText(wrapped[lineIndex], {
            x: 50, y: yPos, size: 13, font: boldFont, color: rgb(0.1, 0.15, 0.35),
          });
          yPos -= 24;
        } else {
          const xOffset = isBullet ? 62 : 50;
          if (isBullet && !wrapped[lineIndex].startsWith('•') && !/^\d+[\.\)]/.test(wrapped[lineIndex])) {
            currentPage.drawText('•', { x: 52, y: yPos, size: 10, font: boldFont, color: rgb(0.3, 0.3, 0.3) });
          }
          currentPage.drawText(wrapped[lineIndex], {
            x: xOffset, y: yPos, size: 10, font, color: rgb(0.15, 0.15, 0.15),
          });
          yPos -= 16;
        }
      }
      if (!item.isHeading) yPos -= 4;
    }

    outputPages.forEach((page, index) => {
      page.drawText('Page ' + (index + 1) + ' of ' + outputPages.length, {
        x: 260, y: 35, size: 9, font, color: rgb(0.55, 0.55, 0.55),
      });
    });
  }

  const outputBytes = await doc.save();
  const verifyDoc = await PDFDocument.load(outputBytes);
  if (verifyDoc.getPageCount() === 0) {
    throw new Error('Word conversion verification failed: Output PDF contains 0 pages.');
  }

  return {
    filename: sanitizeDownloadFilename(baseName, 'pdf'),
    bytes: outputBytes,
    pageCount: verifyDoc.getPageCount(),
    disclaimer: 'Text and basic heading/list cues are reflowed into a new PDF. Original pagination, exact typography, page columns, floating objects, images, headers/footers, and full table layout are not reproduced. Unsupported script glyphs are rejected rather than silently removed.',
  };
}

/**
 * Produces a text-only outline-style PDF from PowerPoint OpenXML slide paragraphs.
 * Uses the presentation relationship order and creates overflow pages instead of
 * dropping text. It does not render slide graphics or preserve the visual layout.
 */
export async function convertPowerPointToPdf(
  pptxBuffer: ArrayBuffer,
  baseName: string,
  options: { isServerUpload?: boolean } = {}
): Promise<OfficeConversionResult> {
  if (options.isServerUpload && !isUploadsEnabled()) {
    throw new Error('Document conversion is temporarily disabled by administrator kill switch (DOCUNEXA_KILL_SWITCH_UPLOADS).');
  }

  if (!pptxBuffer || pptxBuffer.byteLength === 0) {
    throw new Error('PowerPoint presentation buffer is empty (0 bytes).');
  }

  const u8 = new Uint8Array(pptxBuffer);
  if (u8.length >= 4 && u8[0] === 0xd0 && u8[1] === 0xcf && u8[2] === 0x11 && u8[3] === 0xe0) {
    throw new Error(
      'Legacy binary PowerPoint (.ppt) format is not supported for client-side extraction. Please save or convert your presentation to modern OpenXML PowerPoint (.pptx) format.'
    );
  }

  let zip: JSZip;
  try {
    zip = await safeLoadAndValidateZip(pptxBuffer, {
      maxEntries: 500,
      maxTotalUncompressedBytes: 50 * 1024 * 1024,
      maxSingleEntryBytes: 25 * 1024 * 1024,
      maxDecompressionRatio: 100,
      isServerUpload: options.isServerUpload,
    });
  } catch (err: any) {
    throw new Error(`Invalid PowerPoint document: File is not a valid ZIP/PPTX package: ${err.message || err}`);
  }

  // Prefer the order declared by ppt/presentation.xml rather than assuming
  // slide filenames are the same as the user's presentation order.
  const slideFilesInArchive = Object.keys(zip.files).filter((file) => /^ppt\/slides\/slide\d+\.xml$/.test(file));
  const presentationFile = zip.files['ppt/presentation.xml'];
  const relationshipsFile = zip.files['ppt/_rels/presentation.xml.rels'];
  let slideFiles: string[] = [];

  if (presentationFile && relationshipsFile) {
    const presentationXml = await safeReadZipEntryString(presentationFile, 5 * 1024 * 1024);
    const relationshipsXml = await safeReadZipEntryString(relationshipsFile, 5 * 1024 * 1024);
    const relationshipTargets = new Map<string, string>();
    const relationshipMatches = relationshipsXml.match(/<Relationship\b[^>]*\/?\s*>/g) || [];
    for (const relationship of relationshipMatches) {
      const id = relationship.match(/\bId="([^"]+)"/)?.[1];
      const target = relationship.match(/\bTarget="([^"]+)"/)?.[1];
      const filename = target?.match(/(?:^|\/)(slide\d+\.xml)$/)?.[1];
      if (id && filename) relationshipTargets.set(id, filename);
    }

    const orderedIds = [...presentationXml.matchAll(/<p:sldId\b[^>]*\br:id="([^"]+)"/g)].map((match) => match[1]);
    slideFiles = orderedIds
      .map((id) => relationshipTargets.get(id))
      .filter((filename): filename is string => Boolean(filename))
      .map((filename) => slideFilesInArchive.find((file) => file.endsWith('/' + filename)))
      .filter((file): file is string => Boolean(file));
  }

  if (slideFiles.length === 0) {
    slideFiles = [...slideFilesInArchive].sort((a, b) => {
      const numA = Number(a.match(/slide(\d+)\.xml$/)?.[1] || 0);
      const numB = Number(b.match(/slide(\d+)\.xml$/)?.[1] || 0);
      return numA - numB;
    });
  }

  if (slideFiles.length === 0) {
    throw new Error('Invalid PowerPoint document: Presentation package contains 0 slide XML files.');
  }

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);
  const renderedPages: any[] = [];
  const MAX_POWERPOINT_PDF_PAGES = 500;

  for (let idx = 0; idx < slideFiles.length; idx++) {
    const slideXml = await safeReadZipEntryString(zip.files[slideFiles[idx]], 25 * 1024 * 1024);
    const pMatches = slideXml.match(/<a:p[\s>][\s\S]*?<\/a:p>/g) || [];
    const paragraphs: string[] = [];

    for (const pXml of pMatches) {
      const tMatches = pXml.match(/<a:t(?:\s+[^>]*)?>([\s\S]*?)<\/a:t>/g) || [];
      const text = tMatches.map((item) => item.replace(/<[^>]+>/g, '')).join('').trim();
      const sanitized = sanitizeOfficeText(text);
      if (sanitized.length > 0) paragraphs.push(sanitized);
    }

    const titleText = paragraphs[0] || 'Slide ' + (idx + 1);
    const titleLines = wrapTextToWidth(titleText, boldFont, 20, 840);
    if (titleLines.length > 8) {
      throw new Error('PowerPoint slide ' + (idx + 1) + ' has a title too long for the safe slide layout. Shorten the title; no title text was truncated.');
    }

    let currentPage: any = null;
    let yPos = 0;
    const createSlidePage = (continuation: boolean) => {
      if (renderedPages.length >= MAX_POWERPOINT_PDF_PAGES) {
        throw new Error('PowerPoint conversion would exceed ' + MAX_POWERPOINT_PDF_PAGES + ' PDF pages. Split the deck first; no partial output was returned.');
      }
      currentPage = doc.addPage([960, 540]);
      renderedPages.push(currentPage);
      currentPage.drawRectangle({ x: 0, y: 0, width: 960, height: 540, color: rgb(0.98, 0.98, 0.99) });
      currentPage.drawRectangle({ x: 0, y: 535, width: 960, height: 5, color: rgb(0.2, 0.45, 0.85) });

      let titleY = 485;
      for (const titleLine of titleLines) {
        currentPage.drawText(titleLine, {
          x: 60, y: titleY, size: 20, font: boldFont, color: rgb(0.08, 0.16, 0.35),
        });
        titleY -= 23;
      }
      if (continuation) {
        currentPage.drawText('(continued)', {
          x: 60, y: titleY, size: 10, font, color: rgb(0.4, 0.45, 0.52),
        });
        titleY -= 17;
      }
      currentPage.drawLine({
        start: { x: 60, y: titleY - 4 }, end: { x: 900, y: titleY - 4 },
        thickness: 1, color: rgb(0.85, 0.88, 0.93),
      });
      yPos = titleY - 30;
    };

    createSlidePage(false);
    const bodyItems = paragraphs.slice(1);
    const fontSize = bodyItems.length > 8 ? 11 : 13;
    const lineSpacing = bodyItems.length > 8 ? 18 : 22;

    for (const rawItem of bodyItems) {
      const wrapped = wrapTextToWidth(rawItem, font, fontSize, 840);
      for (let lineIndex = 0; lineIndex < wrapped.length; lineIndex += 1) {
        if (yPos < 58) createSlidePage(true);
        if (lineIndex === 0) {
          currentPage.drawText('•', {
            x: 65, y: yPos, size: fontSize, font: boldFont, color: rgb(0.2, 0.45, 0.85),
          });
        }
        currentPage.drawText(wrapped[lineIndex], {
          x: 82, y: yPos, size: fontSize, font, color: rgb(0.18, 0.18, 0.18),
        });
        yPos -= lineSpacing;
      }
      yPos -= 6;
    }
  }

  renderedPages.forEach((page, index) => {
    page.drawText('Slide page ' + (index + 1) + ' of ' + renderedPages.length, {
      x: 60, y: 35, size: 10, font, color: rgb(0.5, 0.55, 0.6),
    });
  });

  const outputBytes = await doc.save();
  const verifyDoc = await PDFDocument.load(outputBytes);
  if (verifyDoc.getPageCount() !== renderedPages.length || verifyDoc.getPageCount() === 0) {
    throw new Error('PowerPoint conversion verification failed: saved page count does not match the generated deck.');
  }

  return {
    filename: sanitizeDownloadFilename(baseName, 'pdf'),
    bytes: outputBytes,
    pageCount: verifyDoc.getPageCount(),
    disclaimer: 'Text-only slide reconstruction. Slide text follows the order in the presentation file and is placed into simple 16:9 pages. Original slide positioning, shapes, images, charts, SmartArt, animations, audio/video, and transition effects are not preserved. Unsupported script glyphs are rejected rather than silently removed.',
  };
}

/**
 * Reconstructs HTML markup into a clean PDF document.
 */
export async function convertHtmlToPdf(
  htmlInput: string | ArrayBuffer,
  baseName: string,
  options: { isServerUpload?: boolean } = {}
): Promise<OfficeConversionResult> {
  if (options.isServerUpload && !isUploadsEnabled()) {
    throw new Error('Document conversion is temporarily disabled by administrator kill switch (DOCUNEXA_KILL_SWITCH_UPLOADS).');
  }

  const MAX_HTML_INPUT_BYTES = 5 * 1024 * 1024;
  const MAX_HTML_PDF_PAGES = 200;
  const htmlText = typeof htmlInput === 'string'
    ? htmlInput
    : new TextDecoder('utf-8', { fatal: true }).decode(htmlInput);

  const inputByteLength = new TextEncoder().encode(htmlText).byteLength;
  if (inputByteLength === 0) throw new Error('HTML input is empty. Paste or upload an HTML document first.');
  if (inputByteLength > MAX_HTML_INPUT_BYTES) {
    throw new Error('HTML to PDF supports up to 5 MB of HTML source per run. Reduce the source size; no partial PDF was generated.');
  }

  // This tool extracts readable text only. It does not execute scripts, load
  // external resources, or render CSS/layout. Preserve all extracted text.
  const extractedText = htmlText
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, ' ')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style\s*>/gi, ' ')
    .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;|&#160;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;|&#39;/gi, "'")
    .replace(/&#(\d+);/g, (_match, decimal: string) => {
      const codePoint = Number(decimal);
      return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : ' ';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_match, hex: string) => {
      const codePoint = Number.parseInt(hex, 16);
      return Number.isInteger(codePoint) && codePoint >= 0 && codePoint <= 0x10ffff
        ? String.fromCodePoint(codePoint)
        : ' ';
    });

  const cleanLines = extractedText
    .split(/\r?\n/)
    .map((line) => sanitizeOfficeText(line))
    .filter((line) => line.length > 0);

  if (cleanLines.length === 0) {
    throw new Error('No readable text was found in the HTML source. This text-extraction tool does not render visual HTML/CSS.');
  }

  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const boldFont = await doc.embedFont(StandardFonts.HelveticaBold);
  const pages: any[] = [];
  let page: any = null;
  let yPos = 765;

  const createPage = () => {
    if (pages.length >= MAX_HTML_PDF_PAGES) {
      throw new Error('HTML text conversion would exceed ' + MAX_HTML_PDF_PAGES + ' PDF pages. Shorten the HTML source; no partial PDF was generated.');
    }
    page = doc.addPage([595, 842]);
    pages.push(page);
    page.drawText(sanitizeOfficeText(baseName || 'HTML Document').slice(0, 70), {
      x: 50, y: 800, size: 12, font: boldFont, color: rgb(0.2, 0.3, 0.5),
    });
    page.drawLine({
      start: { x: 50, y: 790 },
      end: { x: 545, y: 790 },
      thickness: 0.5,
      color: rgb(0.85, 0.87, 0.9),
    });
    yPos = 765;
  };

  createPage();
  for (const sourceLine of cleanLines) {
    const wrappedLines = wrapTextToWidth(sourceLine, font, 10, 495);
    for (const wrappedLine of wrappedLines) {
      if (yPos < 55) createPage();
      page.drawText(wrappedLine, {
        x: 50, y: yPos, size: 10, font, color: rgb(0.15, 0.15, 0.15),
      });
      yPos -= 17;
    }
    yPos -= 3;
  }

  pages.forEach((outputPage, index) => {
    outputPage.drawText('Page ' + (index + 1) + ' of ' + pages.length, {
      x: 260, y: 30, size: 9, font, color: rgb(0.55, 0.55, 0.55),
    });
  });

  const outputBytes = await doc.save();
  const verified = await PDFDocument.load(outputBytes);
  if (verified.getPageCount() !== pages.length || verified.getPageCount() === 0) {
    throw new Error('HTML to PDF verification failed: saved page count does not match the generated pages.');
  }

  return {
    filename: sanitizeDownloadFilename(baseName, 'pdf'),
    bytes: outputBytes,
    pageCount: verified.getPageCount(),
    disclaimer: 'Text-only HTML extraction. Readable text is wrapped and preserved, but CSS styling, layout, fonts, images, SVG, links, scripts, and external resources are not rendered or executed.',
  };
}
