import {IntegrityType} from '@prisma/client';
import {z} from 'zod';
import {recordIntegrityEvent} from '@/lib/attempts/exam';
import {refuseCrossSite, userForAction} from '@/lib/http';

/**
 * Integrity events (spec §11).
 *
 * The client reports; the server decides. A browser that has been edited not
 * to send these, or one lying about its own warning count, changes nothing
 * about the attempt it cannot reach: the count lives in `IntegrityEvent` and
 * the auto-submit is this route's call, not the page's.
 */

const body = z.object({
  type: z.nativeEnum(IntegrityType),
  durationMs: z
    .number()
    .int()
    .min(0)
    .max(24 * 3600 * 1000)
    .optional(),
  meta: z.record(z.string(), z.unknown()).optional(),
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
    return Response.json({ok: false, message: 'That event could not be read'}, {status: 400});
  }

  const {attemptId} = await params;
  const outcome = await recordIntegrityEvent(user, attemptId, parsed.data);
  if (!outcome) return Response.json({ok: false, reason: 'gone'}, {status: 404});

  return Response.json(outcome);
}
