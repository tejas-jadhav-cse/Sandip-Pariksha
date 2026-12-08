import Link from 'next/link';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';

export default function NotFound() {
  const t = useTranslations('errors');

  return (
    <Stack padding={6} vAlign="center" hAlign="center" minHeight="100dvh">
      <Card maxWidth={480} padding={6}>
        <Stack gap={3}>
          <Heading level={1}>{t('notFoundTitle')}</Heading>
          <Text color="secondary">{t('notFoundBody')}</Text>
          <Button as={Link} href="/" variant="primary" label={t('goHome')} />
        </Stack>
      </Card>
    </Stack>
  );
}
