import { PDFDocument, PDFName, PDFString, PDFArray, PDFDict } from 'pdf-lib';
import { isEncrypted } from '@pdfsmaller/pdf-decrypt';
import { getSRGBIccProfileBytes } from './srgbIccProfile';
import { validatePdfA, PdfAValidationReport } from './pdfaValidator';
import { sanitizeBaseName } from '../downloadContract';

export interface PdfAOptions {
  profile?: 'PDF/A-2b';
  baseName?: string;
  stripProhibitedContent?: boolean;
  embedOutputIntent?: boolean;
  onProgress?: (current: number, total: number, message: string) => void;
  signal?: AbortSignal;
}

export interface PdfAConversionResult {
  filename: string;
  bytes: Uint8Array;
  validationReport: PdfAValidationReport;
  preflightPassed: boolean;
  summary: string;
}

/**
 * Ensures non-detached ArrayBuffer copy and strips non-PDF preamble bytes if present.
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

function escapeXml(unsafe: string): string {
  return unsafe
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Non-destructively sanitizes prohibited executable actions, including recursive /Next action chains.
 * Clears prohibited action payloads in-place without deleting indirect object references from doc.context,
 * thereby preventing dangling references when actions are shared across multiple annotations.
 */
function sanitizeAction(actionRefOrDict: any, doc: PDFDocument, visited = new Set<any>()): boolean {
  if (!actionRefOrDict) return false;
  const action = doc.context.lookup(actionRefOrDict);
  if (!(action instanceof PDFDict)) return false;
  if (visited.has(action)) return false;
  visited.add(action);

  let modified = false;
  const s = action.get(PDFName.of('S'))?.toString();
  if (
    s === '/JavaScript' ||
    s === '/Launch' ||
    s === '/Sound' ||
    s === '/Movie' ||
    s === '/ImportData' ||
    s === '/ResetForm'
  ) {
    action.delete(PDFName.of('S'));
    action.delete(PDFName.of('JS'));
    action.delete(PDFName.of('JavaScript'));
    action.delete(PDFName.of('F'));
    action.delete(PDFName.of('Win'));
    action.delete(PDFName.of('Unix'));
    action.delete(PDFName.of('Mac'));
    modified = true;
  }

  if (action.has(PDFName.of('Next'))) {
    const nextRef = action.get(PDFName.of('Next'));
    const nextObj = doc.context.lookup(nextRef);
    if (nextObj instanceof PDFArray) {
      for (let i = nextObj.size() - 1; i >= 0; i--) {
        const itemRef = nextObj.get(i);
        const item = doc.context.lookup(itemRef);
        if (item instanceof PDFDict) {
          const itemS = item.get(PDFName.of('S'))?.toString();
          if (
            itemS === '/JavaScript' ||
            itemS === '/Launch' ||
            itemS === '/Sound' ||
            itemS === '/Movie' ||
            itemS === '/ImportData'
          ) {
            nextObj.remove(i);
            item.delete(PDFName.of('S'));
            item.delete(PDFName.of('JS'));
            item.delete(PDFName.of('JavaScript'));
            modified = true;
          } else {
            sanitizeAction(item, doc, visited);
          }
        }
      }
      if (nextObj.size() === 0) {
        action.delete(PDFName.of('Next'));
        modified = true;
      }
    } else if (nextObj instanceof PDFDict) {
      const nextS = nextObj.get(PDFName.of('S'))?.toString();
      if (
        nextS === '/JavaScript' ||
        nextS === '/Launch' ||
        nextS === '/Sound' ||
        nextS === '/Movie' ||
        nextS === '/ImportData'
      ) {
        action.delete(PDFName.of('Next'));
        nextObj.delete(PDFName.of('S'));
        nextObj.delete(PDFName.of('JS'));
        nextObj.delete(PDFName.of('JavaScript'));
        modified = true;
      } else {
        sanitizeAction(nextObj, doc, visited);
      }
    }
  }

  return modified;
}

