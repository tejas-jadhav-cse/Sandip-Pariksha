import {VIEW_AS_EXIT_PATH} from './view-as-token';

/**
 * The rules of "view as", as pure functions (spec §6, §12.4).
 *
 * Two questions live here: who may be looked at, and what a request may do
 * while a super admin is looking. Both are asked in more than one place — the
 * start screen, every request on the server, the middleware — so they are
 * written once and tested cell by cell.
 */

// ---------------------------------------------------------------------------
// Who may start, and who may be looked at
// ---------------------------------------------------------------------------

export type ViewAsRefusal = 'notAllowed' | 'notFound' | 'self' | 'superAdmin' | 'blocked';

export interface ViewAsAdmin {
  id: string;
  role: string;
  status?: 'ACTIVE' | 'BLOCKED';
  /** `can(user, 'user.impersonate')`, asked by the caller. */
  mayImpersonate: boolean;
}

export interface ViewAsTarget {
  id: string;
  role: string;
  status: string;
  deletedAt: Date | null;
}

/**
 * Null when `admin` may look at `target`, else why not.
 *
 * Only a super admin, only an active student or teacher, never another super
 * admin and never a deleted account. A blocked account is refused too: its
 * owner cannot sign in, so there is nothing they "see" to look at.
 */
export function viewAsRefusal(
  admin: ViewAsAdmin | null,
  target: ViewAsTarget | null,
): ViewAsRefusal | null {
  if (
    !admin ||
    admin.role !== 'SUPER_ADMIN' ||
    admin.status === 'BLOCKED' ||
    !admin.mayImpersonate
  ) {
    return 'notAllowed';
  }
  if (!target || target.deletedAt) return 'notFound';
  if (target.id === admin.id) return 'self';
  if (target.role === 'SUPER_ADMIN') return 'superAdmin';
  if (target.role !== 'STUDENT' && target.role !== 'FACULTY') return 'notFound';
  if (target.status !== 'ACTIVE') return 'blocked';
  return null;
}

// ---------------------------------------------------------------------------
// What a request may do
// ---------------------------------------------------------------------------

/**
 * What the middleware knows about the ticket on a request:
 *   absent   no view-as cookie
 *   active   signed by us, not expired, and bound to the session cookie
 *            this same request carries
 *   stale    anything else: forged, expired, or from an older session
 */
export type ViewAsTokenState = 'absent' | 'active' | 'stale';

/**
 * What the middleware does with a request:
 *   none    nothing — no view-as here
 *   clear   drop the cookie (from this request and from the browser) and
 *           carry on as the super admin themselves
 *   read    let it through, stamped as read-only, so the server shows the
 *           other person
 *   exit    let it through unstamped: the one write allowed, ending view-as
 *   block   refuse it: a write while viewing as someone
 *   deny    refuse it: a read that must not happen even read-only
 */
export type ViewAsDecision = 'none' | 'clear' | 'read' | 'exit' | 'block' | 'deny';

/** The only methods that may run while viewing as someone. */
const READ_METHODS = new Set(['GET', 'HEAD']);

/**
 * Reads refused outright while viewing as someone. Login slips carry freshly
 * issued passwords in plain text, and the only person who may ever see them
 * is the teacher who issued them (spec §13.6).
 */
export const VIEW_AS_DENIED_READS = ['/api/students/slips/'] as const;

/**
 * Opening a sign-in page ends view-as. Someone there means to become someone,
 * and it is the way out when the super admin's own session has gone (signed
 * out on another device, say): without it every write, the sign-in itself
 * included, would be refused until the ticket ran out.
 */
export const VIEW_AS_ENDS_AT = ['/login', '/sa/login'] as const;

export function viewAsDecision(input: {
  method: string;
  pathname: string;
  state: ViewAsTokenState;
}): ViewAsDecision {
  const method = input.method.toUpperCase();
  const {pathname, state} = input;

  if (state === 'absent') return 'none';
  if (state === 'stale') return 'clear';

  if (pathname === VIEW_AS_EXIT_PATH && method === 'POST') return 'exit';

  // Fail closed: anything that is not plainly a read is a write. Server
  // actions are POSTs (with a `Next-Action` header), and so is every route
  // handler that changes something.
  if (!READ_METHODS.has(method)) return 'block';

  if (VIEW_AS_ENDS_AT.some((path) => pathname === path)) return 'clear';
  // Checked on the decoded path too: `/api/students/%73lips/…` is the same
  // route to the router and must be the same refusal here.
  const decoded = decodedPath(pathname);
  if (
    decoded === null ||
    VIEW_AS_DENIED_READS.some((prefix) => pathname.startsWith(prefix) || decoded.startsWith(prefix))
  ) {
    return 'deny';
  }
  return 'read';
}

function decodedPath(pathname: string): string | null {
  try {
    return decodeURIComponent(pathname);
  } catch {
    return null;
  }
}

/**
 * Pages that stay closed while viewing as someone: the board-style exam
 * screen and the live lobby with its instructions (`app/s/(exam)`).
 *
 * They are not pages to look at but machines: opening one starts integrity
 * tracking and full screen, autosaves answers every few seconds, joins the
 * live-exam socket. Every one of those writes would be refused anyway; a
 * paper that silently fails to save is a worse thing to show than a plain
 * "not in view-as". The results and review pages stay open.
 */
const EXAM_PAGE = /^\/s\/(exam|live)\/[^/]+/;

export function isViewAsClosedPath(path: string): boolean {
  return EXAM_PAGE.test(path);
}
