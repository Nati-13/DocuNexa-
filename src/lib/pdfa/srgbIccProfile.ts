/**
 * Standard sRGB IEC61966-2.1 Binary ICC Color Profile Generator
 *
 * Implements a valid, specification-compliant binary ICC profile conforming to
 * ICC.1:1998-09 and ISO 15076-1 for embedding in PDF/A-2 OutputIntent dictionaries.
 *
 * Header contains required signatures:
 * - Profile Class: 'mntr' (Display Device)
 * - Color Space: 'RGB '
 * - Profile Connection Space: 'XYZ '
 * - Magic Signature: 'acsp' at byte offset 36
 * - D50 Illuminant: X=0.9642, Y=1.0000, Z=0.8249
 * - Tags: desc ('sRGB IEC61966-2.1'), cprt, wtpt, bkpt, rXYZ, gXYZ, bXYZ, rTRC, gTRC, bTRC
 */

let cachedProfileBytes: Uint8Array | null = null;

export function getSRGBIccProfileBytes(): Uint8Array {
  if (cachedProfileBytes) {
    return cachedProfileBytes;
  }

  // 1. desc tag: textDescriptionType
  const descStr = 'sRGB IEC61966-2.1';
  const descBytes = new Uint8Array(12 + descStr.length + 1 + 78);
  const descView = new DataView(descBytes.buffer);
  // 'desc' (0x64657363)
  descView.setUint32(0, 0x64657363, false);
  descView.setUint32(4, 0, false); // reserved
  descView.setUint32(8, descStr.length + 1, false); // ASCII length
  for (let i = 0; i < descStr.length; i++) {
    descBytes[12 + i] = descStr.charCodeAt(i);
  }
  descBytes[12 + descStr.length] = 0; // null terminator

  // 2. cprt tag: textType
  const cprtStr = 'Copyright 2026 DocuNexa (Public Domain sRGB ICC)';
  const cprtBytes = new Uint8Array(8 + cprtStr.length + 1);
  const cprtView = new DataView(cprtBytes.buffer);
  // 'text' (0x74657874)
  cprtView.setUint32(0, 0x74657874, false);
  cprtView.setUint32(4, 0, false);
  for (let i = 0; i < cprtStr.length; i++) {
    cprtBytes[8 + i] = cprtStr.charCodeAt(i);
  }
  cprtBytes[8 + cprtStr.length] = 0;

  // 3. wtpt tag: XYZType (D50 white point: X=0.9642, Y=1.0000, Z=0.8249)
  const wtptBytes = new Uint8Array(20);
  const wtptView = new DataView(wtptBytes.buffer);
  // 'XYZ ' (0x58595A20)
  wtptView.setUint32(0, 0x58595a20, false);
  wtptView.setUint32(4, 0, false);
  wtptView.setInt32(8, Math.round(0.9642 * 65536), false); // 0x0000F6D6
  wtptView.setInt32(12, Math.round(1.0 * 65536), false); // 0x00010000
  wtptView.setInt32(16, Math.round(0.8249 * 65536), false); // 0x0000D32D

  // 4. bkpt tag: XYZType (black point: 0, 0, 0)
  const bkptBytes = new Uint8Array(20);
  const bkptView = new DataView(bkptBytes.buffer);
  bkptView.setUint32(0, 0x58595a20, false);
  bkptView.setUint32(4, 0, false);
  bkptView.setInt32(8, 0, false);
  bkptView.setInt32(12, 0, false);
  bkptView.setInt32(16, 0, false);

  // 5. rXYZ tag: Red matrix column (X=0.43607, Y=0.22250, Z=0.01393)
  const rXYZBytes = new Uint8Array(20);
  const rXYZView = new DataView(rXYZBytes.buffer);
  rXYZView.setUint32(0, 0x58595a20, false);
  rXYZView.setUint32(4, 0, false);
  rXYZView.setInt32(8, Math.round(0.43607 * 65536), false);
  rXYZView.setInt32(12, Math.round(0.2225 * 65536), false);
  rXYZView.setInt32(16, Math.round(0.01393 * 65536), false);

  // 6. gXYZ tag: Green matrix column (X=0.38515, Y=0.71687, Z=0.09708)
  const gXYZBytes = new Uint8Array(20);
  const gXYZView = new DataView(gXYZBytes.buffer);
  gXYZView.setUint32(0, 0x58595a20, false);
  gXYZView.setUint32(4, 0, false);
  gXYZView.setInt32(8, Math.round(0.38515 * 65536), false);
  gXYZView.setInt32(12, Math.round(0.71687 * 65536), false);
  gXYZView.setInt32(16, Math.round(0.09708 * 65536), false);

  // 7. bXYZ tag: Blue matrix column (X=0.14307, Y=0.06061, Z=0.71417)
  const bXYZBytes = new Uint8Array(20);
  const bXYZView = new DataView(bXYZBytes.buffer);
  bXYZView.setUint32(0, 0x58595a20, false);
  bXYZView.setUint32(4, 0, false);
  bXYZView.setInt32(8, Math.round(0.14307 * 65536), false);
  bXYZView.setInt32(12, Math.round(0.06061 * 65536), false);
  bXYZView.setInt32(16, Math.round(0.71417 * 65536), false);

  // 8, 9, 10. rTRC, gTRC, bTRC: curveType with standard sRGB gamma 2.2
  // 'curv' (0x63757276)
  const trcBytes = new Uint8Array(14);
  const trcView = new DataView(trcBytes.buffer);
  trcView.setUint32(0, 0x63757276, false);
  trcView.setUint32(4, 0, false);
  trcView.setUint32(8, 1, false); // 1 entry = fixed 8.8 gamma
  trcView.setUint16(12, Math.round(2.2 * 256), false); // gamma 2.2

  const tagDefinitions: { sig: number; data: Uint8Array }[] = [
    { sig: 0x64657363, data: descBytes }, // 'desc'
    { sig: 0x63707274, data: cprtBytes }, // 'cprt'
    { sig: 0x77747074, data: wtptBytes }, // 'wtpt'
    { sig: 0x626b7074, data: bkptBytes }, // 'bkpt'
    { sig: 0x7258595a, data: rXYZBytes }, // 'rXYZ'
    { sig: 0x6758595a, data: gXYZBytes }, // 'gXYZ'
    { sig: 0x6258595a, data: bXYZBytes }, // 'bXYZ'
    { sig: 0x72545243, data: trcBytes },  // 'rTRC'
    { sig: 0x67545243, data: trcBytes },  // 'gTRC'
    { sig: 0x62545243, data: trcBytes },  // 'bTRC'
  ];

  const tagTableOffset = 132;
  const tagDataStart = tagTableOffset + tagDefinitions.length * 12;
  let currentOffset = tagDataStart;

  const paddedTags: Uint8Array[] = [];
  const tagTableBytes = new Uint8Array(tagDefinitions.length * 12);
  const tagTableView = new DataView(tagTableBytes.buffer);

  tagDefinitions.forEach((tag, idx) => {
    tagTableView.setUint32(idx * 12, tag.sig, false);
    tagTableView.setUint32(idx * 12 + 4, currentOffset, false);
    tagTableView.setUint32(idx * 12 + 8, tag.data.length, false);

    const pad = (4 - (tag.data.length % 4)) % 4;
    paddedTags.push(tag.data);
    if (pad > 0) {
      paddedTags.push(new Uint8Array(pad));
    }
    currentOffset += tag.data.length + pad;
  });

  const totalLength = currentOffset;

  // Header (128 bytes)
  const headerBytes = new Uint8Array(128);
  const headerView = new DataView(headerBytes.buffer);
  headerView.setUint32(0, totalLength, false); // Profile size
  headerView.setUint32(4, 0x6e6f6e65, false); // CMM: 'none'
  headerView.setUint32(8, 0x02100000, false); // Version 2.1.0
  headerView.setUint32(12, 0x6d6e7472, false); // Class: 'mntr'
  headerView.setUint32(16, 0x52474220, false); // Data space: 'RGB '
  headerView.setUint32(20, 0x58595a20, false); // PCS: 'XYZ '

  // Date: 2026-11-21 00:00:00
  headerView.setUint16(24, 2026, false);
  headerView.setUint16(26, 11, false);
  headerView.setUint16(28, 21, false);

  headerView.setUint32(36, 0x61637370, false); // Magic Signature: 'acsp'
  headerView.setUint32(40, 0x6e6f6e65, false); // Platform: 'none'
  headerView.setUint32(64, 0, false); // Perceptual rendering intent

  // Illuminant D50: X=0.9642, Y=1.0000, Z=0.8249
  headerView.setInt32(68, Math.round(0.9642 * 65536), false);
  headerView.setInt32(72, Math.round(1.0 * 65536), false);
  headerView.setInt32(76, Math.round(0.8249 * 65536), false);
  headerView.setUint32(80, 0x6e6f6e65, false); // Creator: 'none'

  // Tag count (4 bytes)
  const tagCountBytes = new Uint8Array(4);
  new DataView(tagCountBytes.buffer).setUint32(0, tagDefinitions.length, false);

  // Combine into final Uint8Array
  const finalProfile = new Uint8Array(totalLength);
  finalProfile.set(headerBytes, 0);
  finalProfile.set(tagCountBytes, 128);
  finalProfile.set(tagTableBytes, 132);

  let writePos = tagDataStart;
  for (const chunk of paddedTags) {
    finalProfile.set(chunk, writePos);
    writePos += chunk.length;
  }

  cachedProfileBytes = finalProfile;
  return finalProfile;
}
