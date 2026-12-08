/**
 * Constants and result types shared by the auth server actions and the forms
 * that call them.
 *
 * They live outside `actions.ts` because a `'use server'` module may export
 * nothing but async functions — a plain `export const` there is a build error.
 */

export const MIN_PASSWORD_LENGTH = 8;

export type SignInError =
  'invalidCredentials' | 'lockedOut' | 'rateLimited' | 'blocked' | 'totpRequired' | 'totpInvalid';

export interface TotpEnrolment {
  /** The raw secret, round-tripped through the form until it is confirmed. */
  secretKey: string;
  /** Inline SVG of the otpauth:// QR code. */
  qrSvg: string;
  /** The same secret in groups of four, for typing in by hand. */
  typedKey: string;
}

export interface SignInState {
  error?: SignInError;
  /** Minutes left on a lockout, for the message. */
  minutesLeft?: number;
  /** Present while the super admin is enrolling an authenticator app. */
  enrolment?: TotpEnrolment;
}

export type ChangePasswordError =
  'wrongCurrent' | 'tooShort' | 'mismatch' | 'sameAsOld' | 'notSignedIn';

export interface ChangePasswordState {
  error?: ChangePasswordError;
  minLength?: number;
}

export const EMPTY_SIGN_IN_STATE: SignInState = {};
export const EMPTY_CHANGE_PASSWORD_STATE: ChangePasswordState = {};