/**
 * Safely sanitizes an /AA (Additional Actions) dictionary by removing
 * executable keys from each nested action dictionary and stripping all triggers.
 */
function sanitizeAADict(aaRefOrDict: any, doc: PDFDocument) {
  if (!aaRefOrDict) return;
  const aaDict = doc.context.lookup(aaRefOrDict);
  if (aaDict instanceof PDFDict) {
    const entries = aaDict.entries();
    for (const [key, val] of entries) {
      const act = doc.context.lookup(val);
      if (act instanceof PDFDict) {
        act.delete(PDFName.of('JS'));
        act.delete(PDFName.of('JavaScript'));
        act.delete(PDFName.of('S'));
        act.delete(PDFName.of('F'));
        act.delete(PDFName.of('Win'));
        act.delete(PDFName.of('Unix'));
        act.delete(PDFName.of('Mac'));
        act.delete(PDFName.of('Next'));
      }
      aaDict.delete(key);
    }
  }
}

/**
 * Recursively sanitizes form fields in AcroForm /Fields hierarchy.
 */
function sanitizeAcroFormFields(fieldArray: PDFArray, doc: PDFDocument, visited = new Set<any>()) {
  for (let i = 0; i < fieldArray.size(); i++) {
    const fieldObj = doc.context.lookup(fieldArray.get(i));
    if (fieldObj instanceof PDFDict && !visited.has(fieldObj)) {
      visited.add(fieldObj);

      // Strip /AA (additional actions)
      if (fieldObj.has(PDFName.of('AA'))) {
        sanitizeAADict(fieldObj.get(PDFName.of('AA')), doc);
        fieldObj.delete(PDFName.of('AA'));
      }

      // Check /A (action)
      if (fieldObj.has(PDFName.of('A'))) {
        const aRef = fieldObj.get(PDFName.of('A'));
        const action = doc.context.lookup(aRef);
        if (action instanceof PDFDict) {
          const s = action.get(PDFName.of('S'))?.toString();
          if (
            s === '/JavaScript' ||
            s === '/Launch' ||
            s === '/Sound' ||
            s === '/Movie' ||
            s === '/ImportData' ||
            s === '/ResetForm'
          ) {
            fieldObj.delete(PDFName.of('A'));
            action.delete(PDFName.of('S'));
            action.delete(PDFName.of('JS'));
            action.delete(PDFName.of('JavaScript'));
          } else {
            sanitizeAction(action, doc, visited);
          }
        }
      }

      // Traverse /Kids
      if (fieldObj.has(PDFName.of('Kids'))) {
        const kids = doc.context.lookup(fieldObj.get(PDFName.of('Kids')));
        if (kids instanceof PDFArray) {
          sanitizeAcroFormFields(kids, doc, visited);
        }
      }
    }
  }
}

/**
 * PDF/A-2b ARCHIVAL PREPARATION & PREFLIGHT ENGINE (BETA)
 *
 * Implements browser-local conversion to prepare candidate PDF/A-2b archival documents:
 * 1. Strict Fail-Closed Input Validation:
 *    - Validates buffer integrity.
 *    - Rejects encrypted or password-protected documents.
 * 2. Effective Version Conformance:
 *    - Sets Catalog /Version to 1.7 matching ISO 19005-2.
 * 3. Device-Independent Color Space Definition:
 *    - Generates and embeds an authentic piecewise sRGB ICC profile stream.
 *    - Injects a GTS_PDFA1 /OutputIntent dictionary linked to the ICC profile.
 * 4. Archival XMP Metadata Packaging:
 *    - Constructs an XML packet declaring pdfaid:part 2, pdfaid:conformance B.
 *    - Synchronizes Dublin Core title, Producer, and ISO-8601 timestamps.
 * 5. Active Content Sanitization:
 *    - Non-destructively strips prohibited executable JavaScript, Launch, Sound, and Movie actions and /Next chains.
 *    - Removes prohibited /AA dictionaries from catalog, pages, annotations, and form fields.
 * 6. Structural Conformance:
 *    - Defines DeviceRGB transparency blend color space groups across all pages.
 *    - Preserves 100% vector text, page geometry, page order, and fonts.
 * 7. Post-Conversion Independent Preflight Validation:
 *    - Automatically re-evaluates exported PDF with validatePdfA() before releasing output.
 *    - Zero data transmission to cloud or AI services.
 */
