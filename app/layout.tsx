import type {Metadata, Viewport} from 'next';
import {NextIntlClientProvider} from 'next-intl';
import {getLocale, getMessages, getTranslations} from 'next-intl/server';
import {Theme} from '@astryxdesign/core/theme';
import {defaultThemeSlug, themes} from '@/astryx-themes';
import {displayCollegeName, getBranding} from '@/lib/branding';
import {LayerProvider} from '@astryxdesign/core/Layer';
import {AppLinkProvider} from '@/components/AppLinkProvider';
import {NavProgressProvider} from '@/components/NavProgress';
import {MotionInView} from '@/components/MotionInView';
import {MotionPreferenceSync} from '@/components/MotionPreferenceSync';
import {MOTION_INIT_SCRIPT} from '@/lib/motion/preference';
import './globals.css';
import '@/lib/motion/motion.css';

/** Every name here comes from the branding (Phase 2 §G1.3), never a literal. */
export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('common');
  const branding = await getBranding();
  const icon = branding.logoPath ?? '/brand-icon';
  return {
    title: {
      default: `${branding.appName} · ${displayCollegeName(branding, t('collegeName'))}`,
      template: `%s · ${branding.appName}`,
    },
    applicationName: branding.appName,
    description: branding.tagline,
    robots: {index: false, follow: false},
    icons: {icon, apple: icon},
    appleWebApp: {title: branding.shortName},
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#1B1B1B',
};

export default async function RootLayout({children}: {children: React.ReactNode}) {
  const locale = await getLocale();
  const messages = await getMessages();

  return (
    <html lang={locale} data-theme="light" suppressHydrationWarning>
      <head>
        {/* The device's Reduce motion choice, on <html> before first paint
            (D-153); suppressHydrationWarning above covers the attributes. */}
        <script dangerouslySetInnerHTML={{__html: MOTION_INIT_SCRIPT}} />
      </head>
      <body>
        <NextIntlClientProvider locale={locale} messages={messages}>
          {/* mode="light" is deliberate: spec §5.2 specifies the Neutral
              light-mode values and dark mode is Phase 2. */}
          <Theme theme={themes[defaultThemeSlug]} mode="light">
            <MotionPreferenceSync />
            <MotionInView />
            {/* One toast viewport for the whole app (useToast), and the
                page-loading bar every app link reports to. */}
            <LayerProvider toast={{position: 'bottomEnd', maxVisible: 3}}>
              <NavProgressProvider>
                <AppLinkProvider>{children}</AppLinkProvider>
              </NavProgressProvider>
            </LayerProvider>
          </Theme>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
