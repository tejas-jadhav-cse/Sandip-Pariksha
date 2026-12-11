import {NodeStatus} from '@prisma/client';
import {z} from 'zod';
import {refuseCrossSite, userForAction} from '@/lib/http';
import {withinRate} from '@/lib/rate-limit';
import {setNodeStatus} from '@/lib/roadmaps/student';

/**
 * Ticking a topic off (M10A §11).
 *
 * A route handler rather than a server action because the UI updates
 * optimistically and then fires this: a server action would re-render the
 * page under a student who is mid-drag on the map.
 *
 * Idempotent — sending DONE twice is one row either way — so the client may
 * retry a failed write without asking what happened first.
 */

const Body = z.object({
  key: z.string().min(1).max(300),
  status: z.nativeEnum(NodeStatus).nullable(),
});

/** Thirty in ten seconds: fast ticking is normal, a held key is not. */
const LIMIT = 30;
const WINDOW_SECONDS = 10;

export async function PUT(request: Request): Promise<Response> {
  const crossSite = refuseCrossSite(request);
  if (crossSite) return crossSite;

  const {user, refusal} = await userForAction('roadmaps.read');
  if (refusal) return refusal;
  if (!user.student) {
    return Response.json({ok: false, message: 'Only students have progress'}, {status: 403});
  }

  if (!(await withinRate(`roadmap-progress:${user.id}`, LIMIT, WINDOW_SECONDS))) {
    return Response.json({ok: false, message: 'Slow down a moment'}, {status: 429});
  }

  const parsed = Body.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ok: false, message: 'That is not a status'}, {status: 400});
  }

  const result = await setNodeStatus(user, parsed.data.key, parsed.data.status);
  return Response.json(result, {status: result.ok ? 200 : 400});
}
