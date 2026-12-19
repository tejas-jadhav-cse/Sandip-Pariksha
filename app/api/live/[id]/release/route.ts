import {releaseReservedQuestions} from '@/lib/live/reserved';
import {refuseCrossSite, userForAction} from '@/lib/http';

/**
 * "Release these questions to the practice bank" (D-62).
 *
 * One way, and only after the exam. The opposite choice — keep them
 * reserved — is the default and needs no endpoint, because it is what
 * happens when nobody presses anything.
 */
export async function POST(
  request: Request,
  {params}: {params: Promise<{id: string}>},
): Promise<Response> {
  const crossSite = refuseCrossSite(request);
  if (crossSite) return crossSite;

  const {user, refusal} = await userForAction('liveExam.manage');
  if (refusal) return refusal;

  const {id} = await params;
  const result = await releaseReservedQuestions(user, id);
  if (!result.ok) {
    return Response.json(result, {status: result.reason === 'not-found' ? 404 : 409});
  }

  return Response.json(result);
}
