import {ContentSlot} from '@prisma/client';
import {revalidatePath} from 'next/cache';
import {ContentUploadError, uploadToSlot} from '@/lib/content/service';
import {MAX_CONTENT_BYTES} from '@/lib/content/slots';
import {refuseCrossSite, userForAction} from '@/lib/http';

/**
 * One file into one slot (spec §12.3, §13.4).
 *
 * A route handler rather than a server action, because spec §0.8 puts file
 * upload here and because an action body is capped at a couple of megabytes —
 * a chapter's quick notes are routinely more than that, and the cap would have
 * shown up as "something went wrong" the first time a teacher uploaded a real
 * PDF rather than a test one (DECISIONS.md D-35).
 *
 * A route handler gets none of Next's own cross-site protection, so it asks
 * for both checks itself before it touches the body (spec §16).
 */
export async function POST(request: Request): Promise<Response> {
  const refusal = refuseCrossSite(request);
  if (refusal) return refusal;

  const {user: me, refusal: notAllowed} = await userForAction('content.manage');
  if (notAllowed) return notAllowed;

  const formData = await request.formData();

  const rawSlot = String(formData.get('slot') ?? '');
  if (!(rawSlot in ContentSlot)) {
    return Response.json({ok: false, message: 'Choose a slot'}, {status: 400});
  }
  const slot = rawSlot as ContentSlot;

  const file = formData.get('file');
  if (!(file instanceof File) || file.size === 0) {
    return Response.json({ok: false, message: 'Choose a PDF or an image first'}, {status: 400});
  }
  if (file.size > MAX_CONTENT_BYTES) {
    return Response.json({ok: false, message: 'That file is larger than 25 MB'}, {status: 413});
  }

  try {
    const result = await uploadToSlot(
      me.id,
      {
        slot,
        chapterId: String(formData.get('chapterId') ?? '') || null,
        conceptId: String(formData.get('conceptId') ?? '') || null,
      },
      {
        name: file.name,
        data: new Uint8Array(await file.arrayBuffer()),
        title: String(formData.get('title') ?? ''),
      },
    );
    revalidatePath('/f/content');
    return Response.json({ok: true, itemId: result.id, replaced: result.replaced});
  } catch (error) {
    if (error instanceof ContentUploadError) {
      return Response.json({ok: false, message: error.message}, {status: 400});
    }
    throw error;
  }
}
