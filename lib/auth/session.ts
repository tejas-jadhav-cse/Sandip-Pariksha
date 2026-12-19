import {createHash, randomBytes, timingSafeEqual} from 'node:crypto';
import {cookies, headers} from 'next/headers';
import {prisma} from '../prisma';
import {getSetting} from '../settings';
import {isProduction} from '../env';
import {SESSION_COOKIE} from './cookie-names';

/**
 * Database-backed sessions (spec §4, §16).
 *
 * The cookie carries a 32-byte random token. The database stores only its
 * SHA-256 hash, so a leaked database dump cannot be replayed as a live
 * session. The hash is the primary key, which also makes lookup a single
 * indexed read on every request.
 *
 * Exam sessions are deliberately long-lived — a paper runs 2½ hours and the
 * student must not be signed out mid-answer (spec §12.4 "session timeout
 * (default 12 h; exam sessions extend)").
 */
export {SESSION_COOKIE};

const TOKEN_BYTES = 32;

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/** Constant-time compare, so a wrong token cannot be found byte by byte. */
export function tokensMatch(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export interface SessionContext {
  userAgent?: string | null;
  ip?: string | null;
}

export async function requestContext(): Promise<SessionContext> {
  const headerBag = await headers();
  return {userAgent: headerBag.get('user-agent'), ip: clientAddress(headerBag)};
}

const EDGE_TOKEN_HEADER = 'x-edge-token';

/**
 * The client's address, or null when it cannot be known.
 *
 * `X-Forwarded-For` is a request header like any other: a client can send one
 * saying whatever it likes. It is only believed when the request also carries
 * the shared secret that Caddy stamps on everything it proxies
 * (`TRUSTED_PROXY_SECRET`), which a client cannot guess and cannot keep,
 * because Caddy overwrites the header on the way through.
 *
 * With no secret configured — a development server, or anything reached
 * directly — nothing is believed and the address is null. That is deliberate:
 * a forgeable address in the audit log and in a rate limiter is worse than
 * none, since both would then be steered by whoever is being limited.
 *
 * The LAST value is taken, not the first. Caddy is configured to replace the
 * header, so there is only one; if that line were ever dropped Caddy would
 * append the true peer to whatever the client sent, and the last value is
 * still the real one.
 */
export function clientAddress(headerBag: Headers): string | null {
  const secret = process.env.TRUSTED_PROXY_SECRET;
  if (!secret) return null;

  const presented = headerBag.get(EDGE_TOKEN_HEADER);
  if (!presented || !tokensMatch(presented, secret)) return null;

  const forwarded = headerBag.get('x-forwarded-for');
  const hops =
    forwarded
      ?.split(',')
      .map((hop) => hop.trim())
      .filter(Boolean) ?? [];
  return hops.at(-1) ?? headerBag.get('x-real-ip');
}

/**
 * Creates a session row and sets the cookie. Returns the raw token, which is
 * the only moment it exists outside the browser.
 */
export async function createSession(userId: string, context: SessionContext): Promise<string> {
  const token = randomBytes(TOKEN_BYTES).toString('base64url');
  const hours = await getSetting('security.sessionTimeoutHours');
  const expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000);

  await prisma.session.create({
    data: {
      id: hashToken(token),
      userId,
      expiresAt,
      userAgent: context.userAgent ?? null,
      ip: context.ip ?? null,
    },
  });

  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction(),
    path: '/',
    expires: expiresAt,
  });

  return token;
}

/**
 * The session row for a raw `Cookie:` header, or null.
 *
 * The same lookup as `readSession`, for the one caller that has a header but
 * no Next request: the Socket.IO server (spec §15 — "client sends session
 * cookie; server validates session → user"). It lives here so there is one
 * definition of what a valid session is, token hashing and expiry included.
 */
export async function readSessionFromCookieHeader(header: string | undefined) {
  if (!header) return null;

  const token = header
    .split(';')
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${SESSION_COOKIE}=`))
    ?.slice(SESSION_COOKIE.length + 1);

  if (!token) return null;
  // A malformed escape ("%") would throw here, and in the realtime server's
  // connection middleware a throw is a crash (OWASP review, A04).
  let decoded: string;
  try {
    decoded = decodeURIComponent(token);
  } catch {
    return null;
  }
  return sessionForToken(decoded);
}

/** The session row for the current request, or null. Expired rows are swept. */
export async function readSession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  return sessionForToken(token);
}

async function sessionForToken(token: string) {
  const session = await prisma.session.findUnique({
    where: {id: hashToken(token)},
    include: {
      user: {
        include: {
          // The standard rides along because every learning page has to know
          // whether it is live before it renders anything (spec §1: Std 11 is
          // built but shows "Coming soon").
          student: {include: {stream: {include: {standard: true}}}},
          faculty: true,
        },
      },
    },
  });
  if (!session) return null;

  if (session.expiresAt.getTime() <= Date.now()) {
    await prisma.session.delete({where: {id: session.id}}).catch(() => undefined);
    return null;
  }

  return session;
}

/** Ends the current session and clears the cookie. Returns the user id. */
export async function destroySession(): Promise<string | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  jar.delete(SESSION_COOKIE);
  if (!token) return null;

  const id = hashToken(token);
  const session = await prisma.session.findUnique({where: {id}});
  if (!session) return null;

  await prisma.session.delete({where: {id}}).catch(() => undefined);
  return session.userId;
}

/**
 * Ends every session a user has. Used when faculty reset a password or block
 * an account (M3), and when the super admin signs out everywhere.
 */
export async function destroyAllSessions(userId: string): Promise<number> {
  const {count} = await prisma.session.deleteMany({where: {userId}});
  return count;
}

/** Housekeeping for the worker: drop sessions that have already expired. */
export async function pruneExpiredSessions(): Promise<number> {
  const {count} = await prisma.session.deleteMany({where: {expiresAt: {lte: new Date()}}});
  return count;
}
