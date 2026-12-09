import type {NextRequest} from 'next/server';
import {getCurrentUser} from '@/lib/auth/current-user';
import {contentForViewer, statusForRefusal} from '@/lib/content/access';
import {getObject} from '@/lib/s3';

/**
 * Serves one uploaded file (spec §12.2, §16).
 *
 * The bytes come through the app rather than through a redirect to a signed
 * object-store URL (DECISIONS.md D-33). Two reasons, both practical: in the
 * production compose only Caddy and the web app are reachable, so a store URL
 * would not resolve from a lab PC at all; and a presigned URL is a bearer
 * token — it keeps working for anyone it is forwarded to until it expires,
 * which is not what you want for a chapter's notes the week before an exam.
 * Here the session and the student's stream are checked on every request.
 *
 * `allowDownload` picks `inline` over `attachment`. That is a courtesy, not a
 * control: a browser's own PDF viewer has a save button, and the README says
 * so plainly.
 */
export async function GET(
  request: NextRequest,
  {params}: {params: Promise<{id: string}>},
): Promise<Response> {
  const {id} = await params;
  const me = await getCurrentUser();
  const access = await contentForViewer(me, id);

  if (!access.ok) {
    return new Response(
      access.refusal === 'signed-out' ? 'Sign in first' : 'That file is not available',
      {status: statusForRefusal(access.refusal)},
    );
  }

  const {item} = access;
  let bytes: Uint8Array;
  try {
    bytes = await getObject(item.fileKey);
  } catch {
    return new Response('That file could not be read', {status: 502});
  }

  const wantsDownload = request.nextUrl.searchParams.get('download') === '1';
  const disposition = item.allowDownload && wantsDownload ? 'attachment' : 'inline';

  return new Response(bytes as BodyInit, {
    headers: {
      'content-type': item.mime,
      'content-length': String(bytes.byteLength),
      'content-disposition': `${disposition}; filename="${asciiFileName(item.title, item.mime)}"`,
      // Private, because the same URL answers differently to different people.
      'cache-control': 'private, max-age=300, must-revalidate',
      'x-content-type-options': 'nosniff',
    },
  });
}

/**
 * A `filename` a header can carry.
 *
 * A concept title may be in Marathi or carry punctuation, and a raw quote or
 * newline in this header would break the response rather than the name.
 */
function asciiFileName(title: string, mime: string): string {
  const extension = mime === 'application/pdf' ? '.pdf' : mime === 'image/png' ? '.png' : '.jpg';
  const safe = title.replace(/[^\w .-]+/g, '-').replace(/^-+|-+$/g, '');
  return `${safe || 'file'}${extension}`;
}
