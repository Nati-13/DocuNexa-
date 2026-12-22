/**
 * Creates a parameter value for Supabase/PostgREST ilike filters.
 * Supabase JS sends the value as a URL query parameter (not SQL text); escaping
 * LIKE metacharacters additionally makes user-entered % and _ literal.
 */
export function buildLiteralSearchPattern(input: unknown, maxLength = 120): string | null {
  if (typeof input !== 'string') return null;
  const normalized = input
    .normalize('NFKC')
    .replace(/[\u0000-\u001F\u007F]/g, '')
    .trim()
    .slice(0, maxLength);
  if (!normalized) return null;
  const escaped = normalized.replace(/[\\%_]/g, '\\$&');
  return `%${escaped}%`;
}
