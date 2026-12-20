import type {Metadata} from 'next';
import {redirect} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {Button} from '@astryxdesign/core/Button';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {BrandMark} from '@/components/BrandMark';
import {AuthFrame} from '@/components/auth/AuthFrame';
import {ChangePasswordForm} from '@/components/auth/ChangePasswordForm';
import {getCurrentUser} from '@/lib/auth/current-user';
import {CAMPUS_PHOTO, displayCollegeName, getBranding} from '@/lib/branding';
import {signOut} from '@/lib/auth/actions';
import {homePathFor} from '@/lib/rbac';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('changePassword');
  return {title: t('metaTitle')};
}

/**
 * Forced when `User.mustChangePassword` is set, which is what faculty tick
 * when they hand out a printed slip (spec §12.1, §13.6).
 *
 * Forced: this is the only page the app will open, so the one way out is to
 * sign out — on a shared lab PC the next student must be able to leave a
 * classmate's half-finished change. Chosen from the sidebar: a way back to
 * the user's own home, and Cancel under the form.
 */
export default async function ChangePasswordPage() {
  const user = await getCurrentUser();
  if (!user) redirect('/login?next=/change-password');

  const t = await getTranslations('changePassword');
  const tCommon = await getTranslations('common');
  const branding = await getBranding();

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
      subtitle={user.mustChangePassword ? t('descriptionForced') : t('description')}
      footer={
        <VStack gap={3} hAlign="center">
          <Text type="supporting" color="secondary" justify="center" display="block">
            {t('note')}
          </Text>
          {user.mustChangePassword ? (
            <form action={signOut}>
              <Button type="submit" variant="ghost" label={t('signOutInstead')} />
            </form>
          ) : (
            <Button href={homePathFor(user.role)} variant="ghost" label={t('cancel')} />
          )}
        </VStack>
      }
    >
      <HStack gap={2} vAlign="center" hAlign="center">
        <Text type="supporting" color="secondary">
          {t('signedInAs')}
        </Text>
        <Text type="code">{user.loginId}</Text>
      </HStack>

      <ChangePasswordForm />
    </AuthFrame>
  );
}
