import {ImageResponse} from 'next/og';
import {monogram} from '@/lib/monogram';
import {getLandingBranding} from '@landing/lib/branding';
import {APP_ORIGIN} from '@landing/lib/config';
import {getMessages} from '@landing/lib/i18n';

/**
 * The 1200×630 share image (D-167) WhatsApp, LinkedIn and others show for a
 * link to the landing page: logo, app name and headline, built when the page
 * is and revalidated with it.
 *
 * An image renderer reads no CSS, so the colours are the Neutral theme's
 * light-mode token values written out (spec §5.2), the same exception the
 * web manifest makes: background-body #F1F1F1, background-card #FFFFFF,
 * accent #1B1B1B, on-accent #FFFFFF, text-primary #000000, text-secondary
 * #474747, border #00000014. English only: the renderer has no Devanagari
 * face, and a share card is read in a list of links, not on the page.
 */
export const revalidate = 600;

const TOKENS = {
  body: '#F1F1F1',
  card: '#FFFFFF',
  accent: '#1B1B1B',
  onAccent: '#FFFFFF',
  text: '#000000',
  secondary: '#474747',
  border: '#00000014',
};

/** The logo as a data URL, or null for the drawn monogram (no LMS, no logo). */
async function logoDataUrl(logoSrc: string): Promise<string | null> {
  const url = logoSrc.startsWith('/') ? (APP_ORIGIN ? `${APP_ORIGIN}${logoSrc}` : null) : logoSrc;
  if (!url) return null;
  try {
    const response = await fetch(url, {signal: AbortSignal.timeout(2500), next: {revalidate}});
    const type = response.headers.get('content-type') ?? '';
    if (!response.ok || !/^image\/(png|jpeg|gif|svg\+xml)/.test(type)) return null;
    const bytes = Buffer.from(await response.arrayBuffer());
    return `data:${type.split(';')[0]};base64,${bytes.toString('base64')}`;
  } catch {
    return null;
  }
}

export async function GET() {
  const t = getMessages('en');
  const branding = await getLandingBranding();
  const logo = await logoDataUrl(branding.logoSrc);

  return new ImageResponse(
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: 72,
        background: TOKENS.body,
        color: TOKENS.text,
      }}
    >
      <div style={{display: 'flex', alignItems: 'center', gap: 20}}>
        {logo ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={logo} width={72} height={72} alt="" style={{borderRadius: 12}} />
        ) : (
          <div
            style={{
              width: 72,
              height: 72,
              borderRadius: 12,
              background: TOKENS.accent,
              color: TOKENS.onAccent,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 30,
              fontWeight: 700,
            }}
          >
            {monogram(branding.appName)}
          </div>
        )}
        <div style={{display: 'flex', flexDirection: 'column'}}>
          <div style={{fontSize: 36, fontWeight: 600}}>{branding.appName}</div>
          <div style={{fontSize: 24, color: TOKENS.secondary}}>{t.common.collegeName}</div>
        </div>
      </div>
      <div
        style={{display: 'flex', fontSize: 72, fontWeight: 600, lineHeight: 1.15, maxWidth: 1000}}
      >
        {t.hero.headline}
      </div>
      <div style={{display: 'flex', gap: 10}}>
        {t.og.chips.map((label) => (
          <div
            key={label}
            style={{
              display: 'flex',
              alignItems: 'center',
              lineHeight: 1,
              whiteSpace: 'nowrap',
              flexShrink: 0,
              padding: '10px 16px',
              borderRadius: 9999,
              background: TOKENS.card,
              border: `1px solid ${TOKENS.border}`,
              fontSize: 21,
              color: TOKENS.secondary,
            }}
          >
            {label}
          </div>
        ))}
      </div>
    </div>,
    {width: 1200, height: 630},
  );
}
