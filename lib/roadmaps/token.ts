import {createHmac, timingSafeEqual} from 'node:crypto';

/**
 * The ticket that lets a sandboxed frame read a roadmap (M10A §6).
 *
 * The roadmap files are served from a **different origin** to the app, so
 * that the HTML a teacher uploaded — which runs its own scripts — can never
 * reach our cookies, our DOM or another student. A different origin means our
 * session cookie is not sent with those requests, so the frame carries a
 * short-lived signed ticket instead.
 *
 * **The ticket is a path segment, not a query string.** A page loads its own
 * images and fonts by relative URL, and a relative URL keeps the path and
 * throws the query away — so `?t=…` would authorise the HTML and then 403
 * every asset in it. In the path, every relative request inherits it for
 * free.
 *
 * It is bound to one asset and one revision and expires in fifteen minutes.
 * That is enough: the files are self-contained, so a ticket going stale while
 * a student reads cannot break the page in front of them. Reloading the
 * viewer asks the app for a fresh one.
 */

/** Fifteen minutes, as §6 asks. Long enough to open, short enough to matter. */
export const TOKEN_TTL_SECONDS = 15 * 60;

/**
 * Domain separation: this secret also signs session cookies, and a value
 * that is valid in two places is a value that can be moved between them.
 */
const PURPOSE = 'roadmap-asset-v1';

function sign(secret: string, assetId: string, revision: number, expiry: number): string {
  return createHmac('sha256', secret)
    .update(`${PURPOSE}\n${assetId}\n${revision}\n${expiry}`)
    .digest('base64url');
}

/** `<expiry>-<signature>`, safe to drop into a URL path. */
export function mintToken(
  secret: string,
  assetId: string,
  revision: number,
  now = Date.now(),
): string {
  const expiry = Math.floor(now / 1000) + TOKEN_TTL_SECONDS;
  return `${expiry}-${sign(secret, assetId, revision, expiry)}`;
}

export type TokenCheck = {ok: true} | {ok: false; reason: 'malformed' | 'expired' | 'bad'};

export function verifyToken(
  secret: string,
  token: string,
  assetId: string,
  revision: number,
  now = Date.now(),
): TokenCheck {
  const split = token.indexOf('-');
  if (split <= 0) return {ok: false, reason: 'malformed'};

  const expiry = Number(token.slice(0, split));
  const signature = token.slice(split + 1);
  if (!Number.isSafeInteger(expiry) || expiry <= 0 || signature.length === 0) {
    return {ok: false, reason: 'malformed'};
  }

  // The signature is checked before the clock, so an expired ticket and a
  // forged one take the same work and are told apart only by us.
  const expected = Buffer.from(sign(secret, assetId, revision, expiry));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
    return {ok: false, reason: 'bad'};
  }

  if (Math.floor(now / 1000) > expiry) return {ok: false, reason: 'expired'};
  return {ok: true};
}

/**
 * The storage key a request maps to.
 *
 * Derived rather than looked up: the prefix is `<assetId>/<revision>` by
 * construction, so serving a file costs no database round trip. The path is
 * checked rather than trusted — it becomes a storage key, and a key is not a
 * place to find out that `..` exists.
 */
const SAFE_PATH = /^[A-Za-z0-9._/-]+$/;

export function assetObjectKey(assetId: string, revision: number, filePath: string): string | null {
  const clean = filePath.replace(/^\/+/, '');
  if (!clean || clean.length > 512) return null;
  if (!SAFE_PATH.test(clean)) return null;
  if (clean.split('/').some((part) => part === '..' || part === '.' || part === '')) return null;
  return `roadmaps/${assetId}/${revision}/${clean}`;
}

/**
 * Hides the ticket wherever a URL is written down (§6).
 *
 * Masked by **position**, not by shape: a first attempt matched only a
 * well-formed token, which meant the one case that always gets logged — a
 * refusal — printed whatever had been sent in full.
 */
export function maskToken(path: string): string {
  return path.replace(/(\/r\/[^/]+\/\d+\/)[^/]+/, (_match, head: string) => `${head}<token>`);
}
