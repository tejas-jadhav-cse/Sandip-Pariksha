import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {Button} from '@astryxdesign/core/Button';
import {VStack} from '@astryxdesign/core/Stack';
import {BrandMark} from '@/components/BrandMark';
import {LanguageSwitcher} from '@/components/LanguageSwitcher';
import {AuthFrame} from '@/components/auth/AuthFrame';
import {JoinCodeForm} from '@/components/live/JoinCodeForm';
import {CAMPUS_PHOTO, displayCollegeName, getBranding} from '@/lib/branding';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('join');
  return {title: t('metaTitle')};
}

/**
 * "Have a test code?" from the sign-in page (v2 §5): a code box, then
 * /join/<code>. In the sign-in pages' `login-card` frame (D-137), with the
 * same lockup and a way back to the sign-in page it came from.
 */
export default async function JoinCodePage() {
  const [t, tCommon, branding] = await Promise.all([
    getTranslations('join'),
    getTranslations('common'),
    getBranding(),
  ]);
  return (
    <AuthFrame
      width={440}
      lockup={
        <BrandMark
          title={branding.appName}
          subtitle={displayCollegeName(branding, tCommon('collegeName'))}
          logoPath={branding.logoPath}
        />
      }
      cover={{src: CAMPUS_PHOTO, alt: tCommon('campusPhotoAlt')}}
      title={t('title')}
      footer={
        <VStack gap={3} hAlign="center">
          <Button href="/login" variant="ghost" label={t('backToSignIn')} />
          <LanguageSwitcher />
        </VStack>
      }
    >
      <JoinCodeForm />
    </AuthFrame>
  );
}
