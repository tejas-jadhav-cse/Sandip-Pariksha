import {z} from 'zod';
import {type ExamSaveInput, saveExamAnswers} from '@/lib/attempts/exam';
import {refuseCrossSite, userForAction} from '@/lib/http';

/**
 * Autosave for the exam screen (spec §10.2, §0.8).
 *
 * A route handler rather than a server action, for two reasons that both
 * matter in an exam hall. It is called every ten seconds per student, and at
 * 300 students that is a lot of action round trips; and the client flushes its
 * IndexedDB buffer with `fetch` on reconnect, where a `keepalive` request is
 * the only thing that still works while the page is going away.
 *
 * It is last-write-wins and idempotent on purpose: the same answer arrives
 * more than once as a matter of course.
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
    .min(1)
    // A whole section's worth in one flush, no more: a buffer that has been
    // tampered with should not be able to ask for the whole paper at once.
    .max(40),
});

export async function POST(
  request: Request,
  {params}: {params: Promise<{attemptId: string}>},
): Promise<Response> {
  const crossSite = refuseCrossSite(request);
  if (crossSite) return crossSite;

  const {user, refusal} = await userForAction('tests.take');
  if (refusal) return refusal;

  const parsed = body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ok: false, message: 'That save could not be read'}, {status: 400});
  }

  const {attemptId} = await params;
  const outcome = await saveExamAnswers(user, attemptId, parsed.data.answers as ExamSaveInput[]);

  if (!outcome.ok) {
    // "Closed" is not an error the student caused: their paper was submitted,
    // by the deadline job or by a teacher, while this save was in flight.
    // 425 "too early": the paper exists but its clock has not started.
    const status =
      outcome.reason === 'closed' ? 409 : outcome.reason === 'not-begun' ? 425 : 404;
    return Response.json({ok: false, reason: outcome.reason}, {status});
  }

  return Response.json(outcome);
}
