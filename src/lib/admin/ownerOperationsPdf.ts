import { PDFDocument, PageSizes, StandardFonts, rgb } from 'pdf-lib';
import {
  OWNER_ERROR_GUIDES,
  OWNER_MANUAL_REVISION,
  OWNER_OPERATIONS_SECTIONS,
  buildOwnerToolDiagnostics,
  type OwnerErrorGuide,
  type OwnerOperationsSection,
  type OwnerToolDiagnostic,
} from '@/lib/admin/ownerOperationsManual';

const PAGE_WIDTH = PageSizes.A4[0];
const PAGE_HEIGHT = PageSizes.A4[1];
const LEFT = 44;
const RIGHT = 44;
const TOP = 54;
const BOTTOM = 48;
const BODY_WIDTH = PAGE_WIDTH - LEFT - RIGHT;

function safePdfText(value: unknown): string {
  return String(value ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/[\u2022\u2023\u25E6]/g, '-')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E\n\t]/g, '?')
    .replace(/[\t ]+/g, ' ')
    .trim();
}

export interface OwnerManualPdfSource {
  sections: OwnerOperationsSection[];
  errors: OwnerErrorGuide[];
  tools: OwnerToolDiagnostic[];
  revision: string;
}

export async function renderOwnerOperationsPdf(
  source: OwnerManualPdfSource = {
    sections: OWNER_OPERATIONS_SECTIONS,
    errors: OWNER_ERROR_GUIDES,
    tools: buildOwnerToolDiagnostics(),
    revision: OWNER_MANUAL_REVISION,
  },
): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle('DocuNexa Operations & Recovery Manual');
  pdf.setAuthor('DocuNexa');
  pdf.setSubject('Private Owner-only incident response, security, deployment, recovery, and tool diagnostics');
  pdf.setKeywords(['DocuNexa', 'Owner operations', 'incident response', 'recovery', 'private']);
  pdf.setProducer('DocuNexa Owner Operations Manual exporter');
  pdf.setCreator('DocuNexa');

  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  let page = pdf.addPage(PageSizes.A4);
  let pageNumber = 1;
  let cursorY = PAGE_HEIGHT - TOP;

  const drawPageChrome = () => {
    page.drawText('DOCUNEXA  |  PRIVATE OWNER OPERATIONS', {
      x: LEFT,
      y: PAGE_HEIGHT - 27,
      size: 7.2,
      font: bold,
      color: rgb(0.12, 0.23, 0.37),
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
    page.drawText('CONFIDENTIAL - OWNER ONLY  |  Revision ' + source.revision, {
      x: LEFT,
      y: 19,
      size: 6.8,
      font: regular,
      color: rgb(0.38, 0.40, 0.43),
    });
    const label = String(pageNumber);
    page.drawText(label, {
      x: PAGE_WIDTH - RIGHT - bold.widthOfTextAtSize(label, 7),
      y: 19,
      size: 7,
      font: bold,
      color: rgb(0.38, 0.40, 0.43),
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

  const drawText = (
    value: string,
    options: { font?: typeof regular; size?: number; indent?: number; gapAfter?: number } = {},
  ) => {
    const font = options.font || regular;
    const size = options.size ?? 8.5;
    const indent = options.indent ?? 0;
    const lineHeight = size * 1.42;
    const safe = safePdfText(value);
    if (!safe) {
      cursorY -= options.gapAfter ?? lineHeight * 0.5;
      return;
    }

    const maxWidth = BODY_WIDTH - indent;
    const lines: string[] = [];
    let current = '';
    for (const word of safe.split(/\s+/)) {
      let candidate = current ? current + ' ' + word : word;
      if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
        current = candidate;
        continue;
      }
      if (current) {
        lines.push(current);
        current = '';
      }
      while (font.widthOfTextAtSize(word, size) > maxWidth) {
        let part = '';
        for (const character of word) {
          if (font.widthOfTextAtSize(part + character, size) > maxWidth && part) {
            lines.push(part);
            part = character;
          } else {
            part += character;
          }
        }
        current = part;
      }
      if (!current) current = word;
    }
    if (current) lines.push(current);

    for (const line of lines) {
      ensureSpace(lineHeight);
      page.drawText(line, {
        x: LEFT + indent,
        y: cursorY - size,
        size,
        font,
        color: options.font === bold
          ? rgb(0.12, 0.23, 0.37)
          : rgb(0.16, 0.17, 0.19),
      });
      cursorY -= lineHeight;
    }
    cursorY -= options.gapAfter ?? size * 0.35;
  };

  const heading = (value: string, level: 1 | 2 | 3 = 1) => {
    const size = level === 1 ? 15 : level === 2 ? 10.5 : 8.8;
    ensureSpace(size * 2.3);
    cursorY -= level === 1 ? 6 : 3;
    drawText(value, { font: bold, size, gapAfter: level === 1 ? 5 : 3 });
  };
  const paragraph = (value: string) => drawText(value, { size: 8.2, gapAfter: 4 });
  const numbered = (items: string[]) => {
    items.forEach((item, index) => drawText((index + 1) + '. ' + item, { size: 7.9, indent: 10, gapAfter: 3 }));
  };
  const bullets = (items: string[]) => {
    items.forEach((item) => drawText('- ' + item, { size: 7.9, indent: 10, gapAfter: 3 }));
  };

  cursorY -= 90;
  drawText('DOCUNEXA', { font: bold, size: 26, gapAfter: 8 });
  drawText('Operations & Recovery Manual', { font: bold, size: 19, gapAfter: 7 });
  paragraph('Private Owner-only runbook for incident response, failed pages, document processing, account and payment operations, database safety, scheduled jobs, AI provider controls, security, deployment recovery, and search visibility.');
  paragraph('Revision ' + source.revision + ' | ' + source.sections.length + ' runbook chapters | ' + source.errors.length + ' error guides | ' + source.tools.length + ' published tools indexed');
  heading('Confidentiality and safe use', 2);
  paragraph('This document is private operational guidance. Store it securely. It is not a credential store, a live health report, or an authorization bypass. Never add passwords, API keys, session tokens, customer document contents, or private customer data.');
  paragraph('This manual is generated from the current application reference data. It does not mean each tool, payment provider, page, scheduled job, or external service has just passed an end-to-end test. Verify current environment, deployment SHA, migration state, permissions, monitoring, and runtime evidence before taking action.');
  startNewPage();

  heading('Contents', 1);
  source.sections.forEach((section) => drawText(section.title, { size: 8.2, gapAfter: 3 }));
  drawText('Known application error-code guide', { size: 8.2, gapAfter: 3 });
  drawText('Tool-by-tool failure diagnostics', { size: 8.2, gapAfter: 3 });
  startNewPage();

  for (const section of source.sections) {
    heading(section.title, 1);
    paragraph(section.summary);
    if (section.checks.length) {
      heading('Investigation checklist', 2);
      numbered(section.checks);
    }
    if (section.actions.length) {
      heading('Safe response and actions', 2);
      bullets(section.actions);
    }
    if (section.links?.length) {
      heading('Related pages and references', 2);
      section.links.forEach((link) => paragraph(link.label + ' - ' + link.href));
    }
  }

  heading('Known application error-code guide', 1);
  for (const error of source.errors) {
    heading(error.code + ' - ' + error.family, 2);
    paragraph('Severity: ' + error.severity);
    paragraph(error.symptoms);
    heading('Investigate', 3);
    numbered(error.investigate);
    heading('Safe response', 3);
    bullets(error.safeResponse);
  }

  heading('Tool-by-tool failure diagnostics', 1);
  paragraph('The diagnostic catalogue is generated from the current published registry and reference data. It is not a live tool health report.');
  for (const tool of source.tools) {
    heading(tool.name + ' [' + tool.status + ']', 2);
    paragraph('Route: ' + tool.route + ' | Category: ' + tool.categoryName + ' | Workload: ' + tool.workload);
    paragraph('Access: ' + tool.access);
    paragraph('Input: ' + tool.inputFormat + ' | Output: ' + tool.outputFormat);
    paragraph('Daily per-tool allowance: Free ' + tool.quotas.free
      + '; Standard ' + tool.quotas.standard
      + '; Pro ' + tool.quotas.pro
      + '; Lifetime ' + tool.quotas.lifetime
      + '. Resets at 00:00 UTC.');
    paragraph(tool.whatItDoes);
    paragraph('Category caution: ' + tool.categoryCaution);
    heading('Owner diagnostic checks', 3);
    numbered(tool.diagnosticChecks);
    heading('Known limitations', 3);
    bullets(tool.limitations);
  }

  paragraph('End of private Owner Operations & Recovery Manual. Verify each environment independently and preserve an audit trail for any privileged action.');
  return pdf.save();
}
