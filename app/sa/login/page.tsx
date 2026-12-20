import type {Metadata} from 'next';
import {redirect} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Text} from '@astryxdesign/core/Text';
import {Theme} from '@astryxdesign/core/theme';
import {defaultThemeSlug, themes} from '@/astryx-themes';
import {AuthFrame} from '@/components/auth/AuthFrame';
import {BrandMark} from '@/components/BrandMark';
import {SuperAdminSignInForm} from '@/components/auth/SuperAdminSignInForm';
import {getCurrentUser} from '@/lib/auth/current-user';
import {CAMPUS_PHOTO, getBranding} from '@/lib/branding';
import {homePathFor} from '@/lib/rbac';
import {DeviceProvider} from '@/components/useIsPhone';
import {isPhoneRequest} from '@/lib/device';

export const metadata: Metadata = {
  title: 'Super admin',
  robots: {index: false, follow: false, nocache: true},
};

/**
 * The super admin's sign-in (spec §12.1): a separate, unlinked, dark page.
 * The same `login-card` frame as /login (D-137), in the theme's own dark
 * mode rather than hand-picked dark colours.
 */
export default async function SuperAdminLoginPage() {
  // A signed-in super admin goes straight through; anyone else signed in is
  // left alone here — this page is never linked and should not bounce them.
  const current = await getCurrentUser();
  if (current?.role === 'SUPER_ADMIN') redirect(homePathFor(current.role));

  const t = await getTranslations('superAdminLogin');
  const tCommon = await getTranslations('common');
  const branding = await getBranding();

  return (
    <DeviceProvider isPhone={await isPhoneRequest()}>
      <Theme theme={themes[defaultThemeSlug]} mode="dark">
        <AuthFrame
          width={420}
          backdropTone="dark"
          lockup={
            <BrandMark
              size="sm"
              titleWeight="bold"
              title={branding.appName}
              logoPath={branding.logoPath}
              subtitle={t('appSubtitle')}
            />
          }
          cover={{src: CAMPUS_PHOTO, alt: tCommon('campusPhotoAlt')}}
          eyebrow={<Badge variant="purple" label={t('badge')} />}
          title={t('title')}
          footer={
            <Text type="supporting" color="secondary" justify="center" display="block">
              {t('note')}
            </Text>
          }
        >
          <SuperAdminSignInForm />
        </AuthFrame>
      </Theme>
    </DeviceProvider>
  );
}
