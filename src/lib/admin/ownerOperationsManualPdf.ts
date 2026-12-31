import { PDFDocument, PageSizes, StandardFonts, rgb } from 'pdf-lib';
import {
  buildOwnerToolDiagnostics,
  OWNER_ERROR_GUIDES,
  OWNER_MANUAL_REVISION,
  OWNER_OPERATIONS_SECTIONS,
  type OwnerToolDiagnostic,
} from '@/lib/admin/ownerOperationsManual';

const PAGE_WIDTH = PageSizes.A4[0];
const PAGE_HEIGHT = PageSizes.A4[1];
const LEFT = 44;
const RIGHT = 44;
const TOP = 56;
const BOTTOM = 48;
const CONTENT_WIDTH = PAGE_WIDTH - LEFT - RIGHT;

function safePdfText(value: unknown): string {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/[–—]/g, '-')
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/≠/g, '!=')
    .replace(/…/g, '...')
    .replace(/•/g, '-')
    .replace(/\u00a0/g, ' ')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E\n\t]/g, '?')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

export async function renderOwnerOperationsManualPdf(): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle('DocuNexa Operations and Recovery Manual');
  pdf.setAuthor('DocuNexa');
  pdf.setSubject('Private Owner-only operational incident response, troubleshooting and recovery runbook');
  pdf.setKeywords([
    'DocuNexa',
    'Owner operations',
    'recovery manual',
    'incident response',
    'private administration',
  ]);
  pdf.setProducer('DocuNexa Owner Operations Manual exporter');
  pdf.setCreator('DocuNexa');
  pdf.setCreationDate(new Date());
  pdf.setModificationDate(new Date());

  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage(PageSizes.A4);
  let pageNumber = 1;
  let cursorY = PAGE_HEIGHT - TOP;

  const drawChrome = () => {
    page.drawText('DOCUNEXA  |  PRIVATE OWNER OPERATIONS', {
      x: LEFT,
      y: PAGE_HEIGHT - 27,
      size: 7.2,
      font: bold,
      color: rgb(0.48, 0.12, 0.12),
    });
    page.drawLine({
      start: { x: LEFT, y: PAGE_HEIGHT - 34 },
      end: { x: PAGE_WIDTH - RIGHT, y: PAGE_HEIGHT - 34 },
      thickness: 0.6,
      color: rgb(0.82, 0.84, 0.87),
    });
    page.drawLine({
      start: { x: LEFT, y: 32 },
      end: { x: PAGE_WIDTH - RIGHT, y: 32 },
      thickness: 0.5,
      color: rgb(0.85, 0.86, 0.88),
    });
    const footer = 'PRIVATE - OWNER ONLY  |  Revision ' + OWNER_MANUAL_REVISION;
    page.drawText(footer, {
      x: LEFT,
      y: 19,
      size: 6.7,
      font: regular,
      color: rgb(0.42, 0.42, 0.45),
    });
    const number = String(pageNumber);
    page.drawText(number, {
      x: PAGE_WIDTH - RIGHT - bold.widthOfTextAtSize(number, 7),
      y: 19,
      size: 7,
      font: bold,
      color: rgb(0.38, 0.40, 0.43),
    });
  };

  const newPage = () => {
    page = pdf.addPage(PageSizes.A4);
    pageNumber += 1;
    cursorY = PAGE_HEIGHT - TOP;
    drawChrome();
  };
  drawChrome();

  const ensureSpace = (height: number) => {
    if (cursorY - height < BOTTOM) newPage();
  };

  const drawParagraph = (
    value: unknown,
    options: { size?: number; indent?: number; bold?: boolean; gapAfter?: number } = {},
  ) => {
    const text = safePdfText(value);
    const size = options.size ?? 8.4;
    const indent = options.indent ?? 0;
    const font = options.bold ? bold : regular;
    const lineHeight = size * 1.4;
    const maxWidth = CONTENT_WIDTH - indent;
    if (!text) {
      cursorY -= options.gapAfter ?? size * 0.5;
      return;
    }

    const wrapped: string[] = [];
    for (const sourceLine of text.split('\n')) {
      if (!sourceLine.trim()) {
        wrapped.push('');
        continue;
      }
      const words = sourceLine.split(/\s+/);
      let current = '';
      for (const word of words) {
        const candidate = current ? current + ' ' + word : word;
        if (font.widthOfTextAtSize(candidate, size) <= maxWidth || !current) {
          current = candidate;
        } else {
          wrapped.push(current);
          current = word;
        }
      }
      if (current) wrapped.push(current);
    }

    for (const line of wrapped) {
      if (!line) {
        cursorY -= lineHeight * 0.5;
        continue;
      }
      ensureSpace(lineHeight);
      page.drawText(line, {
        x: LEFT + indent,
        y: cursorY - size,
        size,
        font,
        color: options.bold ? rgb(0.12, 0.23, 0.37) : rgb(0.16, 0.17, 0.19),
      });
      cursorY -= lineHeight;
    }
    cursorY -= options.gapAfter ?? size * 0.32;
  };

  const heading = (value: string, level: 1 | 2 | 3 = 1) => {
    const size = level === 1 ? 15 : level === 2 ? 10.5 : 8.8;
    ensureSpace(size * 2.4);
    cursorY -= level === 1 ? 7 : 4;
    drawParagraph(value, { size, bold: true, gapAfter: level === 1 ? 6 : 3 });
  };

  const numbered = (items: string[]) => {
    items.forEach((item, index) => {
      drawParagraph(String(index + 1) + '. ' + item, { indent: 10, size: 8.1, gapAfter: 3 });
    });
  };

  const bulleted = (items: string[]) => {
    items.forEach((item) => drawParagraph('- ' + item, { indent: 10, size: 8.1, gapAfter: 3 }));
  };

  // Cover page.
  cursorY -= 115;
  drawParagraph('DOCUNEXA', { size: 27, bold: true, gapAfter: 9 });
  drawParagraph('Operations & Recovery Manual', { size: 21, bold: true, gapAfter: 12 });
  drawParagraph('PRIVATE OWNER REFERENCE', { size: 10, bold: true, gapAfter: 14 });
  drawParagraph('Incident response, tool diagnostics, authentication, payments, database operations, scheduled jobs, AI safeguards, security, deployments, and release verification.', { size: 9.2, gapAfter: 8 });
  drawParagraph('Revision ' + OWNER_MANUAL_REVISION + '  |  ' + OWNER_OPERATIONS_SECTIONS.length + ' runbook chapters  |  ' + OWNER_ERROR_GUIDES.length + ' known error guides  |  ' + buildOwnerToolDiagnostics().length + ' tool diagnostics', { size: 8.1, gapAfter: 16 });
  heading('Handling and access', 2);
  drawParagraph('This document is generated only after server-side Owner authorization. It contains internal operational guidance and must not be shared publicly. It is a diagnostic runbook, not a live health report. Confirm the current environment, permissions, deployment, and database state before making a change.', { size: 8.7, gapAfter: 8 });
  drawParagraph('Never place API keys, passwords, session tokens, customer document contents, or payment secrets in this manual. Do not infer that a tool, service, or release gate is healthy merely because it appears in this catalogue.', { size: 8.7 });
  newPage();

  heading('Contents', 1);
  OWNER_OPERATIONS_SECTIONS.forEach((section) => drawParagraph(section.title, { size: 8.5, gapAfter: 3 }));
  drawParagraph('Known application error-code guide', { size: 8.5, gapAfter: 3 });
  drawParagraph('Tool-by-tool failure diagnostics', { size: 8.5, gapAfter: 3 });
  newPage();

  for (const section of OWNER_OPERATIONS_SECTIONS) {
    heading(section.title, 1);
    drawParagraph(section.summary, { size: 8.6, gapAfter: 5 });
    heading('Investigation checklist', 2);
    numbered(section.checks);
    heading('Safe response', 2);
    bulleted(section.actions);
    if (section.links?.length) {
      heading('Related internal/public routes', 3);
      section.links.forEach((link) => drawParagraph(link.label + ' - ' + link.href, { size: 7.8, indent: 8, gapAfter: 2 }));
    }
  }

  heading('Known application error-code guide', 1);
  drawParagraph('These are documented application/Admin error codes. An empty event list is not proof that all services are healthy.', { size: 8.4 });
  for (const guide of OWNER_ERROR_GUIDES) {
    heading(guide.code + ' [' + guide.severity.toUpperCase() + ']', 2);
    drawParagraph('Family: ' + guide.family, { size: 7.8 });
    drawParagraph('Symptoms: ' + guide.symptoms, { size: 8.1 });
    heading('Investigate', 3);
    numbered(guide.investigate);
    heading('Safe response', 3);
    bulleted(guide.safeResponse);
  }

  heading('Tool-by-tool failure diagnostics', 1);
  drawParagraph('The entries below are generated from the published tool registry and reference catalogue. They are not fresh end-to-end health checks. Use current logs and controlled tests to establish actual health.', { size: 8.4 });
  const tools: OwnerToolDiagnostic[] = buildOwnerToolDiagnostics();
  for (const tool of tools) {
    heading(tool.name + ' [' + tool.status + ']', 2);
    drawParagraph('Route: ' + tool.route + ' | Category: ' + tool.categoryName + ' | Access: ' + tool.access, { size: 7.7 });
    drawParagraph('Input: ' + tool.inputFormat + ' | Output: ' + tool.outputFormat, { size: 7.7 });
    drawParagraph('Daily allowance per tool: Free ' + tool.quotas.free + '; Standard ' + tool.quotas.standard + '; Pro ' + tool.quotas.pro + '; Lifetime ' + tool.quotas.lifetime + ' runs/day. Reset: 00:00 UTC.', { size: 7.7 });
    drawParagraph(tool.whatItDoes, { size: 8.1 });
    heading('Diagnostic checks', 3);
    numbered(tool.diagnosticChecks);
    heading('Limitations and cautions', 3);
    bulleted(tool.limitations);
    drawParagraph(tool.categoryCaution, { size: 7.9 });
    cursorY -= 5;
  }

  drawParagraph('End of private Owner Operations & Recovery Manual. Confirm the live environment and authorization before any operational action.', { size: 8.3, bold: true, gapAfter: 3 });
  return pdf.save();
}
