import Link from 'next/link';
import {getTranslations} from 'next-intl/server';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import type {CurrentUser} from '@/lib/auth/current-user';
import {homePathFor} from '@/lib/rbac';

/**
 * Shown in place of a page the signed-in user's role may not open
 * (spec §6, §16).
 *
 * The URL is left alone rather than redirected: a student who followed a
 * faculty link should see plainly that the page exists and is not theirs,
 * instead of being bounced somewhere and wondering what happened.
 *
 * This is the message, not the enforcement. The guard that renders it runs on
 * the server, and every action and route handler checks again before it reads
 * or writes anything.
 */
export async function AccessDenied({user}: {user: CurrentUser}) {
  const t = await getTranslations('errors');

  return (
    <Stack as="main" padding={6} vAlign="center" hAlign="center" minHeight="100dvh">
      <Card maxWidth={440} padding={6}>
        <Stack gap={4}>
          <Stack gap={2}>
            <Heading level={1}>{t('notAllowedTitle')}</Heading>
            <Text color="secondary" display="block">
              {t('notAllowedBody')}
            </Text>
            <Text type="supporting" color="secondary" display="block">
              {t('notAllowedSignedInAs', {loginId: user.loginId})}
            </Text>
          </Stack>

          <Button as={Link} href={homePathFor(user.role)} variant="primary" label={t('goHome')} />
        </Stack>
      </Card>
    </Stack>
  );
}
