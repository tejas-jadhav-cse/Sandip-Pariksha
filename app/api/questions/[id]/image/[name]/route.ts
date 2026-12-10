import {getCurrentUser} from '@/lib/auth/current-user';
import {mimeForFile} from '@/lib/content/slots';
import {baseName} from '@/lib/importers/questions';
import {questionImageForViewer} from '@/lib/questions/access';
import {questionImageKey} from '@/lib/questions/service';
import {getObject} from '@/lib/s3';

/**
 * A diagram inside a question (spec §13.2).
 *
 * The body carries `![](diagram.png)`; the file lives under the question's own
 * id, so the check on the way out is the one that matters — may this person see
 * THIS question? An unapproved Q4's diagram is as much of a leak as its answer
 * key, and a student asking for one is told the same thing as a student asking
 * for a question that never existed.
 *
 * Streamed by the app rather than redirected to a signed store URL, for the
 * reasons M4 recorded for uploaded content (D-33).
 */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string; name: string}>},
): Promise<Response> {
  const {id, name} = await params;

  const me = await getCurrentUser();
  const access = await questionImageForViewer(me, id);
  if (!access.ok) {
    return new Response(
      access.refusal === 'signed-out' ? 'Sign in first' : 'That picture is not available',
      {status: access.refusal === 'signed-out' ? 401 : 404},
    );
  }

  // The name comes off the URL, so it is a path the caller chose: only its last
  // segment is used, and only after it matches a type we store.
  const safeName = baseName(decodeURIComponent(name));
  const mime = mimeForFile(safeName);
  if (!mime || mime === 'application/pdf') {
    return new Response('That picture is not available', {status: 404});
  }

  let bytes: Uint8Array;
  try {
    bytes = await getObject(questionImageKey(access.questionId, safeName));
  } catch {
    return new Response('That picture is not available', {status: 404});
  }

  return new Response(bytes as BodyInit, {
    headers: {
      'content-type': mime,
      'content-length': String(bytes.byteLength),
      'content-disposition': 'inline',
      'cache-control': 'private, max-age=300, must-revalidate',
      'x-content-type-options': 'nosniff',
    },
  });
}
