import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Compares secrets without exposing equality through string-comparison timing.
 * Hashes both variable-length inputs to fixed-size digests before comparison,
 * because timingSafeEqual requires buffers of equal length.
 */
export function timingSafeSecretEquals(candidate: string, expected: string): boolean {
  const candidateDigest = createHash('sha256').update(candidate, 'utf8').digest();
  const expectedDigest = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(candidateDigest, expectedDigest);
}
