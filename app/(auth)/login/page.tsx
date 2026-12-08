import type {Metadata} from 'next';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {BrandMark} from '@/components/BrandMark';
import {LanguageSwitcher} from '@/components/LanguageSwitcher';
import {SignInForm} from '@/components/auth/SignInForm';
import styles from './page.module.css';

export const metadata: Metadata = {title: 'Sign in'};

export default function LoginPage() {
  const t = useTranslations('login');
  const tCommon = useTranslations('common');

  const stats = [
    {value: t('stat1Value'), label: t('stat1Label')},
    {value: t('stat2Value'), label: t('stat2Label')},
    {value: t('stat3Value'), label: t('stat3Label')},
  ];

  return (
    <Stack as="main" className={styles.page}>
      <Stack className={styles.hero} justify="between">
        <BrandMark title={tCommon('university')} subtitle={tCommon('college')} />

        <Stack gap={5} maxWidth={520}>
          <HStack className={styles.desktopOnly}>
            <Badge variant="neutral" label={tCommon('subjectBadge')} />
          </HStack>

          <Heading level={1} type="display-1" color="inherit" className={styles.headline}>
            {t('heroHeadline')}
          </Heading>

          <Text color="secondary" display="block" className={styles.desktopOnly} size="lg">
            {t('heroSubtitle')}
          </Text>
          <Text color="secondary" display="block" className={styles.compactOnly}>
            {t('heroSubtitleCompact')}
          </Text>

          <Stack className={`${styles.statTiles} ${styles.desktopOnly}`}>
            {stats.map((stat) => (
              <Stack key={stat.label} className={styles.statTile} gap={0}>
                <Text size="2xl" weight="semibold" display="block">
                  {stat.value}
                </Text>
                <Text type="supporting" color="secondary" display="block">
                  {stat.label}
                </Text>
              </Stack>
            ))}
          </Stack>
        </Stack>

        <Text type="supporting" color="secondary" display="block" className={styles.desktopOnly}>
          {t('heroFooter')}
        </Text>
      </Stack>

      <Stack className={styles.formSide}>
        <Stack className={styles.cardWrap}>
          <Card padding={0} elevation="med">
            <Stack className={styles.cardBody}>
              <HStack justify="between" vAlign="center" gap={3}>
                <Heading level={2}>{t('cardTitle')}</Heading>
                <LanguageSwitcher />
              </HStack>

              <Text color="secondary" display="block" className={styles.desktopOnly}>
                {t('cardSubtitle')}
              </Text>

              <SignInForm />

              <Stack className={styles.helpBox}>
                <Text type="supporting" color="secondary" display="block">
                  {t('help')}
                </Text>
              </Stack>

              <Text
                type="supporting"
                color="secondary"
                display="block"
                className={styles.desktopOnly}
              >
                {t('footerNote')}
              </Text>
            </Stack>
          </Card>
        </Stack>
      </Stack>

      <Text type="supporting" color="secondary" display="block" className={styles.mobileFooter}>
        {t('mobileFooter')}
      </Text>
    </Stack>
  );
}
