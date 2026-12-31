import { randomBytes } from 'node:crypto';
import {
  base32,
  base32Decode,
  codeFor,
  decryptSecret,
  encryptSecret,
  newSecret,
  stepAt,
  verifyCode,
} from './totp.js';

// RFC 6238 appendix B, SHA-1 secret "12345678901234567890", last 6 digits.
const RFC_SECRET = base32(Buffer.from('12345678901234567890'));

it('matches the RFC 6238 test vectors', () => {
  expect(codeFor(RFC_SECRET, (59 / 30) | 0)).toBe('287082');
  expect(codeFor(RFC_SECRET, Math.floor(1111111109 / 30))).toBe('081804');
  expect(codeFor(RFC_SECRET, Math.floor(1234567890 / 30))).toBe('005924');
});

it('round-trips base32', () => {
  const bytes = randomBytes(20);
  expect(base32Decode(base32(bytes)).equals(bytes)).toBe(true);
  expect(() => base32Decode('not*base32')).toThrow();
});

it('accepts the current step and one step of drift, nothing else', () => {
  const secret = newSecret();
  const now = 1_700_000_000_000;
  const step = stepAt(now);
  expect(verifyCode(secret, codeFor(secret, step), now)).toBe(step);
  expect(verifyCode(secret, codeFor(secret, step - 1), now)).toBe(step - 1);
  expect(verifyCode(secret, codeFor(secret, step + 1), now)).toBe(step + 1);
  expect(verifyCode(secret, codeFor(secret, step - 2), now)).toBeNull();
  expect(verifyCode(secret, '12345', now)).toBeNull();
  expect(verifyCode(secret, 'abcdef', now)).toBeNull();
});

it('encrypts a secret and refuses a wrong key or a changed value', () => {
  const key = randomBytes(32);
  const stored = encryptSecret('JBSWY3DPEHPK3PXP', key);
  expect(stored).not.toContain('JBSWY3DPEHPK3PXP');
  expect(decryptSecret(stored, key)).toBe('JBSWY3DPEHPK3PXP');
  expect(() => decryptSecret(stored, randomBytes(32))).toThrow();
  expect(() => decryptSecret(`${stored}A`, key)).toThrow();
  expect(encryptSecret('JBSWY3DPEHPK3PXP', key)).not.toBe(stored);
});
