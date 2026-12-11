import {userForAction} from '@/lib/http';
import {prisma} from '@/lib/prisma';
import {getObject} from '@/lib/s3';

/**
 * The whole poster, small — the review screen's backdrop and the viewer's
 * navigator (§7.3).
 *
 * Streamed through the app behind an auth check rather than served from a
 * public bucket URL (D-33), like every other uploaded file here.
 */

export async function GET(
  _request: Request,
  {params}: {params: Promise<{docId: string}>},
): Promise<Response> {
  const {user, refusal} = await userForAction('roadmaps.read');
  if (refusal || !user) return refusal ?? new Response(null, {status: 403});

  const {docId} = await params;
  const document = await prisma.roadmapDocument.findUnique({
    where: {id: docId},
    select: {minimapKey: true, status: true, revision: true},
  });
  if (!document?.minimapKey) {
    return Response.json({ok: false, message: 'Not ready yet'}, {status: 404});
  }
  if (document.status !== 'LIVE' && user.role === 'STUDENT') {
    return Response.json({ok: false, message: 'Not published yet'}, {status: 404});
  }

  const bytes = await getObject(document.minimapKey);

  return new Response(bytes as unknown as BodyInit, {
    headers: {
      'content-type': 'image/webp',
      // The revision is in the key, so this can never be a stale tile of a
      // newer poster (D-79).
      'cache-control': 'private, max-age=31536000, immutable',
      etag: `"${docId}-r${document.revision}-minimap"`,
    },
  });
}
