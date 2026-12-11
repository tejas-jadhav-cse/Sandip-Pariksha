import sharp from 'sharp';
import {userForAction} from '@/lib/http';
import {prisma} from '@/lib/prisma';
import {documentForViewer} from '@/lib/roadmaps/access';
import {cropKey, rasterKey} from '@/lib/roadmaps/storage';
import {getObject, putObject} from '@/lib/s3';

/**
 * One node's card, cut out of the poster (M10A §7.3).
 *
 * The drawer shows the card as it is printed rather than re-typing what it
 * says, which is the whole point of building this from posters: the words,
 * the diagram and the colour are the creators' (R-3).
 *
 * Cut on first request and kept. A chapter poster has 141 nodes and most are
 * never opened, so cutting them all at ingest would be minutes of work for
 * images nobody looks at.
 */

/** Air around the card, in the document's own coordinates. */
const PADDING = 10;
/** Wide enough for a 380px drawer on a 2× screen. */
const MAX_WIDTH = 760;

export async function GET(request: Request, {params}: {params: Promise<{docId: string}>}) {
  const {user, refusal} = await userForAction('roadmaps.read');
  if (refusal || !user) return refusal ?? new Response(null, {status: 403});

  const {docId} = await params;
  const nodeKey = new URL(request.url).searchParams.get('node');
  if (!nodeKey) return new Response(null, {status: 400});

  const document = await documentForViewer(user, docId);
  if (!document) return new Response(null, {status: 404});

  const node = await prisma.roadmapNode.findUnique({
    where: {documentId_key: {documentId: docId, key: nodeKey}},
    select: {box: true},
  });
  if (!node) return new Response(null, {status: 404});

  const cacheKey = cropKey(docId, document.revision, nodeKey);
  const headers = {
    'content-type': 'image/webp',
    'cache-control': 'private, max-age=31536000, immutable',
    etag: `"${docId}-r${document.revision}-crop"`,
  };

  try {
    const cached = await getObject(cacheKey);
    return new Response(cached as unknown as BodyInit, {headers});
  } catch {
    // Not cut yet.
  }

  let poster: Uint8Array;
  try {
    poster = await getObject(rasterKey(docId, document.revision));
  } catch {
    // A poster ingested before crops existed has no stored raster. The
    // drawer copes without the picture rather than showing a broken one.
    return new Response(null, {status: 404});
  }

  const image = sharp(poster, {limitInputPixels: false});
  const meta = await image.metadata();
  // The stored poster may have been shrunk to fit webp's limits, so the
  // scale is read off the file rather than assumed to be `tileScale`.
  const scale = (meta.width ?? document.imageWidth) / document.width;

  const box = node.box as {x: number; y: number; w: number; h: number};
  const left = Math.max(0, Math.round((box.x - PADDING) * scale));
  const top = Math.max(0, Math.round((box.y - PADDING) * scale));
  const width = Math.min(Math.round((box.w + PADDING * 2) * scale), (meta.width ?? 1) - left);
  const height = Math.min(Math.round((box.h + PADDING * 2) * scale), (meta.height ?? 1) - top);
  if (width <= 0 || height <= 0) return new Response(null, {status: 404});

  const crop = await image
    .extract({left, top, width, height})
    .resize({width: Math.min(width, MAX_WIDTH), withoutEnlargement: true})
    .webp({quality: 82})
    .toBuffer();

  await putObject(cacheKey, crop, 'image/webp').catch(() => undefined);

  return new Response(crop as unknown as BodyInit, {headers});
}
