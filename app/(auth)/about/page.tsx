import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {Button} from '@astryxdesign/core/Button';
import {Divider} from '@astryxdesign/core/Divider';
import {Link} from '@astryxdesign/core/Link';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {BrandMark} from '@/components/BrandMark';
import {AuthFrame} from '@/components/auth/AuthFrame';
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
 *
 * In the sign-in pages' frame (AuthFrame, D-137). It used to import the old
 * sign-in page's CSS module, deleted when sign-in moved to the frame, which
 * broke the build of every page in this route group in development.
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
    <AuthFrame
      width={440}
      lockup={
        <BrandMark
          title={branding.appName}
          subtitle={branding.tagline}
          logoPath={branding.logoPath}
        />
      }
      title={t('title')}
      footer={
        <Button
          href={user ? homePathFor(user.role) : '/login'}
          variant="secondary"
          label={user ? t('home') : t('back')}
        />
      }
    >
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
    </AuthFrame>
  );
}
