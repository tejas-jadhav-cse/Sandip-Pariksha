import {z} from 'zod';
import {studentContext} from '@/lib/attempts/context';
import {refuseCrossSite, userForAction} from '@/lib/http';
import {saveSessionSummary} from '@/lib/practice/summary';

/**
 * The end of a practice session (v2 §4): its one summary.
 *
 * A route handler, not a server action, because the same post is made by
 * `navigator.sendBeacon` when a student closes the tab mid-session — and a
 * beacon can only send a body to a URL. It arrives as text/plain (a beacon
 * with a JSON content type is not allowed to leave the page), so the body is
 * read as text and parsed here.
 */

const summary = z.object({
  clientId: z.string().min(8).max(64),
  kind: z.enum(['CHAPTER', 'CONCEPT', 'MISTAKES', 'BOOKMARKS', 'TYPE']),
  chapterId: z.string().max(64).nullable(),
  conceptId: z.string().max(64).nullable(),
  startedAt: z.coerce.date(),
  timeTakenS: z.number().min(0).max(86_400),
  results: z
    .array(
      z.object({
        questionId: z.string().min(1).max(64),
        isCorrect: z.boolean(),
        marksAwarded: z.number().min(0).max(10),
      }),
    )
    .min(1)
    .max(60),
});

export async function POST(request: Request): Promise<Response> {
  const crossSite = refuseCrossSite(request);
  if (crossSite) return crossSite;

  const {user, refusal} = await userForAction('tests.take');
  if (refusal) return refusal;

  const text = await request.text().catch(() => '');
  let body: unknown = null;
  try {
    body = JSON.parse(text);
  } catch {
    body = null;
  }
  const parsed = summary.safeParse(body);
  if (!parsed.success) {
    return Response.json({ok: false, message: 'That summary could not be read'}, {status: 400});
  }

  const context = await studentContext(user);
  if (!context || !context.standardIsLive) {
    return Response.json({ok: false, message: 'Not available'}, {status: 403});
  }

  const outcome = await saveSessionSummary(context, parsed.data);
  if (!outcome.ok) return Response.json({ok: false, message: 'Nothing to save'}, {status: 422});
  return Response.json({ok: true, id: outcome.id});
}
