/**
 * The "view as" ticket (spec §6 "View-as (impersonate) — bannered, logged";
 * §12.4), and the stamp the middleware puts on the requests it lets through.
 *
 * Pure and runtime-neutral on purpose: it uses Web Crypto and nothing from
 * Node, so the Edge middleware, the Node server and the unit tests all run
 * the very same code. If the middleware and the server ever disagreed about
 * whether a ticket is good, the read-only guarantee would have a gap exactly
 * where they disagree.
 *
 * The ticket is `v1.<claims>.<signature>`: base64url JSON, then an HMAC-SHA256
 * over it keyed with SESSION_SECRET. It names the super admin, the session
 * they started it from, and the person they are looking at; it lives for an
 * hour at most and never longer than that session.
 */

export {SESSION_COOKIE, VIEW_AS_COOKIE} from './cookie-names';

/** One hour. Long enough to walk through someone's pages, short enough to end. */
export const VIEW_AS_TTL_SECONDS = 60 * 60;

/** The one write a view-as browser may make: ending it. */
export const VIEW_AS_EXIT_PATH = '/api/view-as/exit';

/** Where the middleware sends a refused request, so it can be audited. */
export const VIEW_AS_BLOCKED_PATH = '/api/view-as/blocked';

/**
 * Request headers the middleware sets. The stamp is what tells the server a
 * request was seen by the middleware and judged read-only; the server shows
 * the other person only on a stamped request (lib/auth/view-as.ts).
 */
export const VIEW_AS_STAMP_HEADER = 'x-sujc-view-as';
export const VIEW_AS_PATH_HEADER = 'x-sujc-view-as-path';
export const VIEW_AS_BLOCKED_HEADER = 'x-sujc-view-as-blocked';

/** Every header above: stripped from whatever the browser sent. */
export const VIEW_AS_HEADERS = [
  VIEW_AS_STAMP_HEADER,
  VIEW_AS_PATH_HEADER,
  VIEW_AS_BLOCKED_HEADER,
] as const;

/** Domain separation: SESSION_SECRET also signs roadmap tickets. */
const TOKEN_PURPOSE = 'view-as-v1';
const STAMP_PURPOSE = 'view-as-stamp-v1';
const VERSION = 'v1';

export interface ViewAsClaims {
  /** The super admin. */
  adminId: string;
  /** The super admin's session row id (the SHA-256 of their session cookie). */
  sessionId: string;
  /** Whose pages they are looking at. */
  targetId: string;
  /** Seconds since the epoch. */
  startedAt: number;
  /** Seconds since the epoch. */
  expiresAt: number;
}

export type ViewAsCheck =
  {ok: true; claims: ViewAsClaims} | {ok: false; reason: 'malformed' | 'bad' | 'expired'};

// ---------------------------------------------------------------------------
// Encoding
// ---------------------------------------------------------------------------

const encoder = new TextEncoder();
const decoder = new TextDecoder();

function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  const padded = text.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((text.length + 3) % 4);
  try {
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    return null;
  }
}

async function hmacKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    {name: 'HMAC', hash: 'SHA-256'},
    false,
    ['sign', 'verify'],
  );
}

async function hmac(secret: string, message: string): Promise<string> {
  const signature = await crypto.subtle.sign(
    'HMAC',
    await hmacKey(secret),
    encoder.encode(message),
  );
  return toBase64Url(new Uint8Array(signature));
}

/** Compares two strings without stopping at the first difference. */
export function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let difference = 0;
  for (let index = 0; index < a.length; index += 1) {
    difference |= a.charCodeAt(index) ^ b.charCodeAt(index);
  }
  return difference === 0;
}

// ---------------------------------------------------------------------------
// The ticket
// ---------------------------------------------------------------------------

export async function signViewAsToken(secret: string, claims: ViewAsClaims): Promise<string> {
  const payload = toBase64Url(encoder.encode(JSON.stringify(claims)));
  const signature = await hmac(secret, `${TOKEN_PURPOSE}\n${payload}`);
  return `${VERSION}.${payload}.${signature}`;
}

function isId(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= 128;
}

function isSeconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function readClaims(payload: string): ViewAsClaims | null {
  const bytes = fromBase64Url(payload);
  if (!bytes) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(decoder.decode(bytes));
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const claims = parsed as Record<string, unknown>;
  if (
    !isId(claims.adminId) ||
    !isId(claims.sessionId) ||
    !isId(claims.targetId) ||
    !isSeconds(claims.startedAt) ||
    !isSeconds(claims.expiresAt)
  ) {
    return null;
  }
  // A ticket can never claim a longer life than one hour, even if a bug
  // somewhere signed one: the limit is checked on the way in, not only out.
  const lifetime = claims.expiresAt - claims.startedAt;
  if (lifetime <= 0 || lifetime > VIEW_AS_TTL_SECONDS) return null;

  return {
    adminId: claims.adminId,
    sessionId: claims.sessionId,
    targetId: claims.targetId,
    startedAt: claims.startedAt,
    expiresAt: claims.expiresAt,
  };
}

/**
 * Checks a ticket's signature, then its shape, then the clock. Everything
 * else — is the session still there, is the person still a super admin, is
 * the target still active — needs the database and is the server's to ask.
 */
export async function verifyViewAsToken(
  secret: string,
  token: string,
  now = Date.now(),
): Promise<ViewAsCheck> {
  const check = await readViewAsToken(secret, token);
  if (!check.ok) return check;
  if (Math.floor(now / 1000) >= check.claims.expiresAt) return {ok: false, reason: 'expired'};
  return check;
}

/**
 * Signature and shape only, never the clock: for saying who a ticket belonged
 * to after it has run out — the audit row for pressing Exit on a ticket that
 * expired a minute ago still names the super admin. Never use it to decide
 * whether someone is viewing as anyone.
 */
export async function readViewAsToken(secret: string, token: string): Promise<ViewAsCheck> {
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== VERSION || !parts[1] || !parts[2]) {
    return {ok: false, reason: 'malformed'};
  }
  const [, payload, signature] = parts as [string, string, string];

  const given = fromBase64Url(signature);
  // Exactly one spelling per ticket: base64 decoding forgives stray low bits
  // in the last character, and a ticket that verifies under two spellings is
  // one more thing to reason about than it needs to be.
  if (!given || given.length !== 32 || toBase64Url(given) !== signature) {
    return {ok: false, reason: 'malformed'};
  }

  // `subtle.verify` compares in constant time.
  const isGenuine = await crypto.subtle.verify(
    'HMAC',
    await hmacKey(secret),
    given,
    encoder.encode(`${TOKEN_PURPOSE}\n${payload}`),
  );
  if (!isGenuine) return {ok: false, reason: 'bad'};

  const claims = readClaims(payload);
  if (!claims) return {ok: false, reason: 'malformed'};
  return {ok: true, claims};
}

/**
 * The session row id for a raw session cookie: its SHA-256 in hex, exactly as
 * lib/auth/session.ts stores it. The middleware has no database, but with
 * this it can still tell whether a ticket belongs to the session it arrived
 * with — a super admin who signed in again has a ticket that no longer does.
 */
export async function sessionIdFor(sessionToken: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(sessionToken));
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/**
 * The middleware's stamp for one ticket. Only the middleware sets it, and
 * only on a request it has judged read-only; without SESSION_SECRET nobody
 * can make one, so a browser that adds the header itself gains nothing.
 */
export async function viewAsStamp(secret: string, token: string): Promise<string> {
  return hmac(secret, `${STAMP_PURPOSE}\n${token}`);
}

export async function isViewAsStamp(
  secret: string,
  token: string,
  stamp: string | null | undefined,
): Promise<boolean> {
  if (!stamp) return false;
  return sameString(stamp, await viewAsStamp(secret, token));
}

// ---------------------------------------------------------------------------
// Cookie headers
// ---------------------------------------------------------------------------

/** One cookie's value from a raw `Cookie:` header, or null. */
export function readCookie(header: string | null | undefined, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(';')) {
    const trimmed = part.trim();
    if (trimmed.startsWith(`${name}=`)) return trimmed.slice(name.length + 1);
  }
  return null;
}

/** A `Cookie:` header with one cookie taken out. */
export function withoutCookie(header: string | null | undefined, name: string): string {
  if (!header) return '';
  return header
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.length > 0 && !part.startsWith(`${name}=`))
    .join('; ');
}
