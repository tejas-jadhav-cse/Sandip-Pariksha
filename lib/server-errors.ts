import {randomUUID} from 'node:crypto';
import {prisma} from './prisma';
import {logger, redactText} from './logger';

/**
 * Unhandled server errors, kept where the super admin can see them (Phase 2
 * §G4.5, DECISIONS.md D-135).
 *
 * Every unhandled error in the web app (Next's `onRequestError`), the
 * live-exam server and the worker lands here: one JSON log line, and one row
 * in `ServerError` for the System page with its route, time and request ID.
 * The table keeps the newest 1,000 rows; older ones are deleted on insert.
 *
 * Two things keep a bad hour from making things worse:
 *
 * - **A per-process budget.** At most 30 rows a minute are written. An error
 *   that repeats on every request would otherwise turn one fault into a
 *   database write per student; past the budget it is still logged.
 * - **It never throws.** Recording an error must not become the next error.
 */

export const SERVER_ERROR_CAP = 1000;
export const BUDGET_PER_MINUTE = 30;
const MESSAGE_MAX = 1000;
const STACK_MAX = 4000;

export interface ServerErrorInput {
  service: 'web' | 'realtime' | 'worker';
  route: string;
  method?: string | null;
  requestId?: string | null;
  digest?: string | null;
  error: unknown;
}

/** Message and stack, as text, shortened, with anything secret-shaped masked. */
export function describeError(error: unknown): {message: string; stack: string | null} {
  let message: string;
  let stack: string | null = null;
  if (error instanceof Error) {
    message = error.message || error.name;
    stack = error.stack ?? null;
  } else if (typeof error === 'string') {
    message = error;
  } else if (error === null || error === undefined) {
    message = '';
  } else {
    try {
      message = JSON.stringify(error) ?? String(error);
    } catch {
      message = String(error);
    }
  }
  return {
    message: redactText(message).slice(0, MESSAGE_MAX) || 'Unknown error',
    stack: stack ? redactText(stack).slice(0, STACK_MAX) : null,
  };
}

/**
 * A request ID we are willing to store: what Caddy generates (a UUID) or
 * anything of the same modest shape. Anything else is replaced, so a caller
 * cannot write arbitrary text into the log through a header.
 */
export function cleanRequestId(value: string | null | undefined): string | null {
  if (!value) return null;
  return /^[A-Za-z0-9._-]{8,64}$/.test(value) ? value : null;
}

/** A fixed-window budget: `take()` is true while this minute has room. */
export function createBudget(perWindow = BUDGET_PER_MINUTE, windowMs = 60_000) {
  let windowStart = 0;
  let used = 0;
  let dropped = 0;
  return {
    take(now = Date.now()): boolean {
      if (now - windowStart >= windowMs) {
        windowStart = now;
        used = 0;
      }
      if (used >= perWindow) {
        dropped += 1;
        return false;
      }
      used += 1;
      return true;
    },
    /** How many were refused since the last call. */
    drainDropped(): number {
      const count = dropped;
      dropped = 0;
      return count;
    },
  };
}

const budget = createBudget();

/**
 * Errors thrown on purpose, which are answers rather than faults. A
 * `ForbiddenError` is how `requireAction` shows a page's "not allowed"
 * screen (lib/auth/current-user.ts); recording it would fill the table with
 * every curious click on a super-admin link. It is logged as a warning.
 * Matched by name, so it holds across module copies and bundles.
 */
export function isExpectedError(error: unknown): boolean {
  return error instanceof Error && error.name === 'ForbiddenError';
}

export async function recordServerError(input: ServerErrorInput): Promise<void> {
  const {message, stack} = describeError(input.error);
  const requestId = cleanRequestId(input.requestId) ?? randomUUID();
  const route = input.route.slice(0, 200);
  const method = input.method?.slice(0, 10) ?? null;
  const digest = input.digest?.slice(0, 64) ?? null;

  if (isExpectedError(input.error)) {
    logger.warn('request.refused', {service: input.service, route, method, requestId, reason: message});
    return;
  }

  logger.error('server.error', {
    service: input.service,
    route,
    method,
    requestId,
    digest,
    error: message,
    stack,
  });

  if (!budget.take()) return;
  const dropped = budget.drainDropped();
  if (dropped > 0) logger.warn('server.error_budget_exceeded', {service: input.service, dropped});

  try {
    await prisma.serverError.create({
      data: {service: input.service, route, method, requestId, digest, message, stack},
    });
    await prisma.$executeRaw`
      DELETE FROM "ServerError" WHERE "id" IN (
        SELECT "id" FROM "ServerError" ORDER BY "at" DESC, "id" DESC OFFSET ${SERVER_ERROR_CAP}
      )`;
  } catch (failure) {
    logger.warn('server.error_not_recorded', {
      requestId,
      reason: failure instanceof Error ? failure.message : String(failure),
    });
  }
}

export interface ServerErrorRow {
  id: string;
  at: Date;
  service: string;
  route: string;
  method: string | null;
  requestId: string | null;
  digest: string | null;
  message: string;
}

export async function recentServerErrors(
  page: number,
  pageSize = 25,
): Promise<{rows: ServerErrorRow[]; total: number; lastDay: number}> {
  try {
    const [rows, total, lastDay] = await Promise.all([
      prisma.serverError.findMany({
        orderBy: [{at: 'desc'}, {id: 'desc'}],
        skip: Math.max(0, page - 1) * pageSize,
        take: pageSize,
        select: {
          id: true,
          at: true,
          service: true,
          route: true,
          method: true,
          requestId: true,
          digest: true,
          message: true,
        },
      }),
      prisma.serverError.count(),
      prisma.serverError.count({where: {at: {gte: new Date(Date.now() - 24 * 3600 * 1000)}}}),
    ]);
    return {rows, total, lastDay};
  } catch {
    return {rows: [], total: 0, lastDay: 0};
  }
}
