import { PDFDocument, StandardFonts } from 'pdf-lib';

/**
 * Deterministic, synthetic PDF fixtures for document-conversion regressions.
 * Generated in memory so the tests do not depend on untracked binary files.
 */
const SCAN_IMAGE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

export async function createScannedImageOnlyPdf(): Promise<Buffer> {
  const document = await PDFDocument.create();
  const page = document.addPage([612, 792]);
  const image = await document.embedPng(Buffer.from(SCAN_IMAGE_PNG_BASE64, 'base64'));

  // A raster-only page intentionally contains no selectable text.
  page.drawImage(image, { x: 48, y: 360, width: 516, height: 320 });

  return Buffer.from(await document.save());
}

export async function createRegistrationFormPdf(): Promise<Buffer> {
  const document = await PDFDocument.create();
  const page = document.addPage([612, 792]);
  const form = document.getForm();

  const fullName = form.createTextField('fullName');
  fullName.setText('Sample User');
  fullName.addToPage(page, { x: 50, y: 690, width: 240, height: 24 });

  const department = form.createDropdown('department');
  department.addOptions(['Operations', 'Finance', 'Sales']);
  department.select('Operations');
  department.addToPage(page, { x: 50, y: 630, width: 240, height: 24 });

  const agreeTerms = form.createCheckBox('agreeTerms');
  agreeTerms.check();
  agreeTerms.addToPage(page, { x: 50, y: 570, width: 18, height: 18 });

  return Buffer.from(await document.save());
}

export async function createFinancialTablePdf(): Promise<Buffer> {
  const document = await PDFDocument.create();
  const page = document.addPage([612, 792]);
  const regular = await document.embedFont(StandardFonts.Helvetica);
  const bold = await document.embedFont(StandardFonts.HelveticaBold);

  page.drawText('Financial Summary', { x: 50, y: 740, size: 20, font: bold });

  const columns = [
    { x: 50, title: 'Quarter' },
    { x: 245, title: 'Revenue' },
    { x: 420, title: 'Status' },
  ];
  const rows = [
    ['Q1 2026', '$125,000', 'Approved'],
    ['Q2 2026', '$138,000', 'Approved'],
    ['Q3 2026', '$149,000', 'Pending'],
  ];

  const headerY = 690;
  columns.forEach((column) => {
    page.drawText(column.title, { x: column.x, y: headerY, size: 11, font: bold });
  });

  rows.forEach((row, rowIndex) => {
    const y = headerY - (rowIndex + 1) * 34;
    row.forEach((value, columnIndex) => {
      page.drawText(value, {
        x: columns[columnIndex].x,
        y,
        size: 10,
        font: regular,
      });
    });
  });

  return Buffer.from(await document.save());
}
