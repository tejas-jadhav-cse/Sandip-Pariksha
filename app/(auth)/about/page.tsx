import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Center} from '@astryxdesign/core/Center';
import {Divider} from '@astryxdesign/core/Divider';
import {Heading} from '@astryxdesign/core/Heading';
import {Link} from '@astryxdesign/core/Link';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {BrandMark} from '@/components/BrandMark';
import {getCurrentUser} from '@/lib/auth/current-user';
import {
  CREATOR,
  CREATOR_LINKEDIN,
  ROADMAP_CREDITS,
  displayCollegeName,
  getBranding,
} from '@/lib/branding';
import {homePathFor} from '@/lib/rbac';
import {appVersion} from '@/lib/version';
import styles from '../login/page.module.css';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('common');
  return {title: t('about')};
}
export const dynamic = 'force-dynamic';

/**
 * About (Phase 2 §G1.3): the version that is running, who made it, and who
 * made the roadmaps. Public, like the sign-in page it is linked from, so a
 * student can read the version to a teacher without signing in.
 *
 * The two credits are constants in lib/branding.ts, not settings: renaming
 * the product changes the name at the top and nothing below it.
 */
export default async function AboutPage() {
  const t = await getTranslations('about');
  const tCommon = await getTranslations('common');
  const branding = await getBranding();
  const user = await getCurrentUser();
  const [first, second] = ROADMAP_CREDITS;

  const rows: [string, React.ReactNode][] = [
    [
      t('version'),
      <Text key="v" type="code">
        {appVersion()}
      </Text>,
    ],
    [
      t('creator'),
      <Link key="c" href={CREATOR_LINKEDIN} target="_blank" rel="noopener noreferrer">
        {CREATOR} · LinkedIn
      </Link>,
    ],
    [t('roadmaps'), t('roadmapNames', {first, second})],
    [t('college'), displayCollegeName(branding, tCommon('collegeName'))],
  ];

  return (
    <Center role="main" axis="both" padding={6} className={styles.page}>
      <Stack gap={5} hAlign="center" className={styles.column}>
        <BrandMark
          title={branding.appName}
          subtitle={branding.tagline}
          logoPath={branding.logoPath}
        />

        <Card padding={6} width="100%" className={styles.card}>
          <Stack gap={4}>
            <Heading level={1}>{t('title')}</Heading>
            <Stack gap={3}>
              {rows.map(([label, value], index) => (
                <Stack key={label} gap={3}>
                  {index > 0 ? <Divider /> : null}
                  <HStack justify="between" vAlign="center" gap={3} wrap="wrap">
                    <Text color="secondary">{label}</Text>
                    <Text weight="medium">{value}</Text>
                  </HStack>
                </Stack>
              ))}
            </Stack>
          </Stack>
        </Card>

        <Button
          href={user ? homePathFor(user.role) : '/login'}
          variant="secondary"
          label={user ? t('home') : t('back')}
        />
      </Stack>
    </Center>
  );
}
