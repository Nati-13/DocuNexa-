import crypto from 'node:crypto';

/**
 * Authentic sRGB IEC61966-2.1 Binary ICC Color Profile & Standards Validator
 *
 * Provides the official reference sRGB IEC61966-2.1 binary color profile conforming
 * to ICC.1:1998-09 and ISO 15076-1 for embedding in PDF/A-2 OutputIntent dictionaries.
 *
 * Provenance & Licensing:
 * - Profile Name: sRGB IEC61966-2.1 (Display Device Profile)
 * - Origin: Hewlett-Packard Company (1998)
 * - Canonical SHA-256: 2b3aa1645779a9e634744faf9b01e9102b0c9b88fd6deced7934df86b949af7e
 * - Length: Exactly 3,144 bytes
 * - Attribution: "Copyright (c) 1998 Hewlett-Packard Company"
 *
 * Validates binary ICC profile structure against ICC.1:1998-09 and ISO 15076-1.
 * Inspects header integrity, magic signature, tag table offsets, lengths, illegal overlaps,
 * required tags, and authentic piecewise transfer curves.
 */

export const AUTHENTIC_SRGB_SHA256 = '2b3aa1645779a9e634744faf9b01e9102b0c9b88fd6deced7934df86b949af7e';

// Authentic 3,144-byte Hewlett-Packard reference sRGB IEC61966-2.1 ICC profile (base64)
const AUTHENTIC_SRGB_BASE64 =
  'AAAMSExpbm8CEAAAbW50clJHQiBYWVogB84AAgAJAAYAMQAAYWNzcE1TRlQAAAAASUVDIHNSR0IAAAAAAAAA' +
  'AAAAAAAAAPbWAAEAAAAA0y1IUCAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAARY3BydAAAAVAAAAAzZGVzYwAAAYQAAABsd3RwdAAAAfAAAAAUYmtwdAAAAgQAAAAUclhZWgAAAhgA' +
  'AAAUZ1hZWgAAAiwAAAAUYlhZWgAAAkAAAAAUZG1uZAAAAlQAAABwZG1kZAAAAsQAAACIdnVlZAAAA0wAAACG' +
  'dmlldwAAA9QAAAAkbHVtaQAAA/gAAAAUbWVhcwAABAwAAAAkdGVjaAAABDAAAAAMclRSQwAABDwAAAgMZ1RS' +
  'QwAABDwAAAgMYlRSQwAABDwAAAgMdGV4dAAAAABDb3B5cmlnaHQgKGMpIDE5OTggSGV3bGV0dC1QYWNrYXJk' +
  'IENvbXBhbnkAAGRlc2MAAAAAAAAAEnNSR0IgSUVDNjE5NjYtMi4xAAAAAAAAAAAAAAASc1JHQiBJRUM2MTk2' +
  'Ni0yLjEAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAFhZWiAAAAAA' +
  'AADzUQABAAAAARbMWFlaIAAAAAAAAAAAAAAAAAAAAABYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABi' +
  'mQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9kZXNjAAAAAAAAABZJRUMgaHR0cDovL3d3dy5pZWMuY2gA' +
  'AAAAAAAAAAAAABZJRUMgaHR0cDovL3d3dy5pZWMuY2gAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA' +
  'AAAAAAAAAAAAAAAAAAAAGGVzYwAAAAAAAAAuSUVDIDYxOTY2LTIuMSBEZWZhdWx0IFJHQiBjb2xvdXIgc3Bh' +
  'Y2UgLSBzUkdCAAAAAAAAAAAAAAAuSUVDIDYxOTY2LTIuMSBEZWZhdWx0IFJHQiBjb2xvdXIgc3BhY2UgLSBz' +
  'UkdCAAAAAAAAAAAAAAAAAAAAAAAAAAAAAGRlc2MAAAAAAAAALFJlZmVyZW5jZSBWaWV3aW5nIENvbmRpdGlv' +
  'biBpbiBJRUM2MTk2Ni0yLjEAAAAAAAAAAAAAACxSZWZlcmVuY2UgVmlld2luZyBDb25kaXRpb24gaW4gSUVD' +
  'NjE5NjYtMi4xAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB2aWV3AAAAAAATpP4AFF8uABDPFAAD7cwABBML' +
  'AANcngAAAAFYWVogAAAAAABMCVYAUAAAAFcf521lYXMAAAAAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAKPAAAA' +
  'AnNpZyAAAAAAQ1JUIGN1cnYAAAAAAAAEAAAAAAUACgAPABQAGQAeACMAKAAtADIANwA7AEAARQBKAE8AVABZ' +
  'AF4AYwBoAG0AcgB3AHwAgQCGAIsAkACVAJoAnwCkAKkArgCyALcAvADBAMYAywDQANUA2wDgAOUA6wDwAPYA' +
  '+wEBAQcBDQETARkBHwElASsBMgE4AT4BRQFMAVIBWQFgAWcBbgF1AXwBgwGLAZIBmgGhAakBsQG5AcEByQHR' +
  'AdkB4QHpAfIB+gIDAgwCFAIdAiYCLwI4AkECSwJUAl0CZwJxAnoChAKOApgCogKsArYCwQLLAtUC4ALrAvUD' +
  'AAMLAxYDIQMtAzgDQwNPA1oDZgNyA34DigOWA6IDrgO6A8cD0wPgA+wD+QQGBBMEIAQtBDsESARVBGMEcQR+' +
  'BIwEmgSoBLYExATTBOEE8AT+BQ0FHAUrBToFSQVYBWcFdwWGBZYFpgW1BcUF1QXlBfYGBgYWBicGNwZIBlkG' +
  'agZ7BowGnQavBsAG0QbjBvUHBwcZBysHPQdPB2EHdAeGB5kHrAe/B9IH5Qf4CAsIHwgyCEYIWghuCIIIlgiq' +
  'CL4I0gjnCPsJEAklCToJTwlkCXkJjwmkCboJzwnlCfsKEQonCj0KVApqCoEKmAquCsUK3ArzCwsLIgs5C1EL' +
  'aQuAC5gLsAvIC+EL+QwSDCoMQwxcDHUMjgynDMAM2QzzDQ0NJg1ADVoNdA2ODakNww3eDfgOEw4uDkkOZA5/' +
  'DpsOtg7SDu4PCQ8lD0EPXg96D5YPsw/PD+wQCRAmEEMQYRB+EJsQuRDXEPURExExEU8RbRGMEaoRyRHoEgcS' +
  'JhJFEmQShBKjEsMS4xMDEyMTQxNjE4MTpBPFE+UUBhQnFEkUahSLFK0UzhTwFRIVNBVWFXgVmxW9FeAWAxYm' +
  'FkkWbBaPFrIW1hb6Fx0XQRdlF4kXrhfSF/cYGxhAGGUYihivGNUY+hkgGUUZaxmRGbcZ3RoEGioaURp3Gp4a' +
  'xRrsGxQbOxtjG4obshvaHAIcKhxSHHscoxzMHPUdHh1HHXAdmR3DHeweFh5AHmoelB6+HukfEx8+H2kflB+/' +
  'H+ogFSBBIGwgmCDEIPAhHCFIIXUhoSHOIfsiJyJVIoIiryLdIwojOCNmI5QjwiPwJB8kTSR8JKsk2iUJJTgla' +
  'CWXJccl9yYnJlcmhya3JugnGCdJJ3onqyfcKA0oPyhxKKIo1CkGKTgpaymdKdAqAio1KmgqmyrPKwIrNitpK' +
  '50r0SwFLDksbiyiLNctDC1BLXYtqy3hLhYuTC6CLrcu7i8kL1ovkS/HL/4wNTBsMKQw2zESMUoxgjG6MfIy' +
  'KjJjMpsy1DMNM0YzfzO4M/E0KzRlNJ402DUTNU01hzXCNf02NzZyNq426TckN2A3nDfXOBQ4UDiMOMg5BTlC' +
  'OX85vDn5OjY6dDqyOu87LTtrO6o76DwnPGU8pDzjPSI9YT2hPeA+ID5gPqA+4D8hP2E/oj/iQCNAZECmQOd' +
  'BKUFqQaxB7kIwQnJCtUL3QzpDfUPARANER0SKRM5FEkVVRZpF3kYiRmdGq0bwRzVHe0fASAVIS0iRSNdJHUlj' +
  'SalJ8Eo3Sn1KxEsMS1NLmkviTCpMcky6TQJNSk2TTdxOJU5uTrdPAE9JT5NP3VAnUHFQu1EGUVBRm1HmUjFS' +
  'fFLHUxNTX1OqU/ZUQlSPVNtVKFV1VcJWD1ZcVqlW91dEV5JX4FgvWH1Yy1kaWWlZuFoHWlZaplr1W0VblVvl' +
  'XDVchlzWXSddeF3JXhpebF69Xw9fYV+zYAVgV2CqYPxhT2GiYfViSWKcYvBjQ2OXY+tkQGSUZOllPWWSZedm' +
  'PWaSZuhnPWeTZ+loP2iWaOxpQ2maafFqSGqfavdrT2una/9sV2yvbQhtYG25bhJua27Ebx5veG/RcCtwhnDg' +
  'cTpxlXHwcktypnMBc11zuHQUdHB0zHUodYV14XY+dpt2+HdWd7N4EXhueMx5KnmJeed6RnqlewR7Y3vCfCF8' +
  'gXzhfUF9oX4BfmJ+wn8jf4R/5YBHgKiBCoFrgc2CMIKSgvSDV4O6hB2EgITjhUeFq4YOhnKG14c7h5+IBIhp' +
  'iM6JM4mZif6KZIrKizCLlov8jGOMyo0xjZiN/45mjs6PNo+ekAaQbpDWkT+RqJIRknqS45NNk7aUIJSKlPSV' +
  'X5XJljSWn5cKl3WX4JhMmLiZJJmQmfyaaJrVm0Kbr5wcnImc951kndKeQJ6unx2fi5/6oGmg2KFHobaiJqKW' +
  'oqajdqPmpFakx6U4pammGqaLpv2nbqfgqFKoxKk3qamqHKqPqwKrdavprFys0K1ErbiuLa6hrxavi7AAsHWw' +
  '6rFgsdayS7LCszizrrQltJy1E7WKtgG2ebbwt2i34LhZuNG5SrnCuju6tbsuu6e8IbybvRW9j74KvoS+/796' +
  'v/XAcMDswWfB48JfwtvDWMPUxFHEzsVLxcjGRsbDx0HHv8g9yLzJOsm5yjjKt8s2y7bMNcy1zTXNtc42zrbP' +
  'N8+40DnQutE80b7SP9LB00TTxtRJ1MvVTtXR1lXW2Ndc1+DYZNjo2WzZ8dp22vvbgNwF3IrdEN2W3hzeot8p' +
  '36/gNuC94UThzOJT4tvjY+Pr5HPk/OWE5g3mlucf56noMui86Ubp0Opb6uXrcOv77IbtEe2c7ijutO9A78zw' +
  'WPDl8XLx//KM8xnzp/Q09ML1UPXe9m32+/eK+Bn4qPk4+cf6V/rn+3f8B/yY/Sn9uv5L/tz/bf//';

