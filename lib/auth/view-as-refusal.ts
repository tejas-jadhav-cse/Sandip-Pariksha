/**
 * How a write refused by view-as reads in the browser (spec §12.4).
 *
 * A refused server action reaches the page as an Error whose message is the
 * text the refusal route answered with; that text starts with this marker
 * (app/api/view-as/blocked/route.ts). The error pages look for it, so they
 * can say "view-as is read-only" instead of "something went wrong".
 *
 * Its own tiny module because the error pages are client components and
 * should not pull in anything else to answer one question.
 */
export const VIEW_AS_REFUSAL_MARKER = 'view-as-read-only';

export function isViewAsRefusal(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith(VIEW_AS_REFUSAL_MARKER);
}
