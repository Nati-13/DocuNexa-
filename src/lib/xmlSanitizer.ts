/**
 * Sanitizes text for XML 1.0 Fifth Edition compliance.
 *
 * Valid XML 1.0 characters:
 * - #x9 (TAB), #xA (LF), #xD (CR)
 * - [#x20-#xD7FF]
 * - [#xE000-#xFFFD]
 * - [#x10000-#x10FFFF] (valid UTF-16 surrogate pairs)
 *
 * Removes invalid C0 control characters (e.g. 0x00, 0x1F), unpaired surrogates,
 * and 0xFFFE / 0xFFFF without using spread syntax.
 */
export function sanitizeXml10Text(input: string): string {
  if (!input) return '';

  let out = '';
  let lastCleanIdx = 0;
  const len = input.length;

  for (let i = 0; i < len; i++) {
    const code = input.charCodeAt(i);

    // Valid BMP ranges
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd)
    ) {
      continue;
    }

    // Valid surrogate pair (U+10000..U+10FFFF)
    if (code >= 0xd800 && code <= 0xdbff && i + 1 < len) {
      const low = input.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        i++; // Skip low surrogate as part of valid pair
        continue;
      }
    }

    // Invalid XML 1.0 character or unpaired surrogate
    if (i > lastCleanIdx) {
      out += input.slice(lastCleanIdx, i);
    }
    lastCleanIdx = i + 1;
  }

  if (lastCleanIdx === 0) return input;
  if (lastCleanIdx < len) {
    out += input.slice(lastCleanIdx);
  }
  return out;
}
