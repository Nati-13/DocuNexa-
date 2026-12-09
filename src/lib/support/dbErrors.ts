export function isMissingSupportTicketsTableError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;

  const candidate = error as { code?: unknown; message?: unknown };
  const code = typeof candidate.code === 'string' ? candidate.code : '';
  const message = typeof candidate.message === 'string' ? candidate.message : '';

  if (code === '42P01') return true;
  if (code === 'PGRST205' && /support_tickets/i.test(message)) return true;
  return /relation\s+["']?(?:public\.)?support_tickets["']?\s+does not exist/i.test(message);
}
