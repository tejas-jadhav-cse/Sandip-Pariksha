import {z} from 'zod';
import {READABLE} from '@/lib/roadmaps/readable';
import {requireUser} from '@/lib/auth/current-user';
import {can} from '@/lib/rbac';
import {prisma} from '@/lib/prisma';
import {creditsBoxFromJson} from '@/lib/roadmaps/credits';
import {buildRegionPdf} from '@/lib/roadmaps/print';
import {roadmapKeys} from '@/lib/roadmaps/storage';
import {getObject} from '@/lib/s3';
import {subjectForCourse} from '@/lib/structure/subject';

/**
 * "Print this view" (M10A §10, owner's decision).
 *
 * The rectangle a student has on the whiteboard, on one sheet of A4, turned
 * portrait or landscape to suit its shape. This is the print a student
 * actually wants: the branch they are revising, as large as a sheet allows.
 *
 * Made here rather than in the browser. The page is cross-origin and
 * sandboxed, so nothing on our side can read its pixels — and the window's
 * own print dialog would paginate a 7,900px frame however it liked. Cropping
 * the raster the ingest already stored answers it in milliseconds, and what
 * comes out is pixel-for-pixel what was on screen.
 */

const Region = z.object({
  x: z.coerce.number().finite(),
  y: z.coerce.number().finite(),
  w: z.coerce.number().finite().positive(),
  h: z.coerce.number().finite().positive(),
});

export async function GET(
  request: Request,
  {params}: {params: Promise<{assetId: string}>},
): Promise<Response> {
  const {assetId} = await params;
  const user = await requireUser(`/s/roadmap/${assetId}`);
  if (!can(user, 'roadmaps.read')) {
    return Response.json({ok: false, message: 'Not allowed'}, {status: 403});
  }

  const url = new URL(request.url);
  const parsed = Region.safeParse({
    x: url.searchParams.get('x'),
    y: url.searchParams.get('y'),
    w: url.searchParams.get('w'),
    h: url.searchParams.get('h'),
  });
  if (!parsed.success) {
    return Response.json({ok: false, message: 'Which part of the roadmap?'}, {status: 400});
  }

  // Scoped the same way the viewer is: a student reads their own subject's
  // roadmaps, and an id in a URL is guessable (D-89).
  const courseCode = user.student?.streamCode;
  const course = courseCode
    ? await prisma.stream.findUnique({where: {code: courseCode}, select: {id: true}})
    : null;
  const subject = course ? await subjectForCourse(course.id) : null;

  const row = await prisma.roadmapAsset.findFirst({
    where: {
      id: assetId,
      ...READABLE,
      // Faculty and the super admin may print any subject's; a student only
      // their own course's.
      ...(subject ? {subjectId: subject.id} : {}),
    },
    select: {
      id: true,
      revision: true,
      width: true,
      height: true,
      chapterId: true,
      searchText: true,
    },
  });
  if (!row) return new Response('Not found', {status: 404});

  const chapter = row.chapterId
    ? await prisma.chapter.findUnique({
        where: {id: row.chapterId},
        select: {number: true, name: true},
      })
    : null;

  const keys = roadmapKeys(row.id, row.revision);
  let raster: Uint8Array;
  try {
    raster = await getObject(keys.raster);
  } catch {
    // A roadmap rendered before the raster was kept. Re-upload re-renders it.
    return Response.json(
      {
        ok: false,
        message: 'This roadmap has no printable copy yet. Ask your teacher to re-upload it.',
      },
      {status: 409},
    );
  }

  const printed = await buildRegionPdf({
    raster,
    width: row.width,
    height: row.height,
    creditsBox: creditsBoxFromJson(row.searchText),
    title: chapter ? `Chapter ${chapter.number} · ${chapter.name}` : 'Complete syllabus',
    region: parsed.data,
  });

  return new Response(Buffer.from(printed.bytes), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename="roadmap-view.pdf"`,
      // One student's chosen rectangle. Nothing downstream should keep it.
      'cache-control': 'private, no-store',
    },
  });
}
