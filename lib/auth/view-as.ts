import {cookies, headers} from 'next/headers';
import type {Role} from '@prisma/client';
import {AUDIT, audit} from '../audit';
import {getEnv, isProduction} from '../env';
import {prisma} from '../prisma';
import {can, homePathFor} from '../rbac';
import {type ViewAsAdmin, type ViewAsRefusal, viewAsRefusal} from './view-as-policy';
import {
  VIEW_AS_COOKIE,
  VIEW_AS_PATH_HEADER,
  VIEW_AS_STAMP_HEADER,
  VIEW_AS_TTL_SECONDS,
  type ViewAsClaims,
  isViewAsStamp,
  readViewAsToken,
  signViewAsToken,
  verifyViewAsToken,
} from './view-as-token';
import {readSession, requestContext} from './session';

/**
 * "View as" on the server (spec §6, §12.4): a super admin sees the app exactly
 * as one student or teacher does, and can change nothing.
 *
 * Read-only rests on two things, and neither trusts the other:
 *   1. The root middleware refuses every request that is not a GET or HEAD
 *      while the cookie is there (middleware.ts), and stamps the reads.
 *   2. Here, the other person is shown only on a stamped request, never on a
 *      server action — so a write that somehow got past the middleware still
 *      runs as the super admin themselves, not as the person being viewed.
 *
 * On top of that the ticket must be signed by us, unexpired, bound to the
 * very session it arrives with, belong to a super admin who still is one,
 * and name someone who may still be looked at. Any "no" and the request is
 * simply the super admin's own.
 */

type SessionRow = NonNullable<Awaited<ReturnType<typeof readSession>>>;
type UserRow = SessionRow['user'];

/** Who is looking, carried on `CurrentUser.viewAs` while viewing as someone. */
export interface ViewAsInfo {
  adminId: string;
  adminLoginId: string;
  adminName: string;
  /** ISO time the ticket runs out. */
  expiresAt: string;
}

function adminOf(user: {
  id: string;
  role: Role;
  status: string;
  deletedAt?: Date | null;
}): ViewAsAdmin {
  const status = user.status === 'BLOCKED' ? 'BLOCKED' : 'ACTIVE';
  return {
    id: user.id,
    role: user.role,
    status,
    mayImpersonate:
      !user.deletedAt && can({id: user.id, role: user.role, status}, 'user.impersonate'),
  };
}

/** The ticket's claims, if it belongs to this session's super admin. */
function claimsMatch(claims: ViewAsClaims, session: SessionRow): boolean {
  return (
    claims.sessionId === session.id &&
    claims.adminId === session.user.id &&
    adminOf(session.user).mayImpersonate
  );
}

const TARGET_INCLUDE = {
  student: {include: {stream: {include: {standard: true}}}},
  faculty: true,
} as const;

/**
 * The person to show instead of the signed-in super admin, or null.
 *
 * Called once per request by `getCurrentUser`. Also writes the
 * `viewAs.page` audit row for the page being opened.
 */
export async function viewAsTargetFor(
  session: SessionRow,
): Promise<{target: UserRow; info: ViewAsInfo} | null> {
  const token = (await cookies()).get(VIEW_AS_COOKIE)?.value;
  if (!token) return null;

  const bag = await headers();
  // Belt and braces: a server action is never run as the other person, even
  // if one were ever to get past the middleware with a stamp.
  if (bag.has('next-action')) return null;

  const secret = getEnv().SESSION_SECRET;
  if (!(await isViewAsStamp(secret, token, bag.get(VIEW_AS_STAMP_HEADER)))) return null;

  const check = await verifyViewAsToken(secret, token);
  if (!check.ok || !claimsMatch(check.claims, session)) return null;

  const target = await prisma.user.findUnique({
    where: {id: check.claims.targetId},
    include: TARGET_INCLUDE,
  });
  if (!target || viewAsRefusal(adminOf(session.user), target)) return null;

  await recordPage(check.claims, bag);

  return {
    target,
    info: {
      adminId: session.user.id,
      adminLoginId: session.user.loginId,
      adminName: session.user.faculty?.name ?? session.user.loginId,
      expiresAt: new Date(check.claims.expiresAt * 1000).toISOString(),
    },
  };
}

/**
 * One audit row per page opened (spec §12.4 "all actions logged"). Not for
 * prefetches — the router asks for pages nobody opened — and not for the
 * API's own reads, which a page makes on its own behalf (the search box asks
 * on every keystroke); exports record themselves.
 */
