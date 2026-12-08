import {useTranslations} from 'next-intl';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Text} from '@astryxdesign/core/Text';
import {Badge} from '@astryxdesign/core/Badge';
import {Stack, HStack} from '@astryxdesign/core/Stack';

/**
 * Stub shown on routes whose screen is built in a later milestone, so the
 * navigation is complete and walkable from M0 onwards.
 */
export function Placeholder({title, milestone}: {title: string; milestone: string}) {
  const t = useTranslations('placeholder');

  return (
    <Stack gap={4} maxWidth={720}>
      <HStack gap={2} vAlign="center">
        <Heading level={1}>{title}</Heading>
        <Badge variant="neutral" label={milestone} />
      </HStack>
      <Card>
        <Stack gap={1}>
          <Heading level={3}>{t('title')}</Heading>
          <Text color="secondary">{t('body')}</Text>
        </Stack>
      </Card>
    </Stack>
  );
}