export async function convertToPdfA(
  buffer: ArrayBuffer | Uint8Array,
  options?: PdfAOptions
): Promise<PdfAConversionResult> {
  const signal = options?.signal;
  if (signal?.aborted) {
    const err = new Error('PDF/A conversion was cancelled before execution.');
    err.name = 'AbortError';
    throw err;
  }

  const safeBuf = toSafeBuffer(buffer);

  // Pre-flight check: Verify encryption status and fail closed
  let encCheck: { encrypted: boolean; algorithm?: string } | null = null;
  try {
    encCheck = await isEncrypted(new Uint8Array(safeBuf));
  } catch (err: any) {
    throw new Error(
      `Failed to verify PDF encryption status: ${err?.message || 'unknown error'}. The document cannot be safely processed.`
    );
  }

  if (encCheck && encCheck.encrypted) {
    throw new Error(
      'This PDF document is encrypted or password-protected. ISO 19005-2 (PDF/A) strictly forbids encryption. Please unlock it using the Unlock PDF tool before converting.'
    );
  }

  // Load document without ignoreEncryption: true to ensure parser-level fail-closed behavior
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(safeBuf);
  } catch (loadErr: any) {
    const msg = String(loadErr?.message || '').toLowerCase();
    if (msg.includes('encrypt') || msg.includes('password')) {
      throw new Error(
        'This PDF document is encrypted or password-protected. Please unlock it using the Unlock PDF tool before converting to PDF/A.'
      );
    }
    throw new Error(`Failed to parse PDF document: ${loadErr?.message || 'Corrupted or invalid PDF format.'}`);
  }

  const totalPages = doc.getPageCount();
  if (totalPages === 0) {
    throw new Error('Source PDF contains no valid pages.');
  }

  options?.onProgress?.(1, 4, 'Analyzing document structures and catalog...');

  if (signal?.aborted) {
    const err = new Error('PDF/A conversion was cancelled by the user.');
    err.name = 'AbortError';
    throw err;
  }

  const baseName = sanitizeBaseName(options?.baseName || 'document');
  const stripProhibited = options?.stripProhibitedContent !== false;
  const embedOutputIntent = options?.embedOutputIntent !== false;

  // 1. Set Effective PDF Version to 1.7 (ISO 19005-2 Clause 6.1.2)
  doc.catalog.set(PDFName.of('Version'), PDFName.of('1.7'));

  // 2. Sanitize prohibited active content if requested
  if (stripProhibited) {
    const catalog = doc.catalog;

    // A. Strip /OpenAction if it contains executable scripts or chains
    const openActionRef = catalog.get(PDFName.of('OpenAction'));
    if (openActionRef) {
      const openAction = doc.context.lookup(openActionRef);
      if (openAction instanceof PDFDict) {
        const s = openAction.get(PDFName.of('S'))?.toString();
        if (
          s === '/JavaScript' ||
          s === '/Launch' ||
          s === '/Sound' ||
          s === '/Movie' ||
          s === '/ImportData'
        ) {
          catalog.delete(PDFName.of('OpenAction'));
          openAction.delete(PDFName.of('JS'));
          openAction.delete(PDFName.of('JavaScript'));
          openAction.delete(PDFName.of('S'));
        } else {
          sanitizeAction(openAction, doc);
        }
      }
    }

    // B. Strip Catalog /AA and /Names /JavaScript
    if (catalog.has(PDFName.of('AA'))) {
      sanitizeAADict(catalog.get(PDFName.of('AA')), doc);
      catalog.delete(PDFName.of('AA'));
    }

    const namesRef = catalog.get(PDFName.of('Names'));
    if (namesRef) {
      const names = doc.context.lookup(namesRef);
      if (names instanceof PDFDict && names.has(PDFName.of('JavaScript'))) {
        names.delete(PDFName.of('JavaScript'));
      }
    }

    // C. Sanitize page-level actions and annotations
    const pages = doc.getPages();
    for (let pIdx = 0; pIdx < pages.length; pIdx++) {
      const page = pages[pIdx];
      if (page.node.has(PDFName.of('AA'))) {
        sanitizeAADict(page.node.get(PDFName.of('AA')), doc);
        page.node.delete(PDFName.of('AA'));
      }

      const annotsRef = page.node.get(PDFName.of('Annots'));
      if (annotsRef) {
        const annots = doc.context.lookup(annotsRef);
        if (annots instanceof PDFArray) {
          for (let aIdx = annots.size() - 1; aIdx >= 0; aIdx--) {
            const annot = doc.context.lookup(annots.get(aIdx));
            if (annot instanceof PDFDict) {
              if (annot.has(PDFName.of('AA'))) {
                sanitizeAADict(annot.get(PDFName.of('AA')), doc);
                annot.delete(PDFName.of('AA'));
              }
              if (annot.has(PDFName.of('A'))) {
                const aRef = annot.get(PDFName.of('A'));
                const action = doc.context.lookup(aRef);
                if (action instanceof PDFDict) {
                  const sType = action.get(PDFName.of('S'))?.toString();
                  if (
                    sType === '/JavaScript' ||
                    sType === '/Launch' ||
                    sType === '/Sound' ||
                    sType === '/Movie' ||
                    sType === '/ImportData'
                  ) {
                    annot.delete(PDFName.of('A'));
                    action.delete(PDFName.of('JS'));
                    action.delete(PDFName.of('JavaScript'));
                    action.delete(PDFName.of('S'));
                  } else {
                    sanitizeAction(action, doc);
                  }
                }
              }
            }
          }
        }
      }
    }

    // D. Sanitize Catalog /AcroForm fields and widget annotations
    if (catalog.has(PDFName.of('AcroForm'))) {
      const acroForm = doc.context.lookup(catalog.get(PDFName.of('AcroForm')));
      if (acroForm instanceof PDFDict) {
        const fieldsRef = acroForm.get(PDFName.of('Fields'));
        if (fieldsRef) {
          const fields = doc.context.lookup(fieldsRef);
          if (fields instanceof PDFArray) {
            sanitizeAcroFormFields(fields, doc);
          }
        }
      }
    }
  }

  options?.onProgress?.(2, 4, 'Embedding authentic reference sRGB ICC color profile & OutputIntent...');

  if (signal?.aborted) {
    const err = new Error('PDF/A conversion was cancelled by the user.');
    err.name = 'AbortError';
    throw err;
  }

  // 3. Embed authentic sRGB IEC61966-2.1 ICC Profile Stream & OutputIntent Dictionary
  if (embedOutputIntent) {
    const iccBytes = getSRGBIccProfileBytes();
    const iccStream = doc.context.stream(iccBytes, {
      N: 3,
      Length: iccBytes.length,
    });
    const iccStreamRef = doc.context.register(iccStream);

    const outputIntentDict = doc.context.obj({
      Type: 'OutputIntent',
      S: 'GTS_PDFA1',
      OutputCondition: PDFString.of('sRGB IEC61966-2.1'),
      OutputConditionIdentifier: PDFString.of('sRGB IEC61966-2.1'),
      RegistryName: PDFString.of('http://www.color.org'),
      Info: PDFString.of('sRGB IEC61966-2.1'),
      DestOutputProfile: iccStreamRef,
    });
    const outputIntentRef = doc.context.register(outputIntentDict);
    const oiArray = doc.context.obj([outputIntentRef]);
    doc.catalog.set(PDFName.of('OutputIntents'), oiArray);
  }

  options?.onProgress?.(3, 4, 'Injecting ISO 19005-2 XMP metadata packet and transparency groups...');

  if (signal?.aborted) {
    const err = new Error('PDF/A conversion was cancelled by the user.');
    err.name = 'AbortError';
    throw err;
  }

  // 4. Inject ISO 19005-2 PDF/A-2b XMP Metadata Packet
  const nowIso = new Date().toISOString();
  const escapedTitle = escapeXml(baseName);
  const xmpMetadata = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Adobe XMP Core 5.4.0">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/">
      <pdfaid:part>2</pdfaid:part>
      <pdfaid:conformance>B</pdfaid:conformance>
    </rdf:Description>
    <rdf:Description rdf:about=""
        xmlns:dc="http://purl.org/dc/elements/1.1/"
        xmlns:pdf="http://ns.adobe.com/pdf/1.3/"
        xmlns:xmp="http://ns.adobe.com/xap/1.0/">
      <dc:format>application/pdf</dc:format>
      <dc:title>
        <rdf:Alt>
          <rdf:li xml:lang="x-default">${escapedTitle}</rdf:li>
        </rdf:Alt>
      </dc:title>
      <pdf:Producer>DocuNexa PDF/A Archival Engine (ISO 19005-2:2011)</pdf:Producer>
      <xmp:CreatorTool>DocuNexa</xmp:CreatorTool>
      <xmp:CreateDate>${nowIso}</xmp:CreateDate>
      <xmp:ModifyDate>${nowIso}</xmp:ModifyDate>
      <xmp:MetadataDate>${nowIso}</xmp:MetadataDate>
    </rdf:Description>
  </rdf:RDF>
