import {mimeForLogoKey} from '@/lib/branding-logo';
import {getObject} from '@/lib/s3';
import {getSetting} from '@/lib/settings';

export const dynamic = 'force-dynamic';

/**
 * The uploaded college logo (lib/branding-logo.ts). Public: the sign-in page
 * shows it before anyone is signed in. The address carries the upload's
 * version, so a cached copy can be kept for good; an old version answers
 * 404 rather than the new picture under the old address.
 */
export async function GET(
  _request: Request,
  {params}: {params: Promise<{version: string}>},
): Promise<Response> {
  const {version} = await params;
  const key: string = await getSetting('branding.logoKey');
  if (!key || !/^\d+$/.test(version) || !key.includes(`logo-${version}.`)) {
    return new Response('Not found', {status: 404});
  }

  try {
    const bytes = await getObject(key);
    return new Response(bytes as BodyInit, {
      headers: {
        'content-type': mimeForLogoKey(key),
        'cache-control': 'public, max-age=31536000, immutable',
        'x-content-type-options': 'nosniff',
      },
    });
  } catch {
    return new Response('Not found', {status: 404});
  }
}
