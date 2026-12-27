/**
 * Format an elapsed duration for the live upload and OCR timers.
 * Short operations keep a tenth-of-a-second readout; longer operations use
 * compact seconds/minutes/hours so the value remains readable on mobile.
 */
export function formatElapsedDuration(durationMs: number): string {
  const safeMilliseconds = Number.isFinite(durationMs)
    ? Math.max(0, durationMs)
    : 0;

  if (safeMilliseconds < 10_000) {
    return `${(safeMilliseconds / 1000).toFixed(1)}s`;
  }

  const totalSeconds = Math.floor(safeMilliseconds / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}