async function recordPage(claims: ViewAsClaims, bag: Headers): Promise<void> {
  const path = bag.get(VIEW_AS_PATH_HEADER);
  if (!path || path.startsWith('/api/')) return;
  if (bag.get('next-router-prefetch') === '1') return;

  const {ip} = await requestContext().catch(() => ({ip: null}));
  await audit({
    actorId: claims.adminId,
    action: AUDIT.viewAsPage,
    entity: 'User',
    entityId: claims.targetId,
    after: {path},
    ip,
  });
}

/** True when the browser still carries a view-as cookie the server saw. */
export async function viewAsCookiePresent(): Promise<boolean> {
  return Boolean((await cookies()).get(VIEW_AS_COOKIE)?.value);
}

/**
 * Whose ticket this request carries, for the exit and refusal routes' audit
 * rows: signature and session must match; the clock is not asked, so the row
 * for pressing Exit a minute after it ran out still names the super admin.
 */
export async function viewAsClaimsForAudit(): Promise<ViewAsClaims | null> {
  const token = (await cookies()).get(VIEW_AS_COOKIE)?.value;
  if (!token) return null;
  const check = await readViewAsToken(getEnv().SESSION_SECRET, token);
  if (!check.ok) return null;
  const session = await readSession();
  if (!session || !claimsMatch(check.claims, session)) return null;
  return check.claims;
}

// ---------------------------------------------------------------------------
// Starting
// ---------------------------------------------------------------------------

export interface ViewAsCandidate {
  userId: string;
  loginId: string;
  name: string;
  role: 'STUDENT' | 'FACULTY' | 'SUPER_ADMIN';
  student: {standardNumber: number; streamName: string; division: string} | null;
  /** Why this account cannot be viewed as, or null when it can. */
  refusal: ViewAsRefusal | null;
}

/**
 * The account a super admin typed (a PRN or a faculty ID) or picked from a
 * list, described for the start screen. Null when there is no such account.
 */
export async function findViewAsCandidate(
  admin: {id: string; role: Role; status?: 'ACTIVE' | 'BLOCKED'},
  by: {userId: string} | {loginId: string},
): Promise<ViewAsCandidate | null> {
  const user =
    'userId' in by
      ? await prisma.user.findUnique({where: {id: by.userId}, include: TARGET_INCLUDE})
      : await prisma.user.findFirst({
          where: {loginId: {equals: by.loginId.trim(), mode: 'insensitive'}},
          include: TARGET_INCLUDE,
        });
  if (!user || user.deletedAt) return null;

  return {
    userId: user.id,
    loginId: user.loginId,
    name: user.student?.fullName ?? user.faculty?.name ?? user.loginId,
    role: user.role,
    student: user.student
      ? {
          standardNumber: user.student.stream.standard.number,
          streamName: user.student.stream.name,
          division: user.student.division,
        }
      : null,
    refusal: viewAsRefusal(adminOf({...admin, status: admin.status ?? 'ACTIVE'}), user),
  };
}

export type StartViewAsResult = {ok: true; href: string} | {ok: false; reason: ViewAsRefusal};

/**
 * Starts viewing as `targetId`: checks again, signs a ticket bound to the
 * super admin's own session, sets it as an httpOnly cookie and audits it.
 *
 * The ticket lives an hour, and never past the session it was started from.
 */
export async function startViewAs(targetId: string): Promise<StartViewAsResult> {
  const session = await readSession();
  if (!session || session.user.deletedAt) return {ok: false, reason: 'notAllowed'};

  const admin = adminOf(session.user);
  const target = await prisma.user.findUnique({
    where: {id: targetId},
    select: {id: true, role: true, status: true, deletedAt: true, loginId: true},
  });
  const refusal = viewAsRefusal(admin, target);
  if (refusal || !target) return {ok: false, reason: refusal ?? 'notFound'};

  const now = Math.floor(Date.now() / 1000);
  const expiresAt = Math.min(
    now + VIEW_AS_TTL_SECONDS,
    Math.floor(session.expiresAt.getTime() / 1000),
  );
  if (expiresAt <= now) return {ok: false, reason: 'notAllowed'};

  const token = await signViewAsToken(getEnv().SESSION_SECRET, {
    adminId: session.user.id,
    sessionId: session.id,
    targetId: target.id,
    startedAt: now,
    expiresAt,
  });

  (await cookies()).set(VIEW_AS_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: isProduction(),
    path: '/',
    expires: new Date(expiresAt * 1000),
  });

  const {ip} = await requestContext();
  await audit({
    actorId: session.user.id,
    action: AUDIT.viewAsStart,
    entity: 'User',
    entityId: target.id,
    after: {
      loginId: target.loginId,
      role: target.role,
      expiresAt: new Date(expiresAt * 1000).toISOString(),
    },
    ip,
  });

  return {ok: true, href: homePathFor(target.role)};
}
