import {userForAction} from '@/lib/http';
import {documentForViewer} from '@/lib/roadmaps/access';
import {dziManifestKey} from '@/lib/roadmaps/storage';
import {getObject} from '@/lib/s3';

/**
 * The deep-zoom pyramid (M10A §11).
 *
 * OpenSeadragon asks for `poster.dzi` and then `poster_files/<level>/<x>_<y>`,
 * so the route takes whatever path follows and maps it onto the revision's
 * prefix. The revision is baked into that prefix, which is what makes these
 * safe to cache forever: publishing writes new keys rather than overwriting,
 * so a browser holding last term's tiles can never be served half of each.
 *
 * A poster is a few thousand small files, so this is the hottest route in the
 * app during a revision period. It streams and does not transform.
 */

const ALLOWED = /^[A-Za-z0-9_./-]+$/;

export async function GET(
  _request: Request,
  {params}: {params: Promise<{docId: string; path: string[]}>},
): Promise<Response> {
  const {user, refusal} = await userForAction('roadmaps.read');
  if (refusal || !user) return refusal ?? new Response(null, {status: 403});

  const {docId, path} = await params;
  const tail = path.join('/');

  // The path becomes a storage key, so it is checked rather than trusted: no
  // traversal, no backslashes, nothing but the shape OSD actually asks for.
  if (!ALLOWED.test(tail) || tail.includes('..')) {
    return new Response(null, {status: 400});
  }

  const document = await documentForViewer(user, docId);
  if (!document) return new Response(null, {status: 404});

  const key =
    tail === 'poster.dzi'
      ? dziManifestKey(document.dziPrefix)
      : `${document.dziPrefix}${tail.replace(/^poster/, '')}`;

  let bytes: Uint8Array;
  try {
    bytes = await getObject(key);
  } catch {
    // A tile at the edge of a level may not exist; OSD copes with a 404.
    return new Response(null, {status: 404});
  }

  return new Response(bytes as unknown as BodyInit, {
    headers: {
      'content-type': tail.endsWith('.dzi') ? 'application/xml' : 'image/webp',
      'cache-control': 'private, max-age=31536000, immutable',
      etag: `"${docId}-r${document.revision}-${tail}"`,
    },
  });
}
