import crypto from 'node:crypto';
import forge from 'node-forge';
import { PDFDocument } from 'pdf-lib';
import { pdflibAddPlaceholder } from '@signpdf/placeholder-pdf-lib';
import { SignPdf } from '@signpdf/signpdf';
import { P12Signer } from '@signpdf/signer-p12';
import { isProductionRuntime } from './config';

export interface PdfSigningCertificateConfig {
  p12Buffer: Buffer;
  passphrase: string;
  isSelfSigned: boolean;
}

export interface SignedPdfResult {
  signedPdf: Buffer;
  pdfSha256: string;
  certThumbprint: string;
  isSelfSigned: boolean;
  algorithm: 'PKCS7-SHA256';
}

export interface PdfSignatureVerificationResult {
  valid: boolean;
  isSelfSigned: boolean;
  certThumbprint: string | null;
  reason?: string;
}

/**
 * Embeds a genuine detached PKCS#7/CMS cryptographic signature into a PDF document.
 * Rejects self-signed/test certificates in production runtime.
 */
export async function signReceiptPdf(
  unsignedPdfBytes: Uint8Array,
  certConfig: PdfSigningCertificateConfig
): Promise<SignedPdfResult> {
  if (!certConfig?.p12Buffer || certConfig.p12Buffer.length === 0) {
    throw new Error('PDF_SIGNING_CERT_UNAVAILABLE: No signing certificate configured.');
  }
  if (isProductionRuntime() && certConfig.isSelfSigned) {
    throw new Error('SELF_SIGNED_CERT_PROHIBITED_IN_PRODUCTION');
  }

  const pdfDoc = await PDFDocument.load(unsignedPdfBytes);
  pdflibAddPlaceholder({
    pdfDoc,
    reason: 'DocuNexa Official Payment Receipt Authenticity',
    contactInfo: 'docunexa.pro.et',
    name: 'DocuNexa Receipt Authority',
    location: 'DocuNexa Server',
  });

  const pdfWithPlaceholder = Buffer.from(await pdfDoc.save());
  const signer = new P12Signer(certConfig.p12Buffer, { passphrase: certConfig.passphrase });
  const signPdf = new SignPdf();
  const signedPdf = await signPdf.sign(pdfWithPlaceholder, signer);

  const pdfSha256 = crypto.createHash('sha256').update(signedPdf).digest('hex');
  const certThumbprint = extractP12CertThumbprint(certConfig.p12Buffer, certConfig.passphrase);

  return {
    signedPdf,
    pdfSha256,
    certThumbprint,
    isSelfSigned: certConfig.isSelfSigned,
    algorithm: 'PKCS7-SHA256',
  };
}

/**
 * Independently verifies a signed PDF's /ByteRange and detached PKCS#7 /Contents signature.
 * Detects any modification to signed PDF bytes.
 */
