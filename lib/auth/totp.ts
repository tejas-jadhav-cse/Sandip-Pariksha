import {generateSecret, generateURI, verifySync} from 'otplib';
import QRCode from 'qrcode';

/**
 * TOTP for the super admin (spec §1, §12.1): email + password + a 6-digit
 * code from an authenticator app. Nobody else uses it.
 *
 * otplib 13 is a rewrite of the v12 API this project was first written
 * against: there is no `authenticator` singleton, `epoch` is in SECONDS, and
 * the accepted window is `epochTolerance` in seconds rather than a count of
 * steps. `epochTolerance: 30` with the default 30-second period accepts the
 * previous and next code, which covers a lab PC whose clock has drifted.
 * Anything wider starts to matter for replay.
 */
const PERIOD_SECONDS = 30;

/** Accept one step either side of now. */
const EPOCH_TOLERANCE_SECONDS = PERIOD_SECONDS;

export const TOTP_ISSUER = 'Sandip University IT Practice';

export function generateTotpSecret(): string {
  return generateSecret();
}

export function verifyTotp(secret: string, token: string): boolean {
  const cleaned = token.replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleaned)) return false;
  try {
    return verifySync({
      strategy: 'totp',
      secret,
      token: cleaned,
      period: PERIOD_SECONDS,
      epochTolerance: EPOCH_TOLERANCE_SECONDS,
    }).valid;
  } catch {
    // A malformed stored secret must read as "wrong code", not as a 500.
    return false;
  }
}

/** The `otpauth://` URI an authenticator app scans. */
export function totpUri(accountEmail: string, secret: string): string {
  return generateURI({
    strategy: 'totp',
    issuer: TOTP_ISSUER,
    label: accountEmail,
    secret,
    period: PERIOD_SECONDS,
    digits: 6,
  });
}

/**
 * The enrolment QR as an inline SVG string.
 *
 * SVG rather than a PNG data URL: it stays sharp at any size, needs no canvas
 * binary in the container, and goes straight into the page without a second
 * request that might be cached or logged.
 */
export async function totpQrSvg(accountEmail: string, secret: string): Promise<string> {
  return QRCode.toString(totpUri(accountEmail, secret), {
    type: 'svg',
    margin: 1,
    width: 200,
    errorCorrectionLevel: 'M',
  });
}

/** Grouped in fours, which is how authenticator apps show a typed-in key. */
export function formatSecretForTyping(secret: string): string {
  return secret.replace(/(.{4})/g, '$1 ').trim();
}
