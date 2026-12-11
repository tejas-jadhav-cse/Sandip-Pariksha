import {userForAction} from '@/lib/http';
import {documentForViewer} from '@/lib/roadmaps/access';
import {getObject} from '@/lib/s3';

/**
 * The top of a poster, for the chapter cards on `/s/roadmaps` (§7.2).
 *
 * The top is where a poster puts its title and its counts, so it is the part
 * that tells a student which chapter a card is for.
 */

export async function GET(_request: Request, {params}: {params: Promise<{docId: string}>}) {
  const {user, refusal} = await userForAction('roadmaps.read');
  if (refusal || !user) return refusal ?? new Response(null, {status: 403});

  const {docId} = await params;
  const document = await documentForViewer(user, docId);
  if (!document?.thumbKey) return new Response(null, {status: 404});

  const bytes = await getObject(document.thumbKey);

  return new Response(bytes as unknown as BodyInit, {
    headers: {
      'content-type': 'image/webp',
      'cache-control': 'private, max-age=31536000, immutable',
      etag: `"${docId}-r${document.revision}-thumb"`,
    },
  });
}