export function verifyReceiptPdfSignature(pdfBuffer: Buffer): PdfSignatureVerificationResult {
  try {
    const pdfStr = pdfBuffer.toString('latin1');
    const byteRangeMatch = pdfStr.match(/\/ByteRange\s*\[\s*(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s*\]/);
    if (!byteRangeMatch) {
      return { valid: false, isSelfSigned: true, certThumbprint: null, reason: 'MISSING_BYTE_RANGE' };
    }

    const a = parseInt(byteRangeMatch[1], 10);
    const b = parseInt(byteRangeMatch[2], 10);
    const c = parseInt(byteRangeMatch[3], 10);
    const d = parseInt(byteRangeMatch[4], 10);

    if (a !== 0 || c <= b || c + d !== pdfBuffer.length) {
      return { valid: false, isSelfSigned: true, certThumbprint: null, reason: 'INVALID_BYTE_RANGE_BOUNDS' };
    }

    const contentsSlice = pdfBuffer.subarray(b + 1, c - 1).toString('latin1').replace(/\s+/g, '');
    const trimmedHex = contentsSlice.replace(/0+$/, '');
    const derHex = trimmedHex.length % 2 === 0 ? trimmedHex : `${trimmedHex}0`;
    const derBytes = Buffer.from(derHex, 'hex').toString('binary');

    const asn1 = forge.asn1.fromDer(derBytes);
    const p7 = forge.pkcs7.messageFromAsn1(asn1) as any;

    if (!p7 || !p7.certificates || p7.certificates.length === 0) {
      return { valid: false, isSelfSigned: true, certThumbprint: null, reason: 'MISSING_EMBEDDED_CERTIFICATE' };
    }

    const cert = p7.certificates[0];
    const certDer = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
    const certThumbprint = crypto
      .createHash('sha256')
      .update(Buffer.from(certDer, 'binary'))
      .digest('hex');

    const isSelfSigned =
      cert.issuer?.hash && cert.subject?.hash ? cert.issuer.hash === cert.subject.hash : true;

    const signedData = Buffer.concat([
      pdfBuffer.subarray(a, a + b),
      pdfBuffer.subarray(c, c + d),
    ]);
    const actualDigestHex = crypto.createHash('sha256').update(signedData).digest('hex');

    const rawContent = p7.rawCapture;
    if (!rawContent || !rawContent.authenticatedAttributes) {
      return { valid: false, isSelfSigned, certThumbprint, reason: 'MISSING_AUTHENTICATED_ATTRIBUTES' };
    }

    const mdAttr = rawContent.authenticatedAttributes.find(
      (attr: any) => forge.asn1.derToOid(attr.value[0].value) === forge.pki.oids.messageDigest
    );
    if (!mdAttr) {
      return { valid: false, isSelfSigned, certThumbprint, reason: 'MISSING_MESSAGE_DIGEST_ATTR' };
    }

    const embeddedDigestBytes = mdAttr.value[1].value[0].value as string;
    const embeddedDigestHex = Buffer.from(embeddedDigestBytes, 'binary').toString('hex');
    if (embeddedDigestHex !== actualDigestHex) {
      return { valid: false, isSelfSigned, certThumbprint, reason: 'PDF_BYTES_MODIFIED_DIGEST_MISMATCH' };
    }

    // Verify RSA/PKCS#1 v1.5 signature over DER-encoded authenticatedAttributes (SET tag 0x31)
    const setAsn1 = forge.asn1.create(
      forge.asn1.Class.UNIVERSAL,
      forge.asn1.Type.SET,
      true,
      rawContent.authenticatedAttributes
    );
    const attrsDer = forge.asn1.toDer(setAsn1).getBytes();
    const md = forge.md.sha256.create();
    md.update(attrsDer);

    const verified = (cert.publicKey as forge.pki.rsa.PublicKey).verify(
      md.digest().bytes(),
      rawContent.signature
    );

    return verified
      ? { valid: true, isSelfSigned, certThumbprint }
      : { valid: false, isSelfSigned, certThumbprint, reason: 'PKCS7_SIGNATURE_INVALID' };
  } catch {
    return { valid: false, isSelfSigned: true, certThumbprint: null, reason: 'PDF_SIGNATURE_PARSE_ERROR' };
  }
}

function extractP12CertThumbprint(p12Buffer: Buffer, passphrase: string): string {
  const p12Asn1 = forge.asn1.fromDer(p12Buffer.toString('binary'));
  const p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, passphrase);
  const certBags = p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [];
  const cert = certBags[0]?.cert;
  if (!cert) return 'unknown';
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
  return crypto.createHash('sha256').update(Buffer.from(der, 'binary')).digest('hex');
}

/**
 * Test-only ephemeral self-signed X.509 + PKCS#12 fixture generator.
 * Never committed to repository and never accepted in production.
 */
export function generateEphemeralTestP12(
  commonName = 'DocuNexa Test Receipt Signer (UNTRUSTED SELF-SIGNED)',
  passphrase = 'test-ephemeral-passphrase'
): PdfSigningCertificateConfig {
  const keys = forge.pki.rsa.generateKeyPair(2048);
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01';
  const now = new Date();
  cert.validity.notBefore = new Date(now.getTime() - 60_000);
  cert.validity.notAfter = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  const attrs = [{ name: 'commonName', value: commonName }];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());

  const p12Asn1 = forge.pkcs12.toPkcs12Asn1(keys.privateKey, [cert], passphrase, {
    algorithm: '3des',
  });
  const p12Der = forge.asn1.toDer(p12Asn1).getBytes();

  return {
    p12Buffer: Buffer.from(p12Der, 'binary'),
    passphrase,
    isSelfSigned: true,
  };
}
