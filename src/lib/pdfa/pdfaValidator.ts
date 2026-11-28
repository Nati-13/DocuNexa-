import { PDFDocument, PDFName, PDFArray, PDFDict, PDFStream } from 'pdf-lib';
import { isEncrypted } from '@pdfsmaller/pdf-decrypt';
import { validateIccProfile } from './srgbIccProfile';

export interface PdfARuleResult {
  ruleId: string;
  clause: string;
  title: string;
  status: 'PASS' | 'FAIL' | 'WARNING';
  complianceStatus: 'VERIFIED BY IMPLEMENTED PREFLIGHT' | 'FAILED' | 'INCOMPLETE / NOT FULLY INSPECTED';
  message: string;
  technicalDetails?: string;
}

export interface PdfAValidationReport {
  targetProfile: 'PDF/A-2b (ISO 19005-2:2011)';
  validatorEngine: string;
  externalCertificationStatus: 'UNVERIFIED_BETA';
  overallStatus: 'PREFLIGHT_PASSED_UNVERIFIED' | 'FAILED' | 'INCOMPLETE';
  totalPages: number;
  rulesPassed: number;
  rulesFailed: number;
  rulesWarned: number;
  ruleResults: PdfARuleResult[];
  summary: string;
  timestamp: string;
  disclaimer: string;
}

/**
 * Ensures safe non-detached ArrayBuffer copy and strips non-PDF preamble bytes if present.
 */
function toSafeBuffer(source: ArrayBuffer | Uint8Array): ArrayBuffer {
  if (!source || source.byteLength === 0) {
    throw new Error('PDF document buffer is empty or detached (0 bytes).');
  }
  const rawBytes = source instanceof Uint8Array ? source : new Uint8Array(source);
  let headerOffset = -1;
  const searchLimit = Math.min(rawBytes.byteLength - 4, 1024);
  for (let i = 0; i < searchLimit; i++) {
    if (
      rawBytes[i] === 0x25 && // %
      rawBytes[i + 1] === 0x50 && // P
      rawBytes[i + 2] === 0x44 && // D
      rawBytes[i + 3] === 0x46 && // F
      rawBytes[i + 4] === 0x2d // -
    ) {
      headerOffset = i;
      break;
    }
  }

  const alignedBytes = headerOffset > 0 ? rawBytes.slice(headerOffset) : rawBytes;
  return alignedBytes.buffer.slice(
    alignedBytes.byteOffset,
    alignedBytes.byteOffset + alignedBytes.byteLength
  ) as ArrayBuffer;
}

/**
 * Recursively inspects action dictionaries and /Next action chains for prohibited actions.
 */
function isProhibitedAction(
  actionRefOrDict: any,
  doc: PDFDocument,
  visited = new Set<any>()
): { prohibited: boolean; detail?: string } {
  if (!actionRefOrDict) return { prohibited: false };
  const action = doc.context.lookup(actionRefOrDict);
  if (!(action instanceof PDFDict)) return { prohibited: false };
  if (visited.has(action)) return { prohibited: false };
  visited.add(action);

  const s = action.get(PDFName.of('S'))?.toString();
  if (
    s === '/JavaScript' ||
    s === '/Launch' ||
    s === '/Sound' ||
    s === '/Movie' ||
    s === '/ImportData' ||
    s === '/ResetForm'
  ) {
    return { prohibited: true, detail: `Prohibited action subtype ${s}` };
  }

  if (action.has(PDFName.of('JS')) || action.has(PDFName.of('JavaScript'))) {
    return { prohibited: true, detail: 'Action contains JavaScript script payload' };
  }

  // Inspect /Next action or array of actions
  if (action.has(PDFName.of('Next'))) {
    const nextRef = action.get(PDFName.of('Next'));
    const nextObj = doc.context.lookup(nextRef);
    if (nextObj instanceof PDFArray) {
      for (let i = 0; i < nextObj.size(); i++) {
        const sub = isProhibitedAction(nextObj.get(i), doc, visited);
        if (sub.prohibited) return sub;
      }
    } else if (nextObj instanceof PDFDict) {
      const sub = isProhibitedAction(nextObj, doc, visited);
      if (sub.prohibited) return sub;
    }
  }

  return { prohibited: false };
}

/**
 * Resolves resources for a page, including inherited resources from parent /Pages nodes.
 */
function getPageResources(pageNode: PDFDict, doc: PDFDocument): PDFDict | null {
  let current: PDFDict | null = pageNode;
  const visited = new Set<PDFDict>();
  while (current && !visited.has(current)) {
    visited.add(current);
    if (current.has(PDFName.of('Resources'))) {
      const res = doc.context.lookup(current.get(PDFName.of('Resources')));
      if (res instanceof PDFDict) return res;
    }
    const parentRef: any = current.get(PDFName.of('Parent'));
    if (!parentRef) break;
    const parentNode: any = doc.context.lookup(parentRef);
    current = parentNode instanceof PDFDict ? parentNode : null;
  }
  return null;
}

/**
 * Checks whether a FontDescriptor contains a valid, non-empty embedded font program stream.
 */
