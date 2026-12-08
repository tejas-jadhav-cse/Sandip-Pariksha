import type {Metadata, Viewport} from 'next';
import {NextIntlClientProvider} from 'next-intl';
import {getLocale, getMessages, getTranslations} from 'next-intl/server';
import {Theme} from '@astryxdesign/core/theme';
import {defaultThemeSlug, themes} from '@/astryx-themes';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('common');
  return {
    title: {
      default: `${t('appName')} · ${t('collegeName')}`,
      template: `%s · ${t('appName')}`,
    },
    description: t('subjectBadge'),
    robots: {index: false, follow: false},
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
      <body>
        <NextIntlClientProvider locale={locale} messages={messages}>
          {/* mode="light" is deliberate: spec §5.2 specifies the Neutral
              light-mode values and dark mode is Phase 2. */}
          <Theme theme={themes[defaultThemeSlug]} mode="light">
            {children}
          </Theme>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
