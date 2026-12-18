import type {Metadata} from 'next';
import {redirect} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Center} from '@astryxdesign/core/Center';
import {Divider} from '@astryxdesign/core/Divider';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {BrandMark} from '@/components/BrandMark';
import {LanguageSwitcher} from '@/components/LanguageSwitcher';
import {FormBanner} from '@/components/auth/FormBanner';
import {SignInForm} from '@/components/auth/SignInForm';
import {getCurrentUser} from '@/lib/auth/current-user';
import {CREATOR, getBranding} from '@/lib/branding';
import {homePathFor} from '@/lib/rbac';
import styles from './page.module.css';

export const metadata: Metadata = {title: 'Sign in'};

/**
 * Students and faculty sign in here. The layout follows the Astryx
 * `login-card` template: one centred column with the college lockup, a card
 * holding the form, an "or" divider leading to the test-code entry, and a
 * footnote (DECISIONS.md D-119). The super admin has a separate, unlinked
 * page at /sa/login (spec §12.1).
 *
 * `?next=` is set by the route guards so a deep link survives the detour
 * through sign-in; `?error=blocked` is how `requireUser` reports an account
 * that was blocked while its session was still live.
 */
export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{next?: string; error?: string}>;
}) {
  const {next, error} = await searchParams;

  // Someone already signed in has no business on the sign-in page.
  const current = await getCurrentUser();
  if (current && !current.mustChangePassword && current.status === 'ACTIVE') {
    redirect(homePathFor(current.role));
  }

  const t = await getTranslations('login');
  const tCommon = await getTranslations('common');
  const branding = await getBranding();

  return (
    <Center role="main" axis="both" padding={6} className={styles.page}>
      <Stack gap={5} hAlign="center" className={styles.column}>
        <Stack gap={3} hAlign="center">
          <BrandMark
            title={branding.appName}
            subtitle={tCommon('collegeName')}
            logoPath={branding.logoPath}
          />
          <Badge variant="neutral" label={tCommon('subjectBadge')} />
          <Text color="secondary" display="block" className={styles.centred}>
            {branding.tagline}
          </Text>
        </Stack>

        <Card padding={8} width="100%" className={styles.card}>
          <Stack gap={5}>
            <Stack gap={1} hAlign="center">
              <Heading level={1}>{t('cardTitle')}</Heading>
              <Text color="secondary" size="sm" display="block" className={styles.centred}>
                {t('cardSubtitle')}
              </Text>
            </Stack>

            {error === 'blocked' ? (
              <FormBanner title={t('blockedTitle')} description={t('blocked')} />
            ) : null}

            <SignInForm next={next} />

            <Divider label={t('or')} />

            {/* v2 §5: a student arriving with a code goes to the code box. */}
            <Button href="/join" variant="secondary" size="lg" width="100%" label={t('haveCode')} />

            <Text type="supporting" color="secondary" display="block" className={styles.centred}>
              {t('help')}
            </Text>
          </Stack>
        </Card>

        <HStack gap={3} vAlign="center" justify="center" wrap="wrap">
          <LanguageSwitcher />
        </HStack>

        <Text type="supporting" color="secondary" display="block" className={styles.centred}>
          {t('footerNote')} {t('mobileFooter')}
        </Text>

        {/* The creator credit is code, not a setting (Phase 2 §G1.3). */}
        <Text type="supporting" color="secondary" display="block" className={styles.centred}>
          {tCommon('craftedBy', {name: CREATOR})} ·{' '}
          <AstryxLink href="/about" type="supporting">
            {tCommon('about')}
          </AstryxLink> ·{' '}
          <AstryxLink href="/help" type="supporting">
            {tCommon('help')}
          </AstryxLink>{' '}
          ·{' '}
          <AstryxLink href="/privacy" type="supporting">
            {tCommon('privacy')}
          </AstryxLink>
        </Text>
      </Stack>
    </Center>
  );
}
