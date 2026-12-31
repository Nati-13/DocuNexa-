import { PDFDocument, PageSizes, StandardFonts, rgb } from 'pdf-lib';
import {
  buildManualCatalog,
  MANUAL_CHAPTERS,
  MANUAL_FAQ,
  MANUAL_REVISION,
  type ManualToolEntry,
} from './manualContent';

const PAGE_WIDTH = PageSizes.A4[0];
const PAGE_HEIGHT = PageSizes.A4[1];
const LEFT = 46;
const RIGHT = 46;
const TOP = 54;
const BOTTOM = 48;
const BODY_WIDTH = PAGE_WIDTH - LEFT - RIGHT;

function pdfSafeText(value: unknown): string {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u2022/g, '-')
    .replace(/\u00A0/g, ' ')
    .replace(/\u00AE/g, '(R)')
    .replace(/\u2122/g, '(TM)')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E\n\t]/g, '?')
    .replace(/[\t ]+/g, ' ')
    .trim();
}

export async function renderManualPdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle('DocuNexa User Manual');
  pdf.setAuthor('DocuNexa');
  pdf.setSubject('Public PDF and document tools, plans, daily limits, privacy, support and troubleshooting');
  pdf.setKeywords(['DocuNexa', 'user manual', 'PDF tools', 'daily limits', 'support']);
  pdf.setProducer('DocuNexa manual exporter');
  pdf.setCreator('DocuNexa');

  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage(PageSizes.A4);
  let pageNumber = 1;
  let cursorY = PAGE_HEIGHT - TOP;

  const drawPageChrome = () => {
    page.drawText('DOCUNEXA  |  USER MANUAL', {
      x: LEFT, y: PAGE_HEIGHT - 27, size: 7.5, font: bold,
      color: rgb(0.12, 0.23, 0.37),
    });
    page.drawLine({
      start: { x: LEFT, y: PAGE_HEIGHT - 34 },
      end: { x: PAGE_WIDTH - RIGHT, y: PAGE_HEIGHT - 34 },
      thickness: 0.6, color: rgb(0.82, 0.84, 0.87),
    });
    page.drawLine({
      start: { x: LEFT, y: 32 },
      end: { x: PAGE_WIDTH - RIGHT, y: 32 },
      thickness: 0.5, color: rgb(0.85, 0.86, 0.88),
    });
    page.drawText('Revision ' + MANUAL_REVISION + '  |  docunexa.pro.et/manual', {
      x: LEFT, y: 19, size: 7, font: regular, color: rgb(0.38, 0.40, 0.43),
    });
    const label = String(pageNumber);
    page.drawText(label, {
      x: PAGE_WIDTH - RIGHT - bold.widthOfTextAtSize(label, 7),
      y: 19, size: 7, font: bold, color: rgb(0.38, 0.40, 0.43),
    });
  };

  const startNewPage = () => {
    page = pdf.addPage(PageSizes.A4);
    pageNumber += 1;
    cursorY = PAGE_HEIGHT - TOP;
    drawPageChrome();
  };
  drawPageChrome();

  const ensureSpace = (height: number) => {
    if (cursorY - height < BOTTOM) startNewPage();
  };

  const drawLine = (
    value: string,
    options: { font?: typeof regular; size?: number; indent?: number; gapAfter?: number } = {},
  ) => {
    const font = options.font || regular;
    const size = options.size ?? 9;
    const indent = options.indent ?? 0;
    const lineHeight = size * 1.38;
    const text = pdfSafeText(value);
    if (!text) {
      cursorY -= options.gapAfter ?? lineHeight * 0.45;
      return;
    }

    const words = text.split(/\s+/);
    const lines: string[] = [];
    let current = '';
    const maxWidth = BODY_WIDTH - indent;
    for (const word of words) {
      const candidate = current ? current + ' ' + word : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth || !current) current = candidate;
      else { lines.push(current); current = word; }
    }
    if (current) lines.push(current);

    for (const line of lines) {
      ensureSpace(lineHeight);
      page.drawText(line, {
        x: LEFT + indent,
        y: cursorY - size,
        size,
        font,
        color: options.font === bold ? rgb(0.12, 0.23, 0.37) : rgb(0.16, 0.17, 0.19),
      });
      cursorY -= lineHeight;
    }
    cursorY -= options.gapAfter ?? size * 0.35;
  };

  const heading = (value: string, level: 1 | 2 = 1) => {
    const size = level === 1 ? 16 : 11;
    ensureSpace(size * 2.4);
    cursorY -= level === 1 ? 7 : 4;
    drawLine(value, { font: bold, size, gapAfter: level === 1 ? 6 : 4 });
  };
  const paragraph = (value: string, indent = 0) => drawLine(value, { size: 8.6, indent, gapAfter: 5 });
  const listItems = (items: string[] | undefined) => {
    for (const item of items || []) drawLine('- ' + item, { size: 8.3, indent: 9, gapAfter: 3 });
  };
  const relatedLinks = (items: Array<{ label: string; href: string }> | undefined) => {
    for (const item of items || []) paragraph(item.label + ' - ' + item.href, 9);
  };

  cursorY -= 115;
  drawLine('DOCUNEXA', { font: bold, size: 29, gapAfter: 10 });
  drawLine('User Manual', { font: bold, size: 22, gapAfter: 9 });
  paragraph('A practical guide to the public PDF and document tools, plans, daily allowances, account guidance, privacy, support, troubleshooting and safe recovery.');
  paragraph('Revision ' + MANUAL_REVISION + '  |  ' + buildManualCatalog().length + ' published tools');
  paragraph('This customer manual contains public guidance only. It does not contain private Owner Operations or administrative incident procedures.');
  cursorY -= 18;
  heading('Important usage notes', 2);
  paragraph('Read accepted formats, access notices, file-size/page limits and limitations on the selected tool page before uploading a document.');
  paragraph('Daily allowances are per tool and reset at 00:00 UTC. A published tool is not an unlimited-use promise.');
  paragraph('Many document transformations run in your browser, but account access, payment, quota, support and other website services may use network services.');
  startNewPage();

  heading('Contents', 1);
  for (const chapter of MANUAL_CHAPTERS) drawLine(chapter.title, { size: 8.8, gapAfter: 3 });
  drawLine('Public tool catalogue (' + buildManualCatalog().length + ' tools)', { size: 8.8, gapAfter: 3 });
  drawLine('Frequently asked questions', { size: 8.8, gapAfter: 3 });
  startNewPage();

  for (const chapter of MANUAL_CHAPTERS) {
    heading(chapter.title, 1);
    paragraph(chapter.intro);
    for (const item of chapter.paragraphs || []) paragraph(item);
    listItems(chapter.bullets);
    if (chapter.steps?.length) {
      heading('Steps', 2);
      chapter.steps.forEach((step, index) => paragraph(String(index + 1) + '. ' + step));
    }
    if (chapter.links?.length) {
      heading('Related public pages', 2);
      relatedLinks(chapter.links);
    }
  }

  heading('Public tool catalogue', 1);
  paragraph('This catalogue is generated from the current published tool registry and daily usage policy. The live tool page takes precedence whenever limits or access notices change.');
  buildManualCatalog().forEach(drawToolEntry);

  heading('Frequently asked questions', 1);
  for (const item of MANUAL_FAQ) {
    heading(item.question, 2);
    paragraph(item.answer);
  }

  cursorY -= 8;
  paragraph('End of public customer manual. For account, payment or technical help, use https://docunexa.pro.et/support.');
  return pdf.save();

  function drawToolEntry(tool: ManualToolEntry) {
    ensureSpace(52);
    heading(tool.name + ' [' + tool.status + ']', 2);
    paragraph('Category: ' + tool.categoryName + ' | Access: ' + tool.access);
    paragraph('Input: ' + tool.inputFormat + ' | Output: ' + tool.outputFormat);
    paragraph('Daily allowance per tool: Free ' + tool.quotas.free
      + '; Standard ' + tool.quotas.standard
      + '; Pro ' + tool.quotas.pro
      + '; Lifetime ' + tool.quotas.lifetime + ' runs/day. Reset: 00:00 UTC.');
    paragraph(tool.whatItDoes);
    if (tool.capabilities.length) {
      drawLine('Capabilities', { font: bold, size: 8.5, gapAfter: 2 });
      listItems(tool.capabilities);
    }
    if (tool.limitations.length) {
      drawLine('Limitations', { font: bold, size: 8.5, gapAfter: 2 });
      listItems(tool.limitations);
    }
    if (tool.howToSteps.length) {
      drawLine('How to use', { font: bold, size: 8.5, gapAfter: 2 });
      tool.howToSteps.forEach((step, index) => paragraph(String(index + 1) + '. ' + step, 8));
    }
    paragraph('Tool page: ' + tool.canonicalUrl);
    cursorY -= 6;
  }
}
