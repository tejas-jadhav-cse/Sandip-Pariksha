import Link from 'next/link';
import {getTranslations} from 'next-intl/server';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Stack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {ViewAsBanner} from '@/components/shell/ViewAsBanner';
import {getCurrentUser} from '@/lib/auth/current-user';
import {homePathFor} from '@/lib/rbac';

/**
 * Chrome-free frame for the board-style exam screen (spec §10): no sidebar,
 * no language switch, nothing that can navigate a student out of a paper.
 * The full screen, its timer and the integrity layer are built in M7.
 *
 * Deliberately no sign-in guard here: each exam page guards itself, because
 * only the page knows the attempt id a signed-out student must be returned to.
 *
 * The one thing decided here is view-as (spec §12.4): a super admin looking
 * at the app as a student gets this notice instead of an exam screen or a
 * live lobby. Those pages start the clock, go full screen, autosave and join
 * the live-exam socket — all writes, all refused in view-as — so the honest
 * thing to show is that they stay closed (lib/auth/view-as-policy.ts). The
 * pages themselves refuse too (lib/auth/guard.ts), before reading the paper.
 */
export default async function ExamLayout({children}: {children: React.ReactNode}) {
  const user = await getCurrentUser();
  if (!user?.viewAs) return children;

  const t = await getTranslations('viewAs');
  const tErrors = await getTranslations('errors');

  return (
    <Stack as="main" padding={6} vAlign="center" hAlign="center" minHeight="100dvh">
      <VStack gap={4} maxWidth={520}>
        <ViewAsBanner container="card" />
        <Card padding={6}>
          <Stack gap={4}>
            <Stack gap={2}>
              <Heading level={1}>{t('examClosedTitle')}</Heading>
              <Text color="secondary" display="block">
                {t('examClosedBody')}
              </Text>
            </Stack>
            <Button
              as={Link}
              href={homePathFor(user.role)}
              variant="primary"
              label={tErrors('goHome')}
            />
          </Stack>
        </Card>
      </VStack>
    </Stack>
  );
}
