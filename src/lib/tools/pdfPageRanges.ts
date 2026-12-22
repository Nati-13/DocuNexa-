export interface PdfPageRange {
  start: number;
  end: number;
}

export type PdfPageRangeParseResult =
  | { valid: true; ranges: PdfPageRange[] }
  | { valid: false; error: string };

/**
 * Parse inclusive Split PDF page ranges such as "1-5, 6 - 10, 11".
 * Keep validation shared by the disabled-state preflight and the executor so
 * the UI cannot reject ranges that the processing path itself accepts.
 */
export function parsePdfPageRanges(input: string, totalPages: number): PdfPageRangeParseResult {
  if (typeof input !== 'string' || !input.trim()) {
    return { valid: false, error: 'Please enter valid page ranges (e.g. 1-5, 6-10)' };
  }

  const parts = input.split(',').map((value) => value.trim());
  if (parts.length === 0 || parts.some((part) => part.length === 0)) {
    return { valid: false, error: 'Enter page ranges such as 1-5, 6-10. Empty ranges are not allowed.' };
  }

  const ranges: PdfPageRange[] = [];
  for (const part of parts) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    if (!match) {
      return {
        valid: false,
        error: 'Invalid page range "' + part + '". Use a whole page number or an inclusive range such as 2-5.',
      };
    }

    const start = Number(match[1]);
    const end = Number(match[2] || match[1]);
    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 1 ||
      end < start ||
      end > totalPages
    ) {
      return {
        valid: false,
        error: 'Page range "' + part + '" is invalid. This PDF contains ' + totalPages + ' page(s); ranges must be within 1-' + totalPages + ' and start no later than they end.',
      };
    }

    ranges.push({ start, end });
  }

  return { valid: true, ranges };
}
