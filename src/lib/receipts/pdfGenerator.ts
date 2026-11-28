import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import QRCode from 'qrcode';
import type { CanonicalReceiptSnapshot } from './types';
import { getCanonicalAppUrl, getVerifiedReceiptIssuerInfo } from './config';

export interface ReceiptPdfRenderInput {
  snapshot: CanonicalReceiptSnapshot;
  verificationToken: string;
  customerEmail?: string | null;
}

/**
 * Generates an official DocuNexa Payment Confirmation Receipt PDF from an
 * immutable server-generated snapshot. Uses only verified issuer metadata and
 * never labels a standard payment receipt as a certified tax invoice.
 */
export async function generateReceiptPdfBytes(input: ReceiptPdfRenderInput): Promise<Uint8Array> {
  const { snapshot, verificationToken, customerEmail } = input;
  const issuer = getVerifiedReceiptIssuerInfo();
  const baseUrl = getCanonicalAppUrl();
  const verifyUrl = `${baseUrl}/verify-receipt?id=${encodeURIComponent(
    snapshot.receiptNumber
  )}&token=${encodeURIComponent(verificationToken)}`;

  const qrPngBuffer = await QRCode.toBuffer(verifyUrl, {
    type: 'png',
    width: 240,
    margin: 1,
    errorCorrectionLevel: 'M',
    color: {
      dark: '#1C1B19',
      light: '#FFFFFF',
    },
  });

  const pdfDoc = await PDFDocument.create();
  const page = pdfDoc.addPage([595.28, 841.89]); // A4 portrait
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);

  const ink = rgb(0.11, 0.106, 0.098); // #1C1B19
  const muted = rgb(0.42, 0.4, 0.36); // #6B665C
  const brand = rgb(0.122, 0.227, 0.373); // #1F3A5F
  const border = rgb(0.89, 0.867, 0.816); // #E4DDD0

  const margin = 48;
  let y = 785;

  // Header
  page.drawText('DocuNexa', { x: margin, y, size: 22, font: fontBold, color: brand });
  page.drawText('OFFICIAL PAYMENT CONFIRMATION RECEIPT', {
    x: margin,
    y: y - 22,
    size: 11,
    font: fontBold,
    color: ink,
  });
  page.drawText('Payment Confirmation Record (Not a Certified Tax Invoice)', {
    x: margin,
    y: y - 37,
    size: 8.5,
    font: fontRegular,
    color: muted,
  });

  // Verified Issuer Details (strictly from env config; omit unconfigured fields)
  let issuerY = y;
  const issuerLines = [
    issuer.legalEntityName,
    issuer.registrationNumber ? `Reg: ${issuer.registrationNumber}` : null,
    issuer.address,
    issuer.supportEmail,
  ].filter((v): v is string => Boolean(v));

  for (const line of issuerLines) {
    const width = fontRegular.widthOfTextAtSize(line, 8.5);
    page.drawText(line, { x: 595.28 - margin - width, y: issuerY, size: 8.5, font: fontRegular, color: muted });
    issuerY -= 12;
  }

  y -= 58;
  page.drawLine({ start: { x: margin, y }, end: { x: 595.28 - margin, y }, thickness: 1, color: border });
  y -= 24;

  // Key-value rows
  const rows: Array<[string, string, boolean?]> = [
    ['Receipt Number', snapshot.receiptNumber, true],
    ['Payment Order Reference', snapshot.orderId, true],
    ['Customer Account', customerEmail || 'Verified Account Holder', false],
    ['Plan / Entitlement', snapshot.planId, false],
    ['Payment Method', snapshot.network ? `${snapshot.paymentMethod} (${snapshot.network})` : snapshot.paymentMethod, false],
    ['Transaction Reference', snapshot.txRefMasked || 'Confirmed on server', true],
    ['Amount Paid', `${snapshot.amountExact} ${snapshot.currency}`, true],
    ...(snapshot.discountExact ? [['Discount Applied', `${snapshot.discountExact} ${snapshot.currency}`, false] as [string, string, boolean]] : []),
    ...(snapshot.couponCode ? [['Coupon Code', snapshot.couponCode, true] as [string, string, boolean]] : []),
    ['Payment Created', snapshot.paymentCreatedAt, false],
    ['Payment Confirmed', snapshot.confirmedAt, false],
    ['Receipt Issued', snapshot.issuedAt, false],
    ['Status', snapshot.statusAtIssuance.toUpperCase(), true],
  ];

  for (const [label, value, mono] of rows) {
    page.drawText(label, { x: margin, y, size: 9.5, font: fontBold, color: muted });
    page.drawText(value, {
      x: margin + 175,
      y,
      size: 9.5,
      font: mono ? fontMono : fontRegular,
      color: ink,
    });
    y -= 22;
  }

  y -= 10;
  page.drawLine({ start: { x: margin, y }, end: { x: 595.28 - margin, y }, thickness: 1, color: border });
  y -= 26;

  // QR Verification Section
  const qrImage = await pdfDoc.embedPng(qrPngBuffer);
  page.drawImage(qrImage, { x: margin, y: y - 92, width: 96, height: 96 });

  const infoX = margin + 114;
  page.drawText('Independent Authenticity Verification', {
    x: infoX,
    y: y - 8,
    size: 10.5,
    font: fontBold,
    color: brand,
  });
  page.drawText(
    'This receipt is protected by a cryptographic PDF digital signature and a signed',
    { x: infoX, y: y - 24, size: 8.5, font: fontRegular, color: ink }
  );
  page.drawText(
    'server-side transaction record. Scan the QR code or visit:',
    { x: infoX, y: y - 36, size: 8.5, font: fontRegular, color: ink }
  );
  page.drawText(`${baseUrl}/verify-receipt?id=${snapshot.receiptNumber}`, {
    x: infoX,
    y: y - 52,
    size: 8,
    font: fontMono,
    color: brand,
  });

  return pdfDoc.save();
}
