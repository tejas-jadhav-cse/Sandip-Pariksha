import type {Metadata} from 'next';
import {redirect} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {HStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {BrandMark} from '@/components/BrandMark';
import {AuthFrame} from '@/components/auth/AuthFrame';
import {ChangePasswordForm} from '@/components/auth/ChangePasswordForm';
import {getCurrentUser} from '@/lib/auth/current-user';
import {getBranding} from '@/lib/branding';

export const metadata: Metadata = {title: 'Change password'};

/**
 * Forced when `User.mustChangePassword` is set, which is what faculty tick
 * when they hand out a printed slip (spec §12.1, §13.6).
 *
 * Deliberately has no navigation: while the flag is set this is the only page
 * the app will open, so there is nowhere else to go from here.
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
          subtitle={tCommon('collegeName')}
          logoPath={branding.logoPath}
        />
      }
      title={t('title')}
      subtitle={user.mustChangePassword ? t('descriptionForced') : t('description')}
      footer={
        <Text type="supporting" color="secondary" justify="center" display="block">
          {t('note')}
        </Text>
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
