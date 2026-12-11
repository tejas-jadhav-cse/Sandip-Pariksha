import {requireUser} from '@/lib/auth/current-user';
import {READABLE} from '@/lib/roadmaps/readable';
import {prisma} from '@/lib/prisma';
import {can} from '@/lib/rbac';
import {roadmapKeys} from '@/lib/roadmaps/storage';
import {getObject} from '@/lib/s3';
import {subjectForCourse} from '@/lib/structure/subject';

/**
 * The two whole-poster files (M10A §10).
 *
 * `?as=download` — the poster on one tall page, which is right on a screen.
 * `?as=print`    — the poster across A4 landscape sheets, cut where no card
 *                  crosses, for reading on paper.
 *
 * Served through the app rather than by a signed storage URL so the session
 * and the subject are checked on every request (D-33): the files are not
 * secret, but "anyone with the link" is not a rule anybody chose.
 */
export async function GET(
  request: Request,
  {params}: {params: Promise<{assetId: string}>},
): Promise<Response> {
  const {assetId} = await params;
  const user = await requireUser(`/s/roadmap/${assetId}`);
  if (!can(user, 'roadmaps.read')) {
    return Response.json({ok: false, message: 'Not allowed'}, {status: 403});
  }

  const as = new URL(request.url).searchParams.get('as') === 'print' ? 'print' : 'download';

  const courseCode = user.student?.streamCode;
  const course = courseCode
    ? await prisma.stream.findUnique({where: {code: courseCode}, select: {id: true}})
    : null;
  const subject = course ? await subjectForCourse(course.id) : null;

  const row = await prisma.roadmapAsset.findFirst({
    where: {id: assetId, ...READABLE, ...(subject ? {subjectId: subject.id} : {})},
    select: {id: true, revision: true, pdfKey: true, printPdfKey: true, chapterId: true},
  });
  if (!row) return new Response('Not found', {status: 404});

  // The column says whether the file was made; the **key** is derived from
  // the id and the revision (D-91), so a request can never be talked into
  // reading another asset's object even if a column were wrong.
  if (!(as === 'print' ? row.printPdfKey : row.pdfKey)) {
    return new Response('Not found', {status: 404});
  }
  const keys = roadmapKeys(row.id, row.revision);
  const key = as === 'print' ? keys.printPdf : keys.pdf;

  const chapter = row.chapterId
    ? await prisma.chapter.findUnique({where: {id: row.chapterId}, select: {number: true}})
    : null;
  const stem = chapter ? `chapter-${chapter.number}` : 'complete-syllabus';

  let bytes: Uint8Array;
  try {
    bytes = await getObject(key);
  } catch {
    return new Response('Not found', {status: 404});
  }

  return new Response(Buffer.from(bytes), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `${as === 'print' ? 'inline' : 'attachment'}; filename="${stem}-roadmap${as === 'print' ? '-print' : ''}.pdf"`,
      'cache-control': 'private, max-age=300',
    },
  });
}
