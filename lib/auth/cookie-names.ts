/**
 * The names of the app's own cookies, in a module that imports nothing.
 *
 * The root middleware runs on the Edge runtime and cannot load the session
 * module (Prisma, `next/headers`), but it has to read the same cookies — so
 * the names live here and both sides import them.
 */

/** The browser session: 32 random bytes; the database keeps only their hash. */
export const SESSION_COOKIE = 'sujc_session';

/**
 * The super admin's "view as" ticket (spec §6, §12.4): signed, short-lived and
 * bound to the super admin's own session. See lib/auth/view-as-token.ts.
 */
export const VIEW_AS_COOKIE = 'sujc_view_as';
