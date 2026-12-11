import {assetObjectKey, maskToken, verifyToken} from '../lib/roadmaps/token';

/**
 * What the roadmap origin answers, as a function (M10A §6).
 *
 * Kept apart from the socket so every rule below can be tested without one.
 * This process serves **somebody else's HTML** — a teacher's export, running
 * its own scripts — from an origin that holds no session and no database, so
 * the whole access check is here and it is worth reading as a list of
 * refusals rather than as a router.
 */

/** Prisma `cuid()`: a 'c' and lowercase alphanumerics. Anything else is not an id. */
const ASSET_ID = /^c[a-z0-9]{9,39}$/;

/**
 * The only file types a roadmap may hold.
 *
 * An allow-list rather than a guess: the type is what a browser acts on, and
 * an upload that slipped something unexpected past the uploader must not be
 * handed back with a type that makes it run.
 */
export const CONTENT_TYPES: Record<string, string> = {
  html: 'text/html; charset=utf-8',
  htm: 'text/html; charset=utf-8',
  css: 'text/css; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  json: 'application/json',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  gif: 'image/gif',
  woff: 'font/woff',
  woff2: 'font/woff2',
  ttf: 'font/ttf',
  otf: 'font/otf',
  mp4: 'video/mp4',
  webm: 'video/webm',
  pdf: 'application/pdf',
};

/** What a roadmap page may do. Deliberately almost nothing. */
export function contentSecurityPolicy(appOrigin: string): string {
  return [
    // The export bundles its own fonts and images as data: and blob: URLs.
    "default-src 'self' 'unsafe-inline' data: blob:",
    "script-src 'self' 'unsafe-inline' blob:",
    "style-src 'self' 'unsafe-inline' data:",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    // It has nothing to call and nowhere to send anything.
    "connect-src 'self'",
    `frame-ancestors ${appOrigin}`,
    "form-action 'none'",
    "base-uri 'self'",
    "object-src 'none'",
  ].join('; ');
}

export interface OriginRequest {
  method: string;
  /** The raw path, still percent-encoded. */
  path: string;
}

export interface OriginResponse {
  status: number;
  headers: Record<string, string>;
  body: Uint8Array | string | null;
  /** Why a refusal happened. Logged, never sent. */
  reason?: string;
}

export interface OriginDeps {
  secret: string;
  appOrigin: string;
  readObject: (key: string) => Promise<Uint8Array>;
  now?: () => number;
}

const REFUSED: Record<number, string> = {
  403: 'Forbidden',
  404: 'Not found',
  405: 'Method not allowed',
};

function refuse(status: number, reason: string): OriginResponse {
  return {
    status,
    headers: {'content-type': 'text/plain; charset=utf-8', 'x-content-type-options': 'nosniff'},
    // The reason never reaches the caller: learning "expired" rather than
    // "bad" is learning that the asset exists.
    body: REFUSED[status] ?? 'Error',
    reason,
  };
}

/**
 * Splits a request path into segments, decoding each exactly once.
 *
 * Once, and then checked — not decoded in a loop until nothing changes. A
 * single pass means `%252e%252e` arrives as the harmless text `%2e%2e` rather
 * than being unwrapped into `..`, and the check below sees what the storage
 * layer will see.
 */
function decodeSegments(path: string): string[] | null {
  const raw = path.split('/').filter((part) => part.length > 0);
  const out: string[] = [];

  for (const part of raw) {
    let decoded: string;
    try {
      decoded = decodeURIComponent(part);
    } catch {
      return null;
    }
    // A segment that still holds a separator, a traversal or a NUL after one
    // decode was trying to be more than one segment.
    if (/[/\\\0]/.test(decoded) || decoded === '..' || decoded === '.') return null;
    out.push(decoded);
  }

  return out;
}

export async function handleRoadmapRequest(
  request: OriginRequest,
  deps: OriginDeps,
): Promise<OriginResponse> {
  const path = request.path.split('?')[0] ?? '/';

  // Reading only. There is nothing here to post to — not even the health
  // check, which answered POST with 200 until this was moved above it.
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return {...refuse(405, 'method'), headers: {allow: 'GET, HEAD'}};
  }

  if (path === '/health') {
    return {
      status: 200,
      headers: {'content-type': 'text/plain; charset=utf-8'},
      body: request.method === 'HEAD' ? null : 'ok',
    };
  }

  const segments = decodeSegments(path);
  if (!segments) return refuse(404, 'path');

  // /r/<assetId>/<revision>/<token>/<file…>
  if (segments.length < 5 || segments[0] !== 'r') return refuse(404, 'shape');

  const [, assetId, revisionText, token, ...rest] = segments;
  if (!assetId || !ASSET_ID.test(assetId)) return refuse(404, 'asset-id');

  const revision = Number(revisionText);
  if (!/^\d+$/.test(revisionText ?? '') || !Number.isSafeInteger(revision) || revision < 1) {
    return refuse(404, 'revision');
  }

  // The ticket is for this asset at this revision and no other.
  const check = verifyToken(deps.secret, token ?? '', assetId, revision, deps.now?.());
  if (!check.ok) return refuse(403, check.reason);

  const filePath = rest.join('/');
  const extension = filePath.split('.').pop()?.toLowerCase() ?? '';
  const type = CONTENT_TYPES[extension];
  // No extension means no type we will serve, which also means a request for
  // a folder gets nothing: there are no listings here.
  if (!type) return refuse(404, 'extension');

  const key = assetObjectKey(assetId, revision, filePath);
  if (!key) return refuse(404, 'key');

  let bytes: Uint8Array;
  try {
    bytes = await deps.readObject(key);
  } catch {
    // Also the answer for a revision whose files have been swept away after a
    // replacement: the old ticket stops working, quietly and correctly.
    return refuse(404, 'missing');
  }

  return {
    status: 200,
    headers: {
      'content-type': type,
      'content-length': String(bytes.byteLength),
      'content-security-policy': contentSecurityPolicy(deps.appOrigin),
      'x-content-type-options': 'nosniff',
      // The ticket is in the URL, so nothing may carry it onward.
      'referrer-policy': 'no-referrer',
      // The revision is in the path, so a file at this URL never changes.
      'cache-control': 'private, max-age=31536000, immutable',
    },
    body: request.method === 'HEAD' ? null : bytes,
  };
}

export {maskToken};
