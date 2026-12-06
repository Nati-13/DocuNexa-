/**
 * Strict, shared page-selection parsing for PDF conversion tools.
 * Undefined means "all pages"; an explicit empty or invalid selection is rejected.
 */
export function resolvePdfPageSelection(
  selectedPages: number[] | undefined,
  totalPages: number,
  toolName: string
): number[] {
  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new Error(toolName + ': the source document does not contain any readable pages.');
  }
  if (selectedPages === undefined) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }
  if (!Array.isArray(selectedPages) || selectedPages.length === 0) {
    throw new Error(toolName + ': choose at least one page, or select All Pages explicitly.');
  }

  const seen = new Set<number>();
  for (const page of selectedPages) {
    if (!Number.isInteger(page) || page < 1 || page > totalPages) {
      throw new Error(toolName + ': page selections must be whole numbers from 1 to ' + totalPages + '. Invalid value: ' + String(page) + '.');
    }
    if (seen.has(page)) {
      throw new Error(toolName + ': page ' + page + ' was selected more than once. Remove duplicate selections.');
    }
    seen.add(page);
  }
  return [...selectedPages];
}

/**
 * Parses UI input such as "1, 3-5". Returns undefined only for an explicit
 * blank/"all" value. Throws on any malformed or out-of-range segment.
 */
export function parsePdfPageSelectionInput(input: string, totalPages: number, toolName: string): number[] | undefined {
  const normalized = input.trim();
  if (!normalized) {
    throw new Error(toolName + ': page selection is empty. Choose All Pages explicitly or enter one or more valid page numbers.');
  }
  if (normalized.toLowerCase() === 'all') return undefined;

  if (!Number.isInteger(totalPages) || totalPages < 1) {
    throw new Error(toolName + ': upload a readable PDF before choosing page numbers.');
  }

  const segments = normalized.split(',');
  if (segments.some((segment) => !segment.trim())) {
    throw new Error(toolName + ': empty page selections are not allowed. Use numbers such as 1, 3-5.');
  }

  const pages: number[] = [];
  const seen = new Set<number>();
  for (const rawSegment of segments) {
    const segment = rawSegment.trim();
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(segment);
    if (!match) {
      throw new Error(toolName + ': invalid page selection "' + segment + '". Use a whole page number or an inclusive range such as 3-5.');
    }
    const start = Number(match[1]);
    const end = Number(match[2] || match[1]);
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 1 || end < start || end > totalPages) {
      throw new Error(toolName + ': "' + segment + '" is outside the valid page range 1-' + totalPages + ' or is reversed.');
    }
    for (let page = start; page <= end; page += 1) {
      if (seen.has(page)) {
        throw new Error(toolName + ': page ' + page + ' appears more than once in the selection.');
      }
      seen.add(page);
      pages.push(page);
    }
  }
  return pages;
}
