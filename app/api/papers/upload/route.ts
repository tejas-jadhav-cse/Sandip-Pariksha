import {createPaperImport} from '@/lib/live/paper-import';
import {refuseCrossSite, userForAction} from '@/lib/http';
import {UnreadableFileError} from '@/lib/importers/table';

/**
 * Uploading a fixed paper workbook (§13.3, spec §0.8).
 *
 * A route handler rather than a server action for the same reason the
 * question-bank upload is one (D-35): an action's body is capped at a couple
 * of megabytes and a paper workbook is bigger than that.
 *
 * Nothing is created here. The file is stored and previewed against the
 * stream's blueprint; the paper exists only when a teacher presses Create on
 * the review screen.
 */

const MAX_BYTES = 25 * 1024 * 1024;

export async function POST(request: Request): Promise<Response> {
  const crossSite = refuseCrossSite(request);
  if (crossSite) return crossSite;

  const {user, refusal} = await userForAction('liveExam.manage');
  if (refusal) return refusal;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json(
      {ok: false, code: 'unreadable', message: 'That upload could not be read'},
      {status: 400},
    );
  }

  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return Response.json(
      {ok: false, code: 'no-file', message: 'Choose a paper workbook first'},
      {status: 400},
    );
  }
  if (file.size > MAX_BYTES) {
    return Response.json(
      {ok: false, code: 'too-large', message: 'That workbook is larger than 25 MB'},
      {status: 413},
    );
  }

  try {
    const job = await createPaperImport(
      user.id,
      file.name,
      new Uint8Array(await file.arrayBuffer()),
    );

    return Response.json({
      ok: true,
      id: job.id,
      title: job.preview.cover?.title ?? '',
      items: job.preview.items.length,
      errors: job.preview.errors.length,
      sections: job.preview.sections,
      coverProblems: job.preview.coverProblems,
      valid: job.preview.ok,
    });
  } catch (error) {
    if (error instanceof UnreadableFileError) {
      return Response.json(
        {ok: false, code: 'unreadable', message: error.message},
        {status: 400},
      );
    }
    throw error;
  }
}
