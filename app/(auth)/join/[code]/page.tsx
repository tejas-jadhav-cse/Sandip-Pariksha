import type {Metadata} from 'next';
import {redirect} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {VStack} from '@astryxdesign/core/Stack';
import {AuthFrame} from '@/components/auth/AuthFrame';
import {SignInForm} from '@/components/auth/SignInForm';
import {LanguageSwitcher} from '@/components/LanguageSwitcher';
import {signOut} from '@/lib/auth/actions';
import {getCurrentUser} from '@/lib/auth/current-user';
import {homePathFor} from '@/lib/rbac';
import {requestContext} from '@/lib/auth/session';
import {normaliseExamCode} from '@/lib/live/code-format';
import {joinTitle, resolveJoinCode} from '@/lib/live/join';

/**
 * A shared exam link, `/join/abc-defg-hij` (v2 §5).
 *
 * Signed in as a student: the code is checked and they go straight on to
 * the instructions. Signed out: they sign in here, with their own PRN, and
 * land back on this address with the code intact. The code alone never
 * admits anyone.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('join');
  return {title: t('metaTitle')};
}

export default async function JoinLinkPage({params}: {params: Promise<{code: string}>}) {
  const {code: raw} = await params;
  const code = normaliseExamCode(decodeURIComponent(raw));
  const t = await getTranslations('join');
  const user = await getCurrentUser();

  if (user && user.role === 'STUDENT') {
    const {ip} = await requestContext();
    const outcome = await resolveJoinCode(user, code, ip);
    if (outcome.ok) redirect(outcome.href);
    return (
      <AuthFrame width={440} title={t('title')}>
        <Banner status="error" title={t(`error.${outcome.reason}`)} collapsible={false} />
        <Button href="/s/live" variant="primary" label={t('tryAnother')} />
      </AuthFrame>
    );
  }

  const title = user ? null : await joinTitle(code);

  return (
    <AuthFrame
      width={440}
      title={title ? t('signInTo', {title}) : t('signInToJoin')}
      subtitle={t('signInWhy')}
      footer={<LanguageSwitcher />}
    >
      {user ? (
        // A teacher's or admin's session cannot sit an exam. Say so, and give
        // both ways on: back to their own work, or out so a student can sign in.
        <VStack gap={3}>
          <Banner status="warning" title={t('studentsOnly')} collapsible={false} />
          <Button href={homePathFor(user.role)} variant="primary" label={t('goToMyHome')} />
          <form action={signOut}>
            <Button type="submit" variant="secondary" width="100%" label={t('signOutToJoin')} />
          </form>
        </VStack>
      ) : (
        <SignInForm next={`/join/${code}`} />
      )}
    </AuthFrame>
  );
}
