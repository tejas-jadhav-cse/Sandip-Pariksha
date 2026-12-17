import type {Metadata} from 'next';
import {redirect} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {BrandMark} from '@/components/BrandMark';
import {ChangePasswordForm} from '@/components/auth/ChangePasswordForm';
import {getCurrentUser} from '@/lib/auth/current-user';
import {getBranding} from '@/lib/branding';
import styles from './page.module.css';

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
    <Stack as="main" className={styles.page} vAlign="center" hAlign="center">
      <Stack className={styles.cardWrap} gap={6}>
        <BrandMark
          title={branding.appName}
          subtitle={tCommon('collegeName')}
          logoPath={branding.logoPath}
        />

        <Card padding={0} elevation="med">
          <Stack className={styles.cardBody}>
            <Stack gap={1}>
              <Heading level={1}>{t('title')}</Heading>
              <Text color="secondary" display="block">
                {user.mustChangePassword ? t('descriptionForced') : t('description')}
              </Text>
            </Stack>

            <HStack gap={2} vAlign="center" className={styles.identity}>
              <Text type="supporting" color="secondary">
                {t('signedInAs')}
              </Text>
              <Text type="code">{user.loginId}</Text>
            </HStack>

            <ChangePasswordForm />
          </Stack>
        </Card>

        <Text type="supporting" color="secondary" display="block" className={styles.note}>
          {t('note')}
        </Text>
      </Stack>
    </Stack>
  );
}
