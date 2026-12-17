import {ImageResponse} from 'next/og';
import {getBranding} from '@/lib/branding';
import {monogram} from '@/lib/monogram';

/**
 * The favicon and PWA icon when no logo is configured (Phase 2 §G1.3): the
 * app's initials, white on the accent colour, at whatever size is asked for.
 * With a logo set, the metadata and the manifest point at the logo instead
 * and this is only a fallback.
 *
 * Raw colours are unavoidable here: this is a PNG, rendered outside the page,
 * where the theme's CSS variables do not exist. They are the Neutral theme's
 * accent (#1B1B1B) and on-accent (#FFFFFF) values (spec §5.2).
 */
export const dynamic = 'force-dynamic';

const SIZES = new Set([32, 180, 192, 512]);

export async function GET(request: Request) {
  const asked = Number(new URL(request.url).searchParams.get('size') ?? 32);
  const size = SIZES.has(asked) ? asked : 32;
  const branding = await getBranding();

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: '#1B1B1B',
        color: '#FFFFFF',
        fontSize: Math.round(size * 0.46),
        fontWeight: 700,
        borderRadius: Math.round(size * 0.18),
      }}
    >
      {monogram(branding.shortName)}
    </div>,
    {
      width: size,
      height: size,
      headers: {'Cache-Control': 'public, max-age=3600'},
    },
  );
}
