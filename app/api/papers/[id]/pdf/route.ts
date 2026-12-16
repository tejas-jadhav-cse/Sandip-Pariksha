import {getCurrentUser} from '@/lib/auth/current-user';
import {paperPdf} from '@/lib/papers/service';

/**
 * A model paper's or PYQ's original PDF (D-126).
 *
 * Streamed from here rather than redirected to storage, the same as every
 * other private file (D-33): faculty may always open it, a student only for
 * a published paper of their own course, and anything else is a 404.
 */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{id: string}>},
): Promise<Response> {
  const user = await getCurrentUser();
  if (!user || user.status === 'BLOCKED') {
    return new Response('Sign in first', {status: 401});
  }

  const {id} = await params;
  const file = await paperPdf(id, {
    role: user.role,
    streamCode: user.student?.streamCode ?? null,
  });
  if (!file) return new Response('Not found', {status: 404});

  const name = `${file.title.replace(/[^\w .-]+/g, '').trim() || 'paper'}.pdf`;
  return new Response(file.data as BodyInit, {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `attachment; filename="${name}"`,
      'cache-control': 'private, no-store',
    },
  });
}
