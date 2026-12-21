import {generateSync} from 'otplib';
import {describe, expect, it} from 'vitest';
import {
  TOTP_ISSUER,
  formatSecretForTyping,
  generateTotpSecret,
  totpUri,
  verifyTotp,
} from '../../lib/auth/totp';

/**
 * The super admin's second factor (spec §12.1).
 *
 * otplib 13 renamed and re-shaped the v12 API this was first written against,
 * so these tests pin the behaviour the app depends on — particularly that
 * `epoch` is in seconds and the accepted window is one step either side.
 */

const nowSeconds = () => Math.floor(Date.now() / 1000);
const codeAt = (secret: string, seconds: number) =>
  generateSync({strategy: 'totp', secret, epoch: seconds, period: 30});

describe('verifyTotp', () => {
  const secret = generateTotpSecret();

  it('accepts the current code', () => {
    expect(verifyTotp(secret, codeAt(secret, nowSeconds()))).toBe(true);
  });

  it('accepts one step either side, for a lab PC with a drifting clock', () => {
    expect(verifyTotp(secret, codeAt(secret, nowSeconds() - 30))).toBe(true);
    expect(verifyTotp(secret, codeAt(secret, nowSeconds() + 30))).toBe(true);
  });

  it('refuses a code from well outside the window', () => {
    expect(verifyTotp(secret, codeAt(secret, nowSeconds() - 600))).toBe(false);
  });

  it('refuses another account’s code', () => {
    const other = generateTotpSecret();
    expect(verifyTotp(secret, codeAt(other, nowSeconds()))).toBe(false);
  });

  it('refuses anything that is not six digits', () => {
    for (const bad of ['', '12345', '1234567', 'abcdef', '12 34 56', '12345a']) {
      expect(verifyTotp(secret, bad)).toBe(false);
    }
  });

  it('ignores spaces inside an otherwise good code', () => {
    const code = codeAt(secret, nowSeconds());
    expect(verifyTotp(secret, ` ${code} `)).toBe(true);
  });

  it('returns false rather than throwing on a corrupt stored secret', () => {
    expect(verifyTotp('not-a-base32-secret!!', '123456')).toBe(false);
  });
});

describe('enrolment', () => {
  it('builds an otpauth URI an authenticator app can read', () => {
    const secret = generateTotpSecret();
    const uri = totpUri('tejas.jadhav.cse@gmail.com', secret);

    expect(uri.startsWith('otpauth://totp/')).toBe(true);
    expect(uri).toContain(`secret=${secret}`);
    expect(uri).toContain(encodeURIComponent(TOTP_ISSUER));
  });

  it('generates a fresh secret every time', () => {
    const secrets = new Set(Array.from({length: 20}, () => generateTotpSecret()));
    expect(secrets.size).toBe(20);
  });

  it('shows the key in groups of four for typing in by hand', () => {
    expect(formatSecretForTyping('ABCDEFGHIJKL')).toBe('ABCD EFGH IJKL');
  });
});
