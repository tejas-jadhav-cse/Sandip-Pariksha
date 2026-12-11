import {userForAction} from '@/lib/http';
import {prisma} from '@/lib/prisma';
import {getObject} from '@/lib/s3';

/**
 * The poster exactly as it was uploaded (R-2).
 *
 * Never a derived copy: this is the file the creators made, byte for byte,
 * and it is what "Original poster" means on every screen that offers it.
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
    select: {sourceKey: true, status: true, title: true},
  });
  if (!document?.sourceKey) {
    return Response.json({ok: false, message: 'No such poster'}, {status: 404});
  }

  // A student may only read a published one; faculty see their drafts too.
  if (document.status !== 'LIVE' && user.role === 'STUDENT') {
    return Response.json({ok: false, message: 'Not published yet'}, {status: 404});
  }

  const bytes = await getObject(document.sourceKey);
  const name = `${document.title.replace(/[^\w.-]+/g, '-')}.pdf`;

  return new Response(bytes as unknown as BodyInit, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename="${name}"`,
      'cache-control': 'private, max-age=3600',
    },
  });
}
