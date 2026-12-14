import {redirect} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {SignInForm} from '@/components/auth/SignInForm';
import {LanguageSwitcher} from '@/components/LanguageSwitcher';
import styles from '@/components/live/JoinPublic.module.css';
import {getCurrentUser} from '@/lib/auth/current-user';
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
      <Stack className={styles.page}>
        <Card padding={6} className={styles.card}>
          <Stack gap={4}>
            <Heading level={1}>{t('title')}</Heading>
            <Banner status="error" title={t(`error.${outcome.reason}`)} collapsible={false} />
            <Button as="a" href="/s/live" variant="primary" label={t('tryAnother')} />
          </Stack>
        </Card>
      </Stack>
    );
  }

  const title = user ? null : await joinTitle(code);

  return (
    <Stack className={styles.page}>
      <Card padding={6} className={styles.card}>
        <Stack gap={4}>
          <Stack gap={1}>
            <Heading level={1}>
              {title ? t('signInTo', {title}) : t('signInToJoin')}
            </Heading>
            <Text color="secondary">{t('signInWhy')}</Text>
          </Stack>
          {user ? (
            // A teacher's or admin's session cannot sit an exam.
            <Banner status="warning" title={t('studentsOnly')} collapsible={false} />
          ) : (
            <SignInForm next={`/join/${code}`} />
          )}
          <LanguageSwitcher />
        </Stack>
      </Card>
    </Stack>
  );
}
