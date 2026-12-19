import {type CurrentUser, getCurrentUser} from './auth/current-user';
import {type Action, can} from './rbac';
import {AUDIT, audit} from './audit';
import {requestContext} from './auth/session';

/**
 * Cross-site protection and the capability check for route handlers (spec §16).
 *
 * Next's server actions carry their own origin check; a route handler does
 * not, so every one of ours that changes something has to ask for itself.
 *
 * The rule is the simple one: a browser always sends `Origin` on a POST, and
 * it has to name a host we answer on. Behind Caddy that is the public host in
 * `Host`, which is also what `APP_URL` says, so both are accepted.
 */

function allowedHosts(request: Request): Set<string> {
  const hosts = new Set<string>();

  const host = request.headers.get('host');
  if (host) hosts.add(host.toLowerCase());

  const appUrl = process.env.APP_URL;
  if (appUrl) {
    try {
      hosts.add(new URL(appUrl).host.toLowerCase());
    } catch {
      // A malformed APP_URL is a deployment problem, not a request problem.
    }
  }

  return hosts;
}

/** A refusal to return, or null when the request may go ahead. */
export function refuseCrossSite(request: Request): Response | null {
  const origin = request.headers.get('origin');
  if (!origin) {
    return Response.json(
      {ok: false, message: 'That request did not come from a page'},
      {status: 403},
    );
  }

  let host: string;
  try {
    host = new URL(origin).host.toLowerCase();
  } catch {
    return Response.json(
      {ok: false, message: 'That request did not come from a page'},
      {status: 403},
    );
  }

  if (!allowedHosts(request).has(host)) {
    return Response.json(
      {ok: false, message: 'That request came from another site'},
      {status: 403},
    );
  }

  return null;
}

/**
 * The capability check, in the shape a route handler can answer with.
 *
 * `requireAction` redirects or throws, which is right for a page and wrong
 * here: a `fetch` wants a status and a sentence, not a sign-in page it cannot
 * parse as JSON.
 */
export async function userForAction(
  action: Action,
): Promise<{user: CurrentUser; refusal?: never} | {user?: never; refusal: Response}> {
  const user = await getCurrentUser();

  if (!user || user.status === 'BLOCKED') {
    return {refusal: Response.json({ok: false, message: 'Sign in first'}, {status: 401})};
  }
  if (!can(user, action)) {
    return {refusal: Response.json({ok: false, message: 'Not allowed'}, {status: 403})};
  }

  return {user};
}

/**
 * One audit row per export, naming what left the system and for whom (spec
 * §16: "exports audited"; SECURITY.md A09, closed in Phase 2 G4). Awaited
 * before the file is sent, and never fails the download (`audit` logs a
 * write it could not make).
 */
export async function auditExport(
  user: CurrentUser,
  what: string,
  entity: string,
  entityId: string | null,
  detail: Record<string, string | number | boolean | null> = {},
): Promise<void> {
  const {ip} = await requestContext().catch(() => ({ip: null}));
  await audit({
    // Viewing as someone, the file still went to the super admin: the row
    // names them, and whose view it was taken from.
    actorId: user.viewAs?.adminId ?? user.id,
    action: AUDIT.dataExported,
    entity,
    entityId,
    after: user.viewAs ? {what, ...detail, viewAsUserId: user.id} : {what, ...detail},
    ip: ip ?? null,
  });
}
