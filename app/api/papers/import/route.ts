import {refuseCrossSite, userForAction} from '@/lib/http';
import {UnreadableFileError} from '@/lib/importers/table';
import {type FixedKind, PaperError, formProblems, previewPaperUpload} from '@/lib/papers/service';

/**
 * Checking a model paper or PYQ before it is created (D-126).
 *
 * A route handler, not a server action, for the reason the question bank's
 * upload is one (D-35): a workbook and a PDF are bigger than an action's body
 * may be. Nothing is created here — the paper exists when the teacher
 * confirms on the review step.
 */

const MAX_BYTES = 25 * 1024 * 1024;

export async function POST(request: Request): Promise<Response> {
  const crossSite = refuseCrossSite(request);
  if (crossSite) return crossSite;

  const {user, refusal} = await userForAction('papers.manage');
  if (refusal) return refusal;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ok: false, message: 'That upload could not be read'}, {status: 400});
  }

  const text = (key: string) => String(form.get(key) ?? '').trim();
  const kind: FixedKind = text('kind') === 'PYQ' ? 'PYQ' : 'MODEL';
  const fields = {
    courseId: text('courseId'),
    kind,
    title: text('title'),
    durationMin: Number(text('duration')),
    pyqYear: kind === 'PYQ' ? text('year') || null : null,
  };

  const problems = formProblems(fields);
  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) problems.push('Choose the question file');
  else if (file.size > MAX_BYTES) problems.push('The question file is larger than 25 MB');

  const pdf = form.get('pdf');
  const hasPdf = pdf instanceof File && pdf.size > 0;
  if (hasPdf && !/\.pdf$/i.test(pdf.name)) problems.push('The original paper must be a PDF');
  if (hasPdf && pdf.size > MAX_BYTES) problems.push('The PDF is larger than 25 MB');

  if (problems.length > 0 || !(file instanceof File)) {
    return Response.json({ok: false, problems}, {status: 400});
  }

  try {
    const view = await previewPaperUpload(
      user.id,
      fields,
      {name: file.name, data: new Uint8Array(await file.arrayBuffer())},
      hasPdf ? {data: new Uint8Array(await (pdf as File).arrayBuffer())} : null,
    );
    return Response.json({
      ok: true,
      id: view.id,
      valid: view.preview.ok,
      items: view.preview.items.length,
      totalMarks: view.preview.totalMarks,
      sections: view.preview.sections,
      errors: view.preview.errors,
      coverProblems: view.preview.coverProblems,
    });
  } catch (error) {
    if (error instanceof UnreadableFileError || error instanceof PaperError) {
      return Response.json({ok: false, problems: [error.message]}, {status: 400});
    }
    throw error;
  }
}
