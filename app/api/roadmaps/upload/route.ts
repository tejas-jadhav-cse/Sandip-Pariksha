import {revalidatePath} from 'next/cache';
import {refuseCrossSite, userForAction} from '@/lib/http';
import {MAX_BUNDLE_BYTES} from '@/lib/roadmaps/bundle';
import {RoadmapUploadError, acceptRoadmapUpload} from '@/lib/roadmaps/service';

/**
 * One roadmap into one chapter (M10A §3).
 *
 * A route handler rather than a server action, for the same two reasons as
 * content upload: spec §0.8 puts file upload here, and an action body is
 * capped at a couple of megabytes while a poster bundle runs to tens
 * (DECISIONS.md D-35).
 *
 * A route handler gets none of Next's own cross-site protection, so it asks
 * for both checks itself before it touches the body (spec §16).
 */
export async function POST(request: Request): Promise<Response> {
  const refusal = refuseCrossSite(request);
  if (refusal) return refusal;

  const {user: me, refusal: notAllowed} = await userForAction('roadmaps.manage');
  if (notAllowed) return notAllowed;

  const formData = await request.formData();

  const subjectId = String(formData.get('subjectId') ?? '');
  if (!subjectId) {
    return Response.json({ok: false, message: 'Choose a subject'}, {status: 400});
  }

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return Response.json(
      {ok: false, message: 'Choose the roadmap’s .html file, or a .zip of its folder'},
      {status: 400},
    );
  }
  if (file.size > MAX_BUNDLE_BYTES) {
    return Response.json(
      {
        ok: false,
        message: `That file is ${Math.round(file.size / 1024 / 1024)} MB; the limit is 50 MB`,
      },
      {status: 413},
    );
  }

  try {
    const accepted = await acceptRoadmapUpload(me.id, {
      subjectId,
      // Empty means the subject's complete-syllabus map, which has no chapter.
      chapterId: String(formData.get('chapterId') ?? '') || null,
      fileName: file.name,
      bytes: new Uint8Array(await file.arrayBuffer()),
    });

    revalidatePath('/f/roadmaps');
    return Response.json({ok: true, ...accepted});
  } catch (error) {
    if (error instanceof RoadmapUploadError) {
      return Response.json({ok: false, message: error.message}, {status: 400});
    }
    throw error;
  }
}