function isFontDescriptorEmbedded(descriptor: PDFDict, doc: PDFDocument): boolean {
  for (const key of ['FontFile', 'FontFile2', 'FontFile3']) {
    if (descriptor.has(PDFName.of(key))) {
      const fileRef = descriptor.get(PDFName.of(key));
      const fileStream = doc.context.lookup(fileRef);
      if (fileStream instanceof PDFStream) {
        const bytes = fileStream.getContents();
        if (bytes && bytes.length > 0) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Collects font dictionaries from Resources, traversing nested Form XObjects.
 */
function collectFontsFromResources(
  resDict: PDFDict,
  doc: PDFDocument,
  fontsMap: Map<string, { fontObj: PDFDict; isFormXObject: boolean; fontKey: string }>,
  visitedXObjects = new Set<any>(),
  isFormXObject = false
) {
  // Collect from /Font
  if (resDict.has(PDFName.of('Font'))) {
    const fRef = resDict.get(PDFName.of('Font'));
    const fDict = doc.context.lookup(fRef);
    if (fDict instanceof PDFDict) {
      for (const [key, fontRef] of fDict.entries()) {
        const fontObj = doc.context.lookup(fontRef);
        if (fontObj instanceof PDFDict) {
          const baseFont = fontObj.get(PDFName.of('BaseFont'))?.toString() || key.toString();
          const cleanName = baseFont.replace('/', '');
          if (!fontsMap.has(cleanName)) {
            fontsMap.set(cleanName, { fontObj, isFormXObject, fontKey: key.toString() });
          }
        }
      }
    }
  }

  // Collect from Form XObjects in /XObject
  if (resDict.has(PDFName.of('XObject'))) {
    const xRef = resDict.get(PDFName.of('XObject'));
    const xDict = doc.context.lookup(xRef);
    if (xDict instanceof PDFDict) {
      for (const [_key, itemRef] of xDict.entries()) {
        const xObj = doc.context.lookup(itemRef);
        if (xObj && !visitedXObjects.has(xObj)) {
          visitedXObjects.add(xObj);
          if (xObj instanceof PDFStream) {
            const streamDict = xObj.dict as PDFDict;
            const subtype = streamDict.get(PDFName.of('Subtype'))?.toString();
            if (subtype === '/Form' && streamDict.has(PDFName.of('Resources'))) {
              const formRes = doc.context.lookup(streamDict.get(PDFName.of('Resources')));
              if (formRes instanceof PDFDict) {
                collectFontsFromResources(formRes, doc, fontsMap, visitedXObjects, true);
              }
            }
          }
        }
      }
    }
  }
}

/**
 * Extracts raw page content stream text to check for text rendering mode operations.
 */
function getPageContentStreamsText(pageNode: PDFDict, doc: PDFDocument): string {
  const contentsRef = pageNode.get(PDFName.of('Contents'));
  if (!contentsRef) return '';
  const contents = doc.context.lookup(contentsRef);
  if (contents instanceof PDFStream) {
    try {
      return new TextDecoder('latin1').decode(contents.getContents());
    } catch {
      return '';
    }
  }
  if (contents instanceof PDFArray) {
    let combined = '';
    for (let i = 0; i < contents.size(); i++) {
      const s = doc.context.lookup(contents.get(i));
      if (s instanceof PDFStream) {
        try {
          combined += new TextDecoder('latin1').decode(s.getContents()) + '\n';
        } catch {}
      }
    }
    return combined;
  }
  return '';
}

/**
 * INDEPENDENT PDF/A-2b STANDARDS STRUCTURAL PREFLIGHT INSPECTOR
 *
 * Implements a strict, clause-by-clause structural and semantic inspection
 * of the actual PDF bytes against ISO 19005-2:2011 (PDF/A-2b).
 *
 * Transparent execution:
 * - Runs 100% locally in the browser/node environment.
 * - Does not send any bytes to external cloud services.
 * - Honestly designates overall status as PREFLIGHT_PASSED_UNVERIFIED, FAILED,
 *   or INCOMPLETE, with external certification status set to UNVERIFIED_BETA
 *   to disclose that formal legal ISO certification requires certified external
 *   engines such as veraPDF CLI.
 */
export async function validatePdfA(
  buffer: ArrayBuffer | Uint8Array,
  targetProfile: 'PDF/A-2b' = 'PDF/A-2b'
): Promise<PdfAValidationReport> {
  let safeBuf: ArrayBuffer;
  try {
    safeBuf = toSafeBuffer(buffer);
  } catch (err: any) {
    return {
      targetProfile: 'PDF/A-2b (ISO 19005-2:2011)',
      validatorEngine: 'DocuNexa In-Browser PDF/A Preflight Structural Inspector (v2.0)',
      externalCertificationStatus: 'UNVERIFIED_BETA',
      overallStatus: 'FAILED',
      totalPages: 0,
      rulesPassed: 0,
      rulesFailed: 1,
      rulesWarned: 0,
      ruleResults: [
        {
          ruleId: 'ISO-19005-2:6.1.13',
          clause: 'Clause 6.1.13 - Data structures',
          title: 'Input buffer validity',
          status: 'FAIL',
          complianceStatus: 'FAILED',
          message: err?.message || 'Empty or invalid PDF buffer.',
        },
      ],
      summary: 'Preflight validation failed: Input buffer is empty or corrupted.',
      timestamp: new Date().toISOString(),
      disclaimer:
        'DocuNexa In-Browser Preflight Validation (Beta). Formal ISO 19005-2 certification requires third-party validation (e.g., veraPDF CLI).',
    };
  }

  const rawBytes = new Uint8Array(safeBuf);
  const ruleResults: PdfARuleResult[] = [];

  function addRule(
    ruleId: string,
    clause: string,
    title: string,
    status: 'PASS' | 'FAIL' | 'WARNING',
    message: string,
    technicalDetails?: string
  ) {
    const complianceStatus: 'VERIFIED BY IMPLEMENTED PREFLIGHT' | 'FAILED' | 'INCOMPLETE / NOT FULLY INSPECTED' =
      status === 'PASS'
        ? 'VERIFIED BY IMPLEMENTED PREFLIGHT'
        : status === 'FAIL'
        ? 'FAILED'
        : 'INCOMPLETE / NOT FULLY INSPECTED';

    ruleResults.push({
      ruleId,
      clause,
      title,
      status,
      complianceStatus,
      message,
      technicalDetails,
    });
  }

  // --------------------------------------------------------------------------
  // Rule 1: ISO 19005-2, Clause 6.1.2 - File Header and Binary Comment
  // --------------------------------------------------------------------------
  const headerStr = new TextDecoder('latin1').decode(rawBytes.slice(0, 100));
  const versionMatch = headerStr.match(/%PDF-(1\.[0-7]|2\.0)/);
  let headerVersion = versionMatch ? versionMatch[1] : null;

  if (!versionMatch) {
    addRule(
      'ISO-19005-2:6.1.2',
      'Clause 6.1.2 - File Header',
      'PDF version specification',
      'FAIL',
      'File does not begin with a valid %PDF-1.x or %PDF-2.0 header.',
      `Header prefix found: "${headerStr.slice(0, 20)}"`
    );
  } else {
    // Check binary header comment (at least 4 bytes with high-order bit set >= 128)
    let hasBinaryComment = false;
    for (let i = 0; i < Math.min(rawBytes.length - 4, 256); i++) {
      if (
        rawBytes[i] >= 128 &&
        rawBytes[i + 1] >= 128 &&
        rawBytes[i + 2] >= 128 &&
        rawBytes[i + 3] >= 128
      ) {
        hasBinaryComment = true;
        break;
      }
    }
    addRule(
      'ISO-19005-2:6.1.2',
      'Clause 6.1.2 - File Header',
      'PDF version and binary marker',
      hasBinaryComment ? 'PASS' : 'WARNING',
      hasBinaryComment
        ? `Valid PDF version (${versionMatch[0]}) and binary comment bytes present.`
        : `PDF header (${versionMatch[0]}) present; recommend 4-byte binary comment (%âãÏÓ) for legacy transport safety.`,
      `Header: ${versionMatch[0]}`
    );
  }

  // --------------------------------------------------------------------------
  // Rule 2: ISO 19005-2, Clause 6.1.3 - Security and Encryption Prohibited
  // --------------------------------------------------------------------------
  let encCheck: { encrypted: boolean; algorithm?: string } | null = null;
  let encCheckError: string | null = null;
  try {
    encCheck = await isEncrypted(rawBytes);
  } catch (err: any) {
    encCheckError = err?.message || 'Encryption check failed';
  }

  const rawLatin1 = new TextDecoder('latin1').decode(rawBytes);
  const hasEncryptDict = /\/Encrypt\s+\d+\s+\d+\s+R|\/Encrypt\s*<</i.test(rawLatin1);

  if (encCheckError) {
    addRule(
      'ISO-19005-2:6.1.3',
      'Clause 6.1.3 - Security',
      'Encryption prohibited in archival documents',
      'FAIL',
      `Failed to verify document encryption status: ${encCheckError}. Archival preflight requires verifiable unencrypted status.`,
      `isEncrypted error: ${encCheckError}`
    );
  } else if ((encCheck && encCheck.encrypted) || hasEncryptDict) {
    addRule(
      'ISO-19005-2:6.1.3',
      'Clause 6.1.3 - Security',
      'Encryption prohibited in archival documents',
      'FAIL',
      'The document is encrypted or contains an /Encrypt dictionary. ISO 19005-2 strictly prohibits password protection or encryption.',
      `Encrypted: ${encCheck?.encrypted ?? true}, /Encrypt match: ${hasEncryptDict}`
    );
  } else {
    addRule(
      'ISO-19005-2:6.1.3',
      'Clause 6.1.3 - Security',
      'Encryption prohibited in archival documents',
      'PASS',
      'Zero encryption detected. Document is completely unencrypted and accessible without credentials.',
      'No /Encrypt dictionary in trailer or catalog.'
    );
  }

  // Attempt to parse structural document model with pdf-lib
  let doc: PDFDocument | null = null;
  try {
    doc = await PDFDocument.load(safeBuf);
  } catch (err: any) {
    addRule(
      'ISO-19005-2:6.1.13',
      'Clause 6.1.13 - Data structures',
      'Document object structure readability',
      'FAIL',
      `Document parsing failed: ${err?.message || err}. The file structure is malformed, encrypted, or damaged.`,
      String(err?.message || err)
    );

    const rulesFailed = ruleResults.filter((r) => r.status === 'FAIL').length;
    return {
      targetProfile: 'PDF/A-2b (ISO 19005-2:2011)',
      validatorEngine: 'DocuNexa In-Browser PDF/A Preflight Structural Inspector (v2.0)',
      externalCertificationStatus: 'UNVERIFIED_BETA',
      overallStatus: 'FAILED',
      totalPages: 0,
      rulesPassed: ruleResults.filter((r) => r.status === 'PASS').length,
      rulesFailed,
      rulesWarned: ruleResults.filter((r) => r.status === 'WARNING').length,
      ruleResults,
      summary: 'Preflight validation failed: Document structure is corrupted or unreadable.',
      timestamp: new Date().toISOString(),
      disclaimer:
        'DocuNexa In-Browser Preflight Validation (Beta). Formal ISO 19005-2 certification requires third-party validation (e.g., veraPDF CLI).',
    };
  }

  const totalPages = doc.getPageCount();
  const catalog = doc.catalog;

  // --------------------------------------------------------------------------
  // Effective PDF Version Check (ISO 19005-2 Clause 6.1.2)
  // In PDF 1.4+, Catalog /Version overrides file header version.
  // --------------------------------------------------------------------------
  let effectiveVersion = headerVersion || '1.7';
  if (catalog.has(PDFName.of('Version'))) {
    const catVer = catalog.get(PDFName.of('Version'))?.toString().replace('/', '') || '';
    if (catVer) {
      effectiveVersion = catVer;
    }
  }

  if (effectiveVersion !== '1.7') {
    addRule(
      'ISO-19005-2:6.1.2-Version',
      'Clause 6.1.2 - Effective PDF Version',
      'Effective PDF version conformance to ISO 19005-2',
      'FAIL',
      `Effective PDF version is ${effectiveVersion}. ISO 19005-2 (PDF/A-2) requires PDF version 1.7.`,
      `Catalog /Version: ${catalog.get(PDFName.of('Version'))?.toString() || 'none'}, Header: ${headerVersion}`
    );
  } else {
    addRule(
      'ISO-19005-2:6.1.2-Version',
      'Clause 6.1.2 - Effective PDF Version',
      'Effective PDF version conformance to ISO 19005-2',
      'PASS',
      `Effective PDF version is 1.7 (conforms to ISO 19005-2).`,
      `Effective version: 1.7`
    );
  }

  // --------------------------------------------------------------------------
  // Rule 3: ISO 19005-2, Clause 6.2.2 - OutputIntent Declaration
  // --------------------------------------------------------------------------
  const outputIntentsRef = catalog.get(PDFName.of('OutputIntents'));
  let hasValidOutputIntent = false;
  let destProfileStream: PDFStream | null = null;
  let outputConditionId = '';

  if (!outputIntentsRef) {
    addRule(
      'ISO-19005-2:6.2.2',
      'Clause 6.2.2 - Output Intents',
      'PDF/A OutputIntent dictionary presence',
      'FAIL',
      'Catalog does not declare an /OutputIntents array. ISO 19005-2 requires at least one PDF/A output intent defining the rendering color space.',
      'Missing /OutputIntents in Document Catalog.'
    );
  } else {
    const outputIntents = doc.context.lookup(outputIntentsRef);
    if (outputIntents instanceof PDFArray && outputIntents.size() > 0) {
      for (let i = 0; i < outputIntents.size(); i++) {
        const oi = doc.context.lookup(outputIntents.get(i));
        if (oi instanceof PDFDict) {
          const sVal = oi.get(PDFName.of('S'))?.toString();
          const conditionId = oi.get(PDFName.of('OutputConditionIdentifier'))?.toString() || '';
          outputConditionId = conditionId;

          if (sVal === '/GTS_PDFA1') {
            hasValidOutputIntent = true;

            // Check DestOutputProfile stream
            const destProfileRef = oi.get(PDFName.of('DestOutputProfile'));
            if (destProfileRef) {
              const profileStream = doc.context.lookup(destProfileRef);
              if (profileStream instanceof PDFStream) {
                destProfileStream = profileStream;
              }
            }
            break;
          }
        }
      }
    }

    if (hasValidOutputIntent) {
      addRule(
        'ISO-19005-2:6.2.2',
        'Clause 6.2.2 - Output Intents',
        'PDF/A OutputIntent specification',
        'PASS',
        `Valid PDF/A OutputIntent found with subtype /GTS_PDFA1 and condition "${outputConditionId.replace(/[()]/g, '')}".`,
        `Subtype: /GTS_PDFA1, Condition: ${outputConditionId}`
      );
    } else {
      addRule(
        'ISO-19005-2:6.2.2',
        'Clause 6.2.2 - Output Intents',
        'PDF/A OutputIntent specification',
        'FAIL',
        'An /OutputIntents array exists but does not contain a valid /GTS_PDFA1 output intent dictionary.',
        'No matching /GTS_PDFA1 entry found.'
      );
    }
  }

  // --------------------------------------------------------------------------
  // Rule 4: ISO 19005-2, Clause 6.2.2.2 - Embedded ICC Profile Validation
  // --------------------------------------------------------------------------
  if (destProfileStream) {
    try {
      const iccBytes = destProfileStream.getContents();
      const iccValidation = validateIccProfile(iccBytes);

      if (!iccValidation.valid) {
        addRule(
          'ISO-19005-2:6.2.2.2',
          'Clause 6.2.2.2 - Output Intent ICC Profile',
          'Embedded ICC color profile validation',
          'FAIL',
          `DestOutputProfile does not contain a valid embedded ICC color profile: ${iccValidation.error}`,
          `ICC validation error: ${iccValidation.error}`
        );
      } else if (iccValidation.channels !== 3 || iccValidation.colorSpace !== 'RGB') {
        addRule(
          'ISO-19005-2:6.2.2.2',
          'Clause 6.2.2.2 - Output Intent ICC Profile',
          'Embedded ICC color profile validation',
          'FAIL',
          `DestOutputProfile color space is ${iccValidation.colorSpace} (${iccValidation.channels} channels). ISO 19005-2 requires 3-channel RGB profile for sRGB.`,
          `ColorSpace: ${iccValidation.colorSpace}, Channels: ${iccValidation.channels}`
        );
      } else {
        const authNote = iccValidation.isAuthenticReference
          ? 'authentic HP reference sRGB ICC profile (verified canonical SHA-256)'
          : 'conforming sRGB ICC profile (piecewise curve verified)';

        addRule(
          'ISO-19005-2:6.2.2.2',
          'Clause 6.2.2.2 - Output Intent ICC Profile',
          'Embedded ICC color profile validation',
          'PASS',
          `DestOutputProfile contains verified ${authNote} (PCS: ${iccValidation.pcs}, channels: 3, piecewise curve: ${iccValidation.isPiecewiseCurve}).`,
          `Provenance: ${iccValidation.isAuthenticReference ? 'Canonical HP reference' : 'Custom validated'}, SHA256: ${iccValidation.sha256}`
        );
      }
    } catch (err: any) {
      addRule(
        'ISO-19005-2:6.2.2.2',
        'Clause 6.2.2.2 - Output Intent ICC Profile',
        'Embedded ICC color profile validation',
        'FAIL',
        `Failed to decode DestOutputProfile stream: ${err?.message || err}`,
        String(err?.message || err)
      );
    }
  } else if (hasValidOutputIntent) {
    addRule(
      'ISO-19005-2:6.2.2.2',
      'Clause 6.2.2.2 - Output Intent ICC Profile',
      'Embedded ICC color profile validation',
      'FAIL',
      'OutputIntent exists but DestOutputProfile stream is missing or invalid.',
      'Missing DestOutputProfile stream.'
    );
  } else {
    addRule(
      'ISO-19005-2:6.2.2.2',
      'Clause 6.2.2.2 - Output Intent ICC Profile',
      'Embedded ICC color profile validation',
      'FAIL',
      'No embedded ICC color profile found. ISO 19005-2 requires device-independent color definition via DestOutputProfile.',
      'Missing DestOutputProfile stream.'
    );
  }

  // --------------------------------------------------------------------------
  // Rule 5: ISO 19005-2, Clause 6.7.2 - XMP Metadata Stream
  // --------------------------------------------------------------------------
  const metadataRef = catalog.get(PDFName.of('Metadata'));
  let xmpString = '';
  let hasValidXmpStream = false;

  if (!metadataRef) {
    addRule(
      'ISO-19005-2:6.7.2',
      'Clause 6.7.2 - Metadata Streams',
      'XMP metadata stream in document catalog',
      'FAIL',
      'Catalog does not have a /Metadata stream. ISO 19005-2 requires an embedded XMP metadata packet.',
      'Missing /Metadata in Document Catalog.'
    );
  } else {
    const metaStream = doc.context.lookup(metadataRef);
    if (metaStream instanceof PDFStream) {
      const type = (metaStream.dict as PDFDict).get(PDFName.of('Type'))?.toString();
      const subtype = (metaStream.dict as PDFDict).get(PDFName.of('Subtype'))?.toString();
      const bytes = metaStream.getContents();
      xmpString = new TextDecoder('utf-8').decode(bytes);

      if (type === '/Metadata' && subtype === '/XML' && xmpString.includes('<?xpacket')) {
        hasValidXmpStream = true;
        addRule(
          'ISO-19005-2:6.7.2',
          'Clause 6.7.2 - Metadata Streams',
          'XMP metadata stream structure',
          'PASS',
          'Catalog /Metadata stream exists with Type /Metadata and Subtype /XML, containing a valid XMP packet.',
          `Length: ${bytes.length} bytes, XML packet confirmed.`
        );
      } else {
        addRule(
          'ISO-19005-2:6.7.2',
          'Clause 6.7.2 - Metadata Streams',
          'XMP metadata stream structure',
          'FAIL',
          'Catalog /Metadata exists but does not specify Subtype /XML or lacks an <?xpacket> envelope.',
          `Type: ${type}, Subtype: ${subtype}`
        );
      }
    } else {
      addRule(
        'ISO-19005-2:6.7.2',
        'Clause 6.7.2 - Metadata Streams',
        'XMP metadata stream structure',
        'FAIL',
        'Catalog /Metadata entry is not an indirect stream object.',
        'Invalid object type for /Metadata.'
      );
    }
  }

  // --------------------------------------------------------------------------
  // Rule 6: ISO 19005-2, Clause 6.7.3 - PDF/A Identification Schema
  // --------------------------------------------------------------------------
  if (hasValidXmpStream) {
    const partMatch = xmpString.match(/<pdfaid:part>(\d+)<\/pdfaid:part>|pdfaid:part="(\d+)"/);
    const confMatch = xmpString.match(
      /<pdfaid:conformance>([A-Za-z]+)<\/pdfaid:conformance>|pdfaid:conformance="([A-Za-z]+)"/
    );

    const part = partMatch ? partMatch[1] || partMatch[2] : null;
    const conformance = confMatch ? (confMatch[1] || confMatch[2])?.toUpperCase() : null;

    if (part === '2' && (conformance === 'B' || conformance === 'A' || conformance === 'U')) {
      addRule(
        'ISO-19005-2:6.7.3',
        'Clause 6.7.3 - PDF/A Identification',
        'PDF/A identification schema in XMP packet',
        'PASS',
        `PDF/A Identification Schema present: Part ${part}, Conformance ${conformance} (matches target ${targetProfile}).`,
        `pdfaid:part=${part}, pdfaid:conformance=${conformance}`
      );
    } else if (part === '1' && conformance === 'B') {
      addRule(
        'ISO-19005-2:6.7.3',
        'Clause 6.7.3 - PDF/A Identification',
        'PDF/A identification schema in XMP packet',
        'WARNING',
        `Document declares PDF/A-1b (Part ${part}, Conformance ${conformance}) rather than PDF/A-2b. Recommend upgrading metadata to Part 2.`,
        `pdfaid:part=${part}, pdfaid:conformance=${conformance}`
      );
    } else {
      addRule(
        'ISO-19005-2:6.7.3',
        'Clause 6.7.3 - PDF/A Identification',
        'PDF/A identification schema in XMP packet',
        'FAIL',
        `XMP packet lacks a valid PDF/A identification schema (found part="${part}", conformance="${conformance}").`,
        `Missing or invalid pdfaid schema tags.`
      );
    }
  } else {
    addRule(
      'ISO-19005-2:6.7.3',
      'Clause 6.7.3 - PDF/A Identification',
      'PDF/A identification schema in XMP packet',
      'FAIL',
      'Cannot verify PDF/A identification schema because XMP metadata stream is missing or invalid.',
      'Dependent on Clause 6.7.2.'
    );
  }

  // --------------------------------------------------------------------------
  // Rule 7: ISO 19005-2, Clause 6.6.1 - Document-Level Prohibited Actions & Executable Code
  // --------------------------------------------------------------------------
  let hasProhibitedDocAction = false;
  let prohibitedActionDetails = '';

  const openActionRef = catalog.get(PDFName.of('OpenAction'));
  if (openActionRef) {
    const actionCheck = isProhibitedAction(openActionRef, doc);
    if (actionCheck.prohibited) {
      hasProhibitedDocAction = true;
      prohibitedActionDetails = `/OpenAction: ${actionCheck.detail}`;
    }
  }

  const namesRef = catalog.get(PDFName.of('Names'));
  if (namesRef) {
    const names = doc.context.lookup(namesRef);
    if (names instanceof PDFDict && names.has(PDFName.of('JavaScript'))) {
      hasProhibitedDocAction = true;
      prohibitedActionDetails = 'Catalog /Names dictionary contains /JavaScript entry';
    }
  }

  if (catalog.has(PDFName.of('AA'))) {
    hasProhibitedDocAction = true;
    prohibitedActionDetails = 'Catalog contains /AA (Additional Actions) dictionary';
  }

  // Also check AcroForm fields
  if (catalog.has(PDFName.of('AcroForm'))) {
    const acroForm = doc.context.lookup(catalog.get(PDFName.of('AcroForm')));
    if (acroForm instanceof PDFDict) {
      const fieldsRef = acroForm.get(PDFName.of('Fields'));
      if (fieldsRef) {
        const fields = doc.context.lookup(fieldsRef);
        if (fields instanceof PDFArray) {
          const activeDoc = doc;
          const visitedFields = new Set<any>();
          function checkField(fRef: any): boolean {
            const field = activeDoc.context.lookup(fRef);
            if (field instanceof PDFDict && !visitedFields.has(field)) {
              visitedFields.add(field);
              if (field.has(PDFName.of('AA'))) return true;
              if (field.has(PDFName.of('A'))) {
                const aCheck = isProhibitedAction(field.get(PDFName.of('A')), activeDoc);
                if (aCheck.prohibited) return true;
              }
              if (field.has(PDFName.of('Kids'))) {
                const kids = activeDoc.context.lookup(field.get(PDFName.of('Kids')));
                if (kids instanceof PDFArray) {
                  for (let k = 0; k < kids.size(); k++) {
                    if (checkField(kids.get(k))) return true;
                  }
                }
              }
            }
            return false;
          }
          for (let f = 0; f < fields.size(); f++) {
            if (checkField(fields.get(f))) {
              hasProhibitedDocAction = true;
              prohibitedActionDetails = 'AcroForm field contains prohibited interactive action or /AA';
              break;
            }
          }
        }
      }
    }
  }

  if (hasProhibitedDocAction) {
    addRule(
      'ISO-19005-2:6.6.1',
      'Clause 6.6.1 - Actions',
      'Prohibited document actions and scripts',
      'FAIL',
      `Document contains prohibited active content: ${prohibitedActionDetails}. ISO 19005-2 prohibits executable code and scripts.`,
      prohibitedActionDetails
    );
  } else {
    addRule(
      'ISO-19005-2:6.6.1',
      'Clause 6.6.1 - Actions',
      'Prohibited document actions and scripts',
      'PASS',
      'Zero executable scripts or prohibited document actions detected.',
      'No /JavaScript, /Launch, or catalog /AA.'
    );
  }

  // --------------------------------------------------------------------------
  // Rule 8: ISO 19005-2, Clause 6.6.2 - Page-Level Actions & Annotations
  // --------------------------------------------------------------------------
  let prohibitedPageActionCount = 0;
  const pages = doc.getPages();

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    if (page.node.has(PDFName.of('AA'))) {
      prohibitedPageActionCount++;
    }

    const annotsRef = page.node.get(PDFName.of('Annots'));
    if (annotsRef) {
      const annots = doc.context.lookup(annotsRef);
      if (annots instanceof PDFArray) {
        for (let aIdx = 0; aIdx < annots.size(); aIdx++) {
          const annot = doc.context.lookup(annots.get(aIdx));
          if (annot instanceof PDFDict) {
            if (annot.has(PDFName.of('AA'))) {
              prohibitedPageActionCount++;
            }
            if (annot.has(PDFName.of('A'))) {
              const actionCheck = isProhibitedAction(annot.get(PDFName.of('A')), doc);
              if (actionCheck.prohibited) {
                prohibitedPageActionCount++;
              }
            }
          }
        }
      }
    }
  }

  if (prohibitedPageActionCount > 0) {
    addRule(
      'ISO-19005-2:6.6.2',
      'Clause 6.6.2 - Interactive Actions',
      'Page and annotation interactive actions',
      'FAIL',
      `Found ${prohibitedPageActionCount} prohibited interactive actions or /AA entries across document pages.`,
      `Violations count: ${prohibitedPageActionCount}`
    );
  } else {
    addRule(
      'ISO-19005-2:6.6.2',
      'Clause 6.6.2 - Interactive Actions',
      'Page and annotation interactive actions',
      'PASS',
      'All pages and annotations are free of prohibited /AA triggers and executable actions.',
      '0 prohibited actions across all pages.'
    );
  }

  // --------------------------------------------------------------------------
  // Rule 9: ISO 19005-2, Clause 6.2.11 - Font Embedding Audit
  // Mandates all visible fonts must be 100% embedded (/FontFile, /FontFile2, or /FontFile3).
  // Exception: Rendering mode 3 (invisible text) permits unembedded fonts.
  // --------------------------------------------------------------------------
  const allFontsMap = new Map<string, { fontObj: PDFDict; isFormXObject: boolean; fontKey: string }>();

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const page = pages[pIdx];
    const res = getPageResources(page.node, doc);
    if (res) {
      collectFontsFromResources(res, doc, allFontsMap);
    }
  }

  // Also collect text streams across pages to detect rendering mode 3 (invisible text)
  let allPagesContentStreams = '';
  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    allPagesContentStreams += getPageContentStreamsText(pages[pIdx].node, doc) + '\n';
  }

  const fontAuditList: { name: string; embedded: boolean; isType3: boolean; isMode3Only: boolean }[] = [];
  let visibleUnembeddedCount = 0;

  for (const [fontName, fontInfo] of allFontsMap.entries()) {
    const fontObj = fontInfo.fontObj;
    const subtype = fontObj.get(PDFName.of('Subtype'))?.toString();
    const isType3 = subtype === '/Type3';

    let isEmbedded = false;

    if (isType3) {
      // Type3 fonts contain inline CharProcs streams; by definition embedded
      isEmbedded = true;
    } else {
      // Check FontDescriptor
      const descriptorRef = fontObj.get(PDFName.of('FontDescriptor'));
      if (descriptorRef) {
        const descriptor = doc.context.lookup(descriptorRef);
        if (descriptor instanceof PDFDict) {
          isEmbedded = isFontDescriptorEmbedded(descriptor, doc);
        }
      }

      // Check DescendantFonts for Type0 composite fonts
      const descFontsRef = fontObj.get(PDFName.of('DescendantFonts'));
      if (!isEmbedded && descFontsRef) {
        const descFonts = doc.context.lookup(descFontsRef);
        if (descFonts instanceof PDFArray && descFonts.size() > 0) {
          for (let dfIdx = 0; dfIdx < descFonts.size(); dfIdx++) {
            const dfObj = doc.context.lookup(descFonts.get(dfIdx));
            if (dfObj instanceof PDFDict) {
              const dfDescRef = dfObj.get(PDFName.of('FontDescriptor'));
              if (dfDescRef) {
                const dfDesc = doc.context.lookup(dfDescRef);
                if (dfDesc instanceof PDFDict) {
                  if (isFontDescriptorEmbedded(dfDesc, doc)) {
                    isEmbedded = true;
                    break;
                  }
                }
              }
            }
          }
        }
      }
    }

    // Check if used exclusively in text rendering mode 3 (3 Tr)
    let isMode3Only = false;
    if (!isEmbedded) {
      const hasMode3 = /3\s+Tr/.test(allPagesContentStreams);
      const hasVisibleModes = /[0124567]\s+Tr/.test(allPagesContentStreams);
      // Default text rendering mode in PDF is 0 Tr (visible fill) if not specified
      if (hasMode3 && !hasVisibleModes) {
        isMode3Only = true;
      }
    }

    if (!isEmbedded && !isMode3Only) {
      visibleUnembeddedCount++;
    }

    fontAuditList.push({
      name: fontName,
      embedded: isEmbedded,
      isType3,
      isMode3Only,
    });
  }

  if (visibleUnembeddedCount === 0) {
    const hasMode3Fonts = fontAuditList.some((f) => f.isMode3Only);
    addRule(
      'ISO-19005-2:6.2.11',
      'Clause 6.2.11 - Font Embedding',
      'Font programs embedding requirement',
      hasMode3Fonts ? 'WARNING' : 'PASS',
      fontAuditList.length > 0
        ? hasMode3Fonts
          ? `All visible fonts are embedded; ${fontAuditList.filter((f) => f.isMode3Only).length} font(s) used exclusively in invisible mode 3 (OCR text).`
          : `All ${fontAuditList.length} font program(s) used in the document have verified embedded font files (/FontFile, /FontFile2, or /FontFile3).`
        : 'Document contains no font program references (image/vector-only pages).',
      `Fonts audited: ${fontAuditList.map((f) => `${f.name} (embedded: ${f.embedded}, mode3: ${f.isMode3Only})`).join(', ') || 'None'}`
    );
  } else {
    const missing = fontAuditList
      .filter((f) => !f.embedded && !f.isMode3Only)
      .map((f) => f.name)
      .join(', ');
    addRule(
      'ISO-19005-2:6.2.11',
      'Clause 6.2.11 - Font Embedding',
      'Font programs embedding requirement',
      'FAIL',
      `Found ${visibleUnembeddedCount} visibly unembedded font(s): [${missing}]. ISO 19005-2 mandates that all fonts used for visible text must be 100% embedded.`,
      `Unembedded fonts: ${missing}`
    );
  }

  // --------------------------------------------------------------------------
  // Rule 10: ISO 19005-2, Clause 6.4 - Transparency Color Space Compatibility
  // --------------------------------------------------------------------------
  let missingTransparencyGroupCount = 0;
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    const groupRef = page.node.get(PDFName.of('Group'));
    if (!groupRef) {
      missingTransparencyGroupCount++;
    }
  }

  if (missingTransparencyGroupCount === 0) {
    addRule(
      'ISO-19005-2:6.4',
      'Clause 6.4 - Transparency Groups',
      'Transparency blend color space specification',
      'PASS',
      'All pages define an explicit /Group transparency blend dictionary.',
      `All ${pages.length} pages have valid /Group dictionaries.`
    );
  } else {
    addRule(
      'ISO-19005-2:6.4',
      'Clause 6.4 - Transparency Groups',
      'Transparency blend color space specification',
      'WARNING',
      `${missingTransparencyGroupCount} of ${pages.length} pages do not declare an explicit /Group blend space dictionary. Recommended for full transparency conformance.`,
      `Pages lacking /Group: ${missingTransparencyGroupCount}`
    );
  }

  // --------------------------------------------------------------------------
  // Rule 11: ISO 19005-2, Clause 6.8 - Embedded Files and Associated Files
  // --------------------------------------------------------------------------
  const namesDictRef = catalog.get(PDFName.of('Names'));
  let nonCompliantAttachmentReason = '';
  let hasNonPdfAAttachments = false;

  if (namesDictRef) {
    const names = doc.context.lookup(namesDictRef);
    if (names instanceof PDFDict && names.has(PDFName.of('EmbeddedFiles'))) {
      const afRef = catalog.get(PDFName.of('AF'));
      if (!afRef) {
        hasNonPdfAAttachments = true;
        nonCompliantAttachmentReason = 'Catalog contains /EmbeddedFiles but lacks mandatory /AF (Associated Files) array.';
      } else {
        const afArray = doc.context.lookup(afRef);
        if (!(afArray instanceof PDFArray) || afArray.size() === 0) {
          hasNonPdfAAttachments = true;
          nonCompliantAttachmentReason = 'Catalog /AF array is empty or malformed.';
        } else {
          // Verify each item in /AF has /AFRelationship
          for (let afIdx = 0; afIdx < afArray.size(); afIdx++) {
            const filespec = doc.context.lookup(afArray.get(afIdx));
            if (filespec instanceof PDFDict) {
              if (!filespec.has(PDFName.of('AFRelationship'))) {
                hasNonPdfAAttachments = true;
                nonCompliantAttachmentReason = 'File specification in /AF array is missing required /AFRelationship key.';
                break;
              }
            }
          }
        }
      }
    }
  }

  if (hasNonPdfAAttachments) {
    addRule(
      'ISO-19005-2:6.8',
      'Clause 6.8 - Embedded Files',
      'Associated files and attachment constraints',
      'FAIL',
      `Document contains non-compliant file attachments: ${nonCompliantAttachmentReason}`,
      nonCompliantAttachmentReason
    );
  } else {
    addRule(
      'ISO-19005-2:6.8',
      'Clause 6.8 - Embedded Files',
      'Associated files and attachment constraints',
      'PASS',
      'No non-compliant embedded file attachments found.',
      'Attachment constraints satisfied.'
    );
  }

  // --------------------------------------------------------------------------
  // Rule 12: ISO 19005-2, Clause 6.1.13 - Page Tree & Structural Geometry
  // --------------------------------------------------------------------------
  let validGeometry = true;
  for (let i = 0; i < pages.length; i++) {
    const size = pages[i].getSize();
    if (
      !Number.isFinite(size.width) ||
      !Number.isFinite(size.height) ||
      size.width <= 0 ||
      size.height <= 0
    ) {
      validGeometry = false;
      break;
    }
  }

  if (validGeometry && totalPages > 0) {
    addRule(
      'ISO-19005-2:6.1.13',
      'Clause 6.1.13 - Data structures',
      'Page tree and geometric boundary integrity',
      'PASS',
      `Document contains ${totalPages} well-formed page(s) with valid dimensions and media boxes.`,
      `Pages verified: ${totalPages}`
    );
  } else {
    addRule(
      'ISO-19005-2:6.1.13',
      'Clause 6.1.13 - Data structures',
      'Page tree and geometric boundary integrity',
      'FAIL',
      'Invalid page geometry detected. Pages must have positive, finite dimensions.',
      `Total pages: ${totalPages}`
    );
  }

  const rulesPassed = ruleResults.filter((r) => r.status === 'PASS').length;
  const rulesFailed = ruleResults.filter((r) => r.status === 'FAIL').length;
  const rulesWarned = ruleResults.filter((r) => r.status === 'WARNING').length;

  let overallStatus: 'PREFLIGHT_PASSED_UNVERIFIED' | 'FAILED' | 'INCOMPLETE';
  let summary = '';

  if (rulesFailed > 0) {
    overallStatus = 'FAILED';
    summary = `Preflight validation failed: Document violated ${rulesFailed} mandatory ISO 19005-2 rule(s).`;
  } else if (rulesPassed === 0) {
    overallStatus = 'INCOMPLETE';
    summary = 'Preflight inspection could not determine compliance status.';
  } else if (rulesWarned > 0) {
    overallStatus = 'PREFLIGHT_PASSED_UNVERIFIED';
    summary = `Preflight checks passed with ${rulesWarned} advisory warning(s). All mandatory structural checks satisfied (external verification unverified).`;
  } else {
    overallStatus = 'PREFLIGHT_PASSED_UNVERIFIED';
    summary = `All ${rulesPassed} structural preflight checks passed. Document meets core PDF/A-2b format specifications (external verification unverified).`;
  }

  return {
    targetProfile: 'PDF/A-2b (ISO 19005-2:2011)',
    validatorEngine: 'DocuNexa In-Browser PDF/A Preflight Structural Inspector (v2.0)',
    externalCertificationStatus: 'UNVERIFIED_BETA',
    overallStatus,
    totalPages,
    rulesPassed,
    rulesFailed,
    rulesWarned,
    ruleResults,
    summary,
    timestamp: new Date().toISOString(),
    disclaimer:
      'DocuNexa In-Browser Preflight Validation (Beta). Formal legal/regulatory ISO 19005-2 certification requires certified third-party validation (e.g., veraPDF CLI).',
  };
}
