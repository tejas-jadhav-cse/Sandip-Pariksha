import type {Metadata} from 'next';
import {useTranslations} from 'next-intl';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';

export const metadata: Metadata = {title: 'Change password'};

/**
 * Forced when `User.mustChangePassword` is set (spec §12.1).
 * The form and its server action arrive in M2.
 */
export default function ChangePasswordPage() {
  const t = useTranslations('changePassword');
  const tPlaceholder = useTranslations('placeholder');

  return (
    <Stack as="main" padding={6} vAlign="center" hAlign="center" minHeight="100dvh">
      <Card maxWidth={440} padding={6}>
        <Stack gap={3}>
          <Heading level={1}>{t('title')}</Heading>
          <Text color="secondary">{t('description')}</Text>
          <Text type="supporting" color="secondary">
            {tPlaceholder('body')}
          </Text>
        </Stack>
      </Card>
    </Stack>
  );
}