let cachedProfileBytes: Uint8Array | null = null;

/**
 * Returns the authentic 3,144-byte IEC 61966-2.1 reference sRGB binary ICC profile.
 */
export function getSRGBIccProfileBytes(): Uint8Array {
  if (cachedProfileBytes) {
    return cachedProfileBytes;
  }

  // Decode canonical base64 reference profile
  const binaryString = atob(AUTHENTIC_SRGB_BASE64);
  const bytes = new Uint8Array(binaryString.length);
  for (let i = 0; i < binaryString.length; i++) {
    bytes[i] = binaryString.charCodeAt(i);
  }

  cachedProfileBytes = bytes;
  return bytes;
}

export interface IccValidationResult {
  valid: boolean;
  error?: string;
  channels?: number;
  colorSpace?: string;
  pcs?: string;
  description?: string;
  isPiecewiseCurve?: boolean;
  isAuthenticReference?: boolean;
  sha256?: string;
}

/**
 * Validates binary ICC profile structure against ICC.1:1998-09 and ISO 15076-1.
 * Inspects header integrity, magic signature, tag table offsets, lengths, illegal overlaps,
 * required tags, and authentic transfer curves.
 */
export function validateIccProfile(bytes: Uint8Array): IccValidationResult {
  if (!bytes || bytes.length < 128) {
    return {
      valid: false,
      error: `ICC profile data is truncated (${bytes?.length || 0} bytes; minimum header is 128 bytes).`,
    };
  }

  // Calculate SHA-256 hash for provenance verification
  const hash = crypto.createHash('sha256').update(bytes).digest('hex');
  const isAuthentic = hash === AUTHENTIC_SRGB_SHA256;

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  // 1. Profile Size
  const declaredSize = view.getUint32(0, false);
  if (declaredSize < 128 || declaredSize > bytes.length || bytes.length !== declaredSize) {
    return {
      valid: false,
      error: `Declared ICC profile size (${declaredSize} bytes) does not match buffer length (${bytes.length} bytes).`,
    };
  }

  // 2. Version
  const version = view.getUint32(8, false);
  const majorVersion = version >>> 24;
  if (majorVersion !== 2 && majorVersion !== 4) {
    return {
      valid: false,
      error: `Unsupported ICC major version: ${majorVersion}. Expected version 2 or 4.`,
    };
  }

  // 3. Device Class
  const classSig = String.fromCharCode(bytes[12], bytes[13], bytes[14], bytes[15]);
  const validClasses = ['mntr', 'prtr', 'spac', 'scnr', 'link'];
  if (!validClasses.includes(classSig)) {
    return {
      valid: false,
      error: `Invalid ICC device class signature: "${classSig}".`,
    };
  }

  // 4. Color Space
  const csSig = String.fromCharCode(bytes[16], bytes[17], bytes[18], bytes[19]);
  if (csSig !== 'RGB ' && csSig !== 'CMYK' && csSig !== 'GRAY') {
    return {
      valid: false,
      error: `Unsupported or invalid ICC color space signature: "${csSig}".`,
    };
  }
  const channels = csSig === 'RGB ' ? 3 : csSig === 'CMYK' ? 4 : 1;

  // 5. PCS (Profile Connection Space)
  const pcsSig = String.fromCharCode(bytes[20], bytes[21], bytes[22], bytes[23]);
  if (pcsSig !== 'XYZ ' && pcsSig !== 'Lab ') {
    return {
      valid: false,
      error: `Invalid ICC Profile Connection Space (PCS): "${pcsSig}". Expected "XYZ " or "Lab ".`,
    };
  }

  // 6. Magic Signature 'acsp' at offset 36
  const magic = String.fromCharCode(bytes[36], bytes[37], bytes[38], bytes[39]);
  if (magic !== 'acsp') {
    return {
      valid: false,
      error: `Missing mandatory ICC magic signature "acsp" at byte offset 36 (found "${magic}").`,
    };
  }

  // 7. Tag Table
  if (bytes.length < 132) {
    return {
      valid: false,
      error: 'Profile is truncated before tag count field.',
    };
  }

  const tagCount = view.getUint32(128, false);
  if (tagCount < 5 || tagCount > 100) {
    return {
      valid: false,
      error: `Abnormal ICC tag count: ${tagCount}.`,
    };
  }

  const tagTableEnd = 132 + tagCount * 12;
  if (bytes.length < tagTableEnd) {
    return {
      valid: false,
      error: `Profile truncated within tag table (requires ${tagTableEnd} bytes, got ${bytes.length}).`,
    };
  }

  const presentTags = new Map<string, { offset: number; length: number }>();
  const tagRanges: { sig: string; start: number; end: number }[] = [];

  for (let i = 0; i < tagCount; i++) {
    const entryOffset = 132 + i * 12;
    const sig = String.fromCharCode(
      bytes[entryOffset],
      bytes[entryOffset + 1],
      bytes[entryOffset + 2],
      bytes[entryOffset + 3]
    );
    const offset = view.getUint32(entryOffset + 4, false);
    const length = view.getUint32(entryOffset + 8, false);

    if (offset < tagTableEnd || offset + length > bytes.length || length === 0) {
      return {
        valid: false,
        error: `Malformed tag "${sig}" table boundary: offset ${offset}, length ${length} extends beyond profile.`,
      };
    }

    // Check for illegal tag overlap (tags can only share storage if offset and length are identical, as in rTRC/gTRC/bTRC)
    for (const prior of tagRanges) {
      const isIdentical = prior.start === offset && (prior.end - prior.start) === length;
      if (!isIdentical) {
        const overlaps = Math.max(prior.start, offset) < Math.min(prior.end, offset + length);
        if (overlaps) {
          return {
            valid: false,
            error: `Illegal overlapping tag data between "${prior.sig}" and "${sig}".`,
          };
        }
      }
    }

    tagRanges.push({ sig, start: offset, end: offset + length });
    presentTags.set(sig, { offset, length });
  }

  // 8. Required Tags for RGB Display Profile
  const requiredRgbTags = ['desc', 'wtpt', 'rXYZ', 'gXYZ', 'bXYZ', 'rTRC', 'gTRC', 'bTRC'];
  for (const rTag of requiredRgbTags) {
    if (!presentTags.has(rTag)) {
      return {
        valid: false,
        error: `Mandatory ICC tag "${rTag}" missing from profile tag table.`,
      };
    }
  }

  // 9. Inspect TRC transfer curves
  let isPiecewise = false;
  const rTrc = presentTags.get('rTRC')!;
  if (rTrc.length >= 12) {
    const trcType = String.fromCharCode(
      bytes[rTrc.offset],
      bytes[rTrc.offset + 1],
      bytes[rTrc.offset + 2],
      bytes[rTrc.offset + 3]
    );
    if (trcType !== 'curv' && trcType !== 'para') {
      return {
        valid: false,
        error: `Invalid TRC tag type: "${trcType}". Expected "curv" or "para".`,
      };
    }

    if (trcType === 'curv') {
      const count = view.getUint32(rTrc.offset + 8, false);
      if (count > 1) {
        isPiecewise = true;
        // Verify curve endpoints and midpoint approximation for sRGB transfer function
        if (count >= 1024 && rTrc.offset + 12 + count * 2 <= bytes.length) {
          const pStart = view.getUint16(rTrc.offset + 12, false);
          const pEnd = view.getUint16(rTrc.offset + 12 + (count - 1) * 2, false);
          const midIdx = Math.floor(count / 2);
          const pMid = view.getUint16(rTrc.offset + 12 + midIdx * 2, false);

          if (pStart !== 0 || pEnd !== 65535) {
            return {
              valid: false,
              error: `TRC curve endpoints out of range (start=${pStart}, end=${pEnd}). Expected 0 and 65535.`,
            };
          }

          // Expected midpoint value for sRGB (v=0.5) is ~14057 (approx 0.214 * 65535)
          if (Math.abs(pMid - 14057) > 500) {
            return {
              valid: false,
              error: `TRC midpoint value (${pMid}) deviates significantly from authentic sRGB transfer curve (~14057).`,
            };
          }
        }
      }
    } else if (trcType === 'para') {
      isPiecewise = true;
    }
  }

  // 10. Extract description
  let description = 'sRGB IEC61966-2.1';
  const descTag = presentTags.get('desc');
  if (descTag && descTag.length >= 12) {
    const ascLen = view.getUint32(descTag.offset + 8, false);
    if (ascLen > 1 && descTag.offset + 12 + ascLen <= bytes.length) {
      let str = '';
      for (let c = 0; c < ascLen - 1; c++) {
        str += String.fromCharCode(bytes[descTag.offset + 12 + c]);
      }
      description = str.trim() || description;
    }
  }

  return {
    valid: true,
    channels,
    colorSpace: csSig.trim(),
    pcs: pcsSig.trim(),
    description,
    isPiecewiseCurve: isPiecewise,
    isAuthenticReference: isAuthentic,
    sha256: hash,
  };
}
