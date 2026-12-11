import {RoadmapKind} from '@prisma/client';
import {refuseCrossSite, userForAction} from '@/lib/http';
import {prisma} from '@/lib/prisma';
import {uploadRoadmap} from '@/lib/roadmaps/service';

/**
 * Uploading one poster (M10A §7.4, D-35).
 *
 * A route handler rather than a server action because it carries two files,
 * one of them a few megabytes, and because the faculty screen uploads them
 * one at a time so it can show progress per file rather than a single bar
 * for fourteen.
 *
 * Both files are required. The PDF is the archival copy students download
 * (R-2); the HTML is where the structure comes from (D-75), and a poster
 * without it would make a row that can never become a roadmap.
 */

export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  const crossSite = refuseCrossSite(request);
  if (crossSite) return crossSite;

  const {user, refusal} = await userForAction('content.manage');
  if (refusal || !user) return refusal ?? new Response(null, {status: 403});

  const form = await request.formData().catch(() => null);
  if (!form)
    return Response.json({ok: false, message: 'That upload could not be read'}, {status: 400});

  const pdf = form.get('pdf');
  const html = form.get('html');
  const streamId = String(form.get('streamId') ?? '');
  const kindRaw = String(form.get('kind') ?? '');
  const chapterId = String(form.get('chapterId') ?? '') || null;
  const title = String(form.get('title') ?? '').trim();

  if (!(pdf instanceof File) || !(html instanceof File)) {
    return Response.json(
      {ok: false, message: 'Send the poster’s PDF and its HTML together'},
      {status: 400},
    );
  }

  const kind = kindRaw === 'COMPLETE' ? RoadmapKind.COMPLETE : RoadmapKind.CHAPTER;

  const stream = await prisma.stream.findUnique({where: {id: streamId}, select: {id: true}});
  if (!stream) return Response.json({ok: false, message: 'No such stream'}, {status: 404});

  if (kind === RoadmapKind.CHAPTER) {
    const chapter = await prisma.chapter.findFirst({
      where: {id: chapterId ?? '', streamId},
      select: {id: true},
    });
    if (!chapter) {
      return Response.json(
        {ok: false, message: 'That chapter is not in this stream'},
        {status: 400},
      );
    }
  }

  const outcome = await uploadRoadmap(user, {
    streamId,
    kind,
    chapterId: kind === RoadmapKind.CHAPTER ? chapterId : null,
    title: title || pdf.name.replace(/\.pdf$/i, ''),
    pdf: new Uint8Array(await pdf.arrayBuffer()),
    html: new Uint8Array(await html.arrayBuffer()),
  });

  if (!outcome.ok) {
    const message = {
      'no-html': 'That poster has no HTML export, which is where the structure is read from.',
      'not-a-pdf': 'That file is not a PDF.',
      'too-big': 'That PDF is larger than 60 MB.',
      'no-chapter': 'Choose which chapter this poster belongs to.',
    }[outcome.reason];
    return Response.json({ok: false, message}, {status: 400});
  }

  return Response.json(outcome, {status: 202});
}
