import {revalidatePath} from 'next/cache';
import {refuseCrossSite, userForAction} from '@/lib/http';
import {UnreadableFileError} from '@/lib/importers/table';
import {createQuestionImport} from '@/lib/questions/service';

/**
 * The question-bank upload (spec §13.2, §0.8).
 *
 * A route handler rather than a server action for the reason M4 found the hard
 * way (D-35): an action's body is capped at a couple of megabytes, and a
 * workbook with a ZIP of diagrams beside it is bigger than that.
 *
 * Nothing is created here. The file is stored and previewed; the rows become
 * questions only when a person presses Import on the review screen.
 */

const MAX_WORKBOOK_BYTES = 25 * 1024 * 1024;
const MAX_IMAGES_BYTES = 100 * 1024 * 1024;

export async function POST(request: Request): Promise<Response> {
  const crossSite = refuseCrossSite(request);
  if (crossSite) return crossSite;

  const {user, refusal} = await userForAction('questions.manage');
  if (refusal) return refusal;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return Response.json({ok: false, message: 'That upload could not be read'}, {status: 400});
  }

  const file = form.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return Response.json({ok: false, message: 'Choose a workbook first'}, {status: 400});
  }
  if (file.size > MAX_WORKBOOK_BYTES) {
    return Response.json({ok: false, message: 'That workbook is larger than 25 MB'}, {status: 413});
  }

  const imagesFile = form.get('images');
  let images: {fileName: string; data: Uint8Array} | undefined;
  if (imagesFile instanceof File && imagesFile.size > 0) {
    if (imagesFile.size > MAX_IMAGES_BYTES) {
      return Response.json(
        {ok: false, message: 'That images file is larger than 100 MB'},
        {status: 413},
      );
    }
    images = {
      fileName: imagesFile.name,
      data: new Uint8Array(await imagesFile.arrayBuffer()),
    };
  }

  try {
    const job = await createQuestionImport(
      user.id,
      file.name,
      new Uint8Array(await file.arrayBuffer()),
      images,
    );
    revalidatePath('/f/questions');
    return Response.json({ok: true, importJobId: job.id});
  } catch (error) {
    if (error instanceof UnreadableFileError) {
      return Response.json({ok: false, message: error.message}, {status: 400});
    }
    throw error;
  }
}