</x:xmpmeta>
<?xpacket end="w"?>`;

  const metadataStream = doc.context.stream(xmpMetadata, {
    Type: PDFName.of('Metadata'),
    Subtype: PDFName.of('XML'),
  });
  const metadataStreamRef = doc.context.register(metadataStream);
  doc.catalog.set(PDFName.of('Metadata'), metadataStreamRef);

  // Set Info dictionary to match
  doc.setTitle(baseName);
  doc.setProducer('DocuNexa PDF/A Archival Engine (ISO 19005-2:2011)');
  doc.setCreator('DocuNexa');

  // 5. Ensure Transparency Blend Groups on all pages
  const pages = doc.getPages();
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    if (!page.node.has(PDFName.of('Group'))) {
      const groupDict = doc.context.obj({
        Type: 'Group',
        S: 'Transparency',
        CS: 'DeviceRGB',
      });
      page.node.set(PDFName.of('Group'), groupDict);
    }
  }

  // 6. Save output document
  const outputBytes = await doc.save({ useObjectStreams: false });

  options?.onProgress?.(4, 4, 'Running independent preflight validation on candidate document...');

  if (signal?.aborted) {
    const err = new Error('PDF/A conversion was cancelled by the user.');
    err.name = 'AbortError';
    throw err;
  }

  // 7. Independent validation of the actual exported PDF bytes
  const validationReport = await validatePdfA(outputBytes, 'PDF/A-2b');
  const preflightPassed = validationReport.overallStatus === 'PREFLIGHT_PASSED_UNVERIFIED';

  const outputFilename = `${baseName} (PDF-A-2b Archival).pdf`;

  return {
    filename: outputFilename,
    bytes: outputBytes,
    validationReport,
    preflightPassed,
    summary: preflightPassed
      ? 'PDF/A-2b preparation succeeded; all structural preflight checks passed (external certification unverified).'
      : `PDF/A-2b preparation completed with ${validationReport.rulesFailed} preflight issue(s).`,
  };
}
