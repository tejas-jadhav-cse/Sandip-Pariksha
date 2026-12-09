import {revalidatePath} from 'next/cache';
import {ContentUploadError, bulkUpload} from '@/lib/content/service';
import {refuseCrossSite, userForAction} from '@/lib/http';

/** A ZIP of a chapter's worth of PDFs: 25 MB a file, 200 MB the archive. */
const MAX_ZIP_BYTES = 200 * 1024 * 1024;

/**
 * The bulk ZIP (spec §13.4).
 *
 * Every entry comes back in the report, including the skipped ones and why. A
 * teacher uploading sixty files needs the four that did not land, not a count:
 * a silent skip is how a chapter turns up without its notes in February.
 */
export async function POST(request: Request): Promise<Response> {
  const refusal = refuseCrossSite(request);
  if (refusal) return refusal;

  const {user: me, refusal: notAllowed} = await userForAction('content.manage');
  if (notAllowed) return notAllowed;

  const formData = await request.formData();

  const versionId = String(formData.get('versionId') ?? '');
  if (!versionId) {
    return Response.json({ok: false, message: 'Choose a syllabus version first'}, {status: 400});
  }

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return Response.json({ok: false, message: 'Choose a ZIP file first'}, {status: 400});
  }
  if (file.size > MAX_ZIP_BYTES) {
    return Response.json({ok: false, message: 'That archive is larger than 200 MB'}, {status: 413});
  }

  try {
    const report = await bulkUpload(me.id, versionId, new Uint8Array(await file.arrayBuffer()));
    revalidatePath('/f/content');
    return Response.json({ok: true, report});
  } catch (error) {
    if (error instanceof ContentUploadError) {
      return Response.json({ok: false, message: error.message}, {status: 400});
    }
    throw error;
  }
}
