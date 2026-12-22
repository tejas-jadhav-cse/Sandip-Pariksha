import type {Metadata, Viewport} from 'next';
import {notFound} from 'next/navigation';
import {Theme} from '@astryxdesign/core/theme';
import {defaultThemeSlug, themes} from '@/astryx-themes';
import {MotionInView} from '@/components/MotionInView';
import {MotionPreferenceSync} from '@/components/MotionPreferenceSync';
import {MOTION_INIT_SCRIPT} from '@/lib/motion/preference';
import {APP_ORIGIN, siteUrl} from '@landing/lib/config';
import {getLandingBranding} from '@landing/lib/branding';
import {getMessages} from '@landing/lib/i18n';
import {LOCALES, format, isLocale, localePath} from '@landing/lib/locale';
// landing.css first: it declares the Astryx layers (reset, astryx-base)
// before motion.css declares `app`, so the app layer comes last and wins, as
// in the LMS (app/layout.tsx).
import '../landing.css';
import '@/lib/motion/motion.css';

/**
 * The landing page's root layout (D-167), one per language. Static: both
 * languages are built ahead and revalidated in the background, so a visit is
 * a file read, never a database call.
 */
export const dynamicParams = false;
export const revalidate = 600;

export function generateStaticParams() {
  return LOCALES.map((lang) => ({lang}));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{lang: string}>;
}): Promise<Metadata> {
  const {lang} = await params;
  if (!isLocale(lang)) notFound();
  const t = getMessages(lang);
  const branding = await getLandingBranding();
  const base = siteUrl();
  const title = format(t.meta.title, {appName: branding.appName});
  const icon = branding.logoSrc.startsWith('/')
    ? `${APP_ORIGIN}${branding.logoSrc}`
    : branding.logoSrc;
  const ogImage = {
    url: '/lp/og',
    width: 1200,
    height: 630,
    alt: format(t.meta.ogAlt, {appName: branding.appName}),
  };
  return {
    metadataBase: new URL(base),
    title,
    description: t.meta.description,
    applicationName: branding.appName,
    // canonical and hreflang are written into <head> by the layout below:
    // Next's metadata drops the query string from them, which would point
    // the Marathi links at the English page.
    openGraph: {
      type: 'website',
      siteName: branding.appName,
      title,
      description: t.meta.description,
      url: `${base}${localePath(lang)}`,
      locale: lang === 'mr' ? 'mr_IN' : 'en_IN',
      images: [ogImage],
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description: t.meta.description,
      images: [ogImage],
    },
    icons: {icon, apple: icon},
    robots: {index: true, follow: true},
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // The Neutral theme's body colour in each mode (spec §5.2); the browser
  // reads this outside the page's CSS.
  themeColor: [
    {media: '(prefers-color-scheme: light)', color: '#F1F1F1'},
    {media: '(prefers-color-scheme: dark)', color: '#1B1B1B'},
  ],
};

export default async function LandingLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{lang: string}>;
}) {
  const {lang} = await params;
  if (!isLocale(lang)) notFound();
  const base = siteUrl();
  return (
    <html lang={lang} suppressHydrationWarning>
      <head>
        <link rel="canonical" href={`${base}${localePath(lang)}`} />
        <link rel="alternate" hrefLang="en" href={`${base}/`} />
        <link rel="alternate" hrefLang="mr" href={`${base}/?lang=mr`} />
        <link rel="alternate" hrefLang="x-default" href={`${base}/`} />
        <script dangerouslySetInnerHTML={{__html: MOTION_INIT_SCRIPT}} />
        {/* Without script nothing waits for the scroll observer. */}
        <noscript>
          <style>{'.lp-reveal,.lp-stagger>*{animation:none!important}'}</style>
        </noscript>
      </head>
      <body>
        {/* Light and dark follow the device (Astryx tokens carry both). */}
        <Theme theme={themes[defaultThemeSlug]} mode="system">
          <MotionPreferenceSync />
          <MotionInView />
          {children}
        </Theme>
      </body>
    </html>
  );
}
