import type {Metadata} from 'next';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {SuperAdminSignInForm} from '@/components/auth/SuperAdminSignInForm';
import styles from './page.module.css';

export const metadata: Metadata = {
  title: 'Super admin',
  robots: {index: false, follow: false, nocache: true},
};

export default function SuperAdminLoginPage() {
  const t = useTranslations('superAdminLogin');
  const tCommon = useTranslations('common');

  return (
    <Stack as="main" className={styles.page} vAlign="center" hAlign="center">
      <Card maxWidth={420} padding={6} elevation="high">
        <Stack gap={5}>
          <Stack gap={2} align="start">
            <Badge variant="neutral" label={t('badge')} />
            <Heading level={1}>{tCommon('appName')}</Heading>
          </Stack>

          <SuperAdminSignInForm />

          <Text type="supporting" color="secondary">
            {t('note')}
          </Text>
        </Stack>
      </Card>
    </Stack>
  );
}
