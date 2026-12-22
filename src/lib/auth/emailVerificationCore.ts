import crypto from 'crypto';

const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const DIGITS = '23456789';

export function generateEmailVerificationCode(): string {
  const characters: string[] = [];
  for (let index = 0; index < 4; index += 1) {
    characters.push(DIGITS[crypto.randomInt(0, DIGITS.length)]);
    characters.push(LETTERS[crypto.randomInt(0, LETTERS.length)]);
  }

  // Cryptographically shuffle the balanced 4-letter / 4-digit code.
  for (let index = characters.length - 1; index > 0; index -= 1) {
    const swapIndex = crypto.randomInt(0, index + 1);
    [characters[index], characters[swapIndex]] = [characters[swapIndex], characters[index]];
  }
  return characters.join('');
}

export function isValidEmailVerificationCodeFormat(code: string): boolean {
  return typeof code === 'string' &&
    /^(?=.*[A-Z])(?=.*[2-9])[A-HJ-NP-Z2-9]{8}$/.test(code.trim().toUpperCase());
}

export function hashEmailVerificationCode(code: string): string {
  const pepper =
    process.env.EMAIL_VERIFICATION_HASH_SECRET?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();

  if (!pepper) {
    throw new Error('A server-only email verification hashing secret is required.');
  }

  return crypto
    .createHmac('sha256', pepper)
    .update(code.trim().toUpperCase())
    .digest('hex');
}
