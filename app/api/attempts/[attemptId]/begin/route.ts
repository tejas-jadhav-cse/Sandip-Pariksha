import {beginAttempt} from '@/lib/attempts/exam';
import {refuseCrossSite, userForAction} from '@/lib/http';

/**
 * Start on the instructions page: the paper's clock starts now (UI review,
 * 19 Dec 2026).
 *
 * A route handler like the rest of the exam API (spec §0.8). Idempotent: a
 * second call keeps the first deadline, so a double click, a retry or a
 * second tab cannot buy time. The questions themselves are not in the reply —
 * the page is refreshed and the server draws the paper, the same way a reload
 * would.
 */
export async function POST(
  request: Request,
  {params}: {params: Promise<{attemptId: string}>},
): Promise<Response> {
  const crossSite = refuseCrossSite(request);
  if (crossSite) return crossSite;

  const {user, refusal} = await userForAction('tests.take');
  if (refusal) return refusal;

  const {attemptId} = await params;
  const outcome = await beginAttempt(user, attemptId);

  if (!outcome.ok) {
    const status = outcome.reason === 'gone' ? 404 : 409;
    return Response.json(outcome, {status});
  }
  return Response.json(outcome);
}
