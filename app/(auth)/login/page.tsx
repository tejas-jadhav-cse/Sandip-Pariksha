import type {Metadata} from 'next';
import {redirect} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Divider} from '@astryxdesign/core/Divider';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {BrandMark} from '@/components/BrandMark';
import {LanguageSwitcher} from '@/components/LanguageSwitcher';
import {AuthFrame} from '@/components/auth/AuthFrame';
import {FormBanner} from '@/components/auth/FormBanner';
import {SignInForm} from '@/components/auth/SignInForm';
import {getCurrentUser} from '@/lib/auth/current-user';
import {CREATOR, displayCollegeName, getBranding} from '@/lib/branding';
import {homePathFor} from '@/lib/rbac';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('login');
  return {title: t('metaTitle')};
}

/**
 * Students and faculty sign in here. The layout is the Astryx `login-card`
 * template, shared by every sign-in screen through `AuthFrame` (D-137): one centred column with the college lockup, a card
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
    <AuthFrame
      lockup={
        <VStack gap={3} hAlign="center">
          <BrandMark
            title={branding.appName}
            subtitle={displayCollegeName(branding, tCommon('collegeName'))}
            logoPath={branding.logoPath}
          />
          <Badge variant="neutral" label={tCommon('subjectBadge')} />
          {branding.tagline ? (
            <Text color="secondary" justify="center" display="block">
              {branding.tagline}
            </Text>
          ) : null}
        </VStack>
      }
      title={t('cardTitle')}
      subtitle={t('cardSubtitle')}
      footer={
        <VStack gap={3} hAlign="center">
          <LanguageSwitcher />
          <Text type="supporting" color="secondary" justify="center" display="block">
            {t('footerNote')} {t('mobileFooter')}
          </Text>
          {/* The creator credit is code, not a setting (Phase 2 §G1.3). */}
          <Text type="supporting" color="secondary" justify="center" display="block">
            {tCommon('craftedBy', {name: CREATOR})} ·{' '}
            <AstryxLink href="/about" type="supporting">
              {tCommon('about')}
            </AstryxLink>{' '}
            ·{' '}
            <AstryxLink href="/help" type="supporting">
              {tCommon('help')}
            </AstryxLink>{' '}
            ·{' '}
            <AstryxLink href="/privacy" type="supporting">
              {tCommon('privacy')}
            </AstryxLink>
          </Text>
        </VStack>
      }
    >
      {error === 'blocked' ? (
        <FormBanner title={t('blockedTitle')} description={t('blocked')} />
      ) : null}

      <SignInForm next={next} />

      <Divider label={t('or')} />

      {/* v2 §5: a student arriving with a code goes to the code box. */}
      <Button href="/join" variant="secondary" size="lg" width="100%" label={t('haveCode')} />

      <Text type="supporting" color="secondary" justify="center" display="block">
        {t('help')}
      </Text>
    </AuthFrame>
  );
}
