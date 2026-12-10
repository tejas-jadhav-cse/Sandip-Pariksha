import {SubmitReason} from '@prisma/client';
import {z} from 'zod';
import {type ExamSaveInput, expireIfDue, saveExamAnswers} from '@/lib/attempts/exam';
import {finishAttempt} from '@/lib/attempts/service';
import {refuseCrossSite, userForAction} from '@/lib/http';

/**
 * Submitting the paper (spec §9.3, §10.1).
 *
 * The last answers ride along with the submit. A student who types into Q7.3
 * and presses Submit within the autosave debounce would otherwise lose that
 * answer to a race they cannot see — so the flush and the close are one call,
 * in that order, and the close happens even if the flush is refused.
 */

const answer = z.discriminatedUnion('kind', [
  z.object({kind: z.literal('text'), value: z.string().max(20_000)}),
  z.object({kind: z.literal('bool'), value: z.boolean()}),
  z.object({kind: z.literal('choice'), indexes: z.array(z.number().int().min(0).max(25)).max(6)}),
  z.object({kind: z.literal('match'), rightIndex: z.number().int().min(0).max(25)}),
  z.object({kind: z.literal('none')}),
]);

const body = z.object({
  answers: z
    .array(
      z.object({
        questionId: z.string().min(1).max(64),
        answer: answer.optional(),
        markedReview: z.boolean().optional(),
        visited: z.boolean().optional(),
        timeSpentS: z.number().int().min(0).max(86_400).optional(),
      }),
    )
    .max(40)
    .optional(),
});

export async function POST(
  request: Request,
  {params}: {params: Promise<{attemptId: string}>},
): Promise<Response> {
  const crossSite = refuseCrossSite(request);
  if (crossSite) return crossSite;

  const {user, refusal} = await userForAction('tests.take');
  if (refusal) return refusal;

  const {attemptId} = await params;

  // If the clock already ran out, this closes as TIMER and the answers below
  // are refused — pressing Submit after the deadline does not reopen a paper
  // or relabel how it ended (D-55).
  await expireIfDue(user, attemptId);

  const parsed = body.safeParse(await request.json().catch(() => ({})));
  const pending = parsed.success ? (parsed.data.answers ?? []) : [];

  if (pending.length > 0) {
    await saveExamAnswers(user, attemptId, pending as ExamSaveInput[]);
  }

  const result = await finishAttempt(user, attemptId, SubmitReason.USER);
  if (!result) {
    // Already closed — by the deadline job, or by a second click. Either way
    // the paper is in, and the screen should go to the result.
    return Response.json({ok: true, alreadySubmitted: true, attemptId});
  }

  return Response.json({ok: true, alreadySubmitted: false, ...result});
}
