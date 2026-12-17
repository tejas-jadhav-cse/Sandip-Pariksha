import type {Metadata} from 'next';
import {redirect} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {BrandMark} from '@/components/BrandMark';
import {SuperAdminSignInForm} from '@/components/auth/SuperAdminSignInForm';
import {getCurrentUser} from '@/lib/auth/current-user';
import {getBranding} from '@/lib/branding';
import {homePathFor} from '@/lib/rbac';
import styles from './page.module.css';

export const metadata: Metadata = {
  title: 'Super admin',
  robots: {index: false, follow: false, nocache: true},
};

export default async function SuperAdminLoginPage() {
  // A signed-in super admin goes straight through; anyone else signed in is
  // left alone here — this page is never linked and should not bounce them.
  const current = await getCurrentUser();
  if (current?.role === 'SUPER_ADMIN') redirect(homePathFor(current.role));

  const t = await getTranslations('superAdminLogin');
  const branding = await getBranding();

  return (
    <Stack as="main" className={styles.page} vAlign="center" hAlign="center">
      <Stack className={styles.column} gap={5}>
        <Stack className={styles.lockup}>
          <BrandMark
            size="sm"
            titleWeight="bold"
            title={branding.appName}
            logoPath={branding.logoPath}
            subtitle={t('appSubtitle')}
          />
        </Stack>

        <Card padding={0} elevation="high">
          <Stack className={styles.cardBody}>
            <HStack>
              <Badge variant="purple" label={t('badge')} />
            </HStack>
            <Heading level={1}>{t('title')}</Heading>
            <SuperAdminSignInForm />
          </Stack>
        </Card>

        <Stack className={styles.note}>
          <Text type="supporting" color="secondary" display="block">
            {t('note')}
          </Text>
        </Stack>
      </Stack>
    </Stack>
  );
}
