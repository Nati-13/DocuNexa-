/**
 * Shared release versions for DocuNexa tools.
 *
 * Every registered tool starts at the 2.01.01 baseline. When a specific
 * tool receives a substantive fix or improvement, add its slug to
 * TOOL_VERSION_OVERRIDES with the new version. This keeps versions honest
 * and lets unaffected tools retain their own release number.
 */
export type ToolVersion = `${number}.${number}.${number}`;

export const DEFAULT_TOOL_VERSION: ToolVersion = '2.01.01';

/**
 * Tool-specific release overrides.
 *
 * Keep this map empty until a tool's implementation change has passed its
 * focused regression tests. Bump all affected slugs when a shared engine
 * change materially affects multiple tools.
 */
export const TOOL_VERSION_OVERRIDES: Readonly<Partial<Record<string, ToolVersion>>> =
  Object.freeze({
    'excel-to-pdf': '2.01.02',
    'ocr-pdf': '2.01.02',
    'pdf-to-excel': '2.01.02',
    'pdf-to-powerpoint': '2.01.02',
    'pdf-metadata-editor': '2.01.02',
    'pdf-unit-cutter': '2.01.23',
  });

export function getToolVersion(slug: string): ToolVersion {
  return TOOL_VERSION_OVERRIDES[slug] ?? DEFAULT_TOOL_VERSION;
}

export function isToolVersion(value: string): value is ToolVersion {
  return /^\d+\.\d{2}\.\d{2}$/.test(value);
}
