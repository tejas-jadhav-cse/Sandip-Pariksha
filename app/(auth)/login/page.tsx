import type {Metadata} from 'next';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {LanguageSwitcher} from '@/components/LanguageSwitcher';
import {SignInForm} from '@/components/auth/SignInForm';
import styles from './page.module.css';

export const metadata: Metadata = {title: 'Sign in'};

export default function LoginPage() {
  const t = useTranslations('login');
  const tCommon = useTranslations('common');

  const stats = [
    {title: t('stat1Title'), body: t('stat1Body')},
    {title: t('stat2Title'), body: t('stat2Body')},
    {title: t('stat3Title'), body: t('stat3Body')},
  ];

  return (
    <Stack as="main" className={styles.page}>
      <Stack className={styles.hero} gap={6} justify="between">
        <Stack gap={3} align="start">
          <Text type="label" color="inherit">
            {tCommon('collegeName')}
          </Text>
          <Badge variant="info" label={tCommon('subjectBadge')} />
        </Stack>

        <Stack gap={3} maxWidth={560}>
          <Heading
            level={1}
            type="display-1"
            color="inherit"
            textWrap="balance"
            className={styles.heroHeadline}
          >
            {t('heroHeadline')}
          </Heading>
          <Text type="large" color="inherit">
            {t('heroSubtitle')}
          </Text>
        </Stack>

        <Stack className={styles.statTiles}>
          {stats.map((stat) => (
            <Stack key={stat.title} className={styles.statTile} gap={0.5}>
              <Text type="large" weight="semibold" color="inherit" display="block">
                {stat.title}
              </Text>
              <Text type="supporting" color="inherit" display="block">
                {stat.body}
              </Text>
            </Stack>
          ))}
        </Stack>
      </Stack>

      <Stack className={styles.formSide}>
        <Stack className={styles.card}>
          <Card padding={6} elevation="low">
            <Stack gap={5}>
              <HStack justify="between" vAlign="center" gap={3}>
                <Heading level={2}>{t('cardTitle')}</Heading>
                <LanguageSwitcher />
              </HStack>

              <SignInForm />

              <Card variant="muted" padding={3}>
                <Stack gap={0.5}>
                  <Text type="label" display="block">
                    {t('helpTitle')}
                  </Text>
                  <Text type="supporting" color="secondary" display="block">
                    {t('helpBody')}
                  </Text>
                </Stack>
              </Card>
            </Stack>
          </Card>
        </Stack>
      </Stack>
    </Stack>
  );
}
