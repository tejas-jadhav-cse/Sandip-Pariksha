'use client';

import Link from 'next/link';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';

/**
 * Practice on one concept (design/StudentChapter.dc.html).
 *
 * A link, not a test that starts on the card: a practice session is drawn
 * when it is opened (v2 §4), and a student who came to read the concept
 * leaves nothing behind by reading it.
 */
export function ConceptPracticeCard({
  conceptCode,
  conceptName,
}: {
  conceptCode: string;
  conceptName: string;
}) {
  const t = useTranslations('practice');

  return (
    <Card padding={6}>
      <Stack gap={3}>
        <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap">
          <Heading level={3}>{t('quickTestTitle', {name: conceptName})}</Heading>
          <Text color="secondary" type="supporting">
            {t('sessionMeta')}
          </Text>
        </HStack>
        <Text color="secondary">{t('quickTestBlurb')}</Text>
        <HStack gap={2} wrap="wrap">
          <Button
            as={Link}
            href={`/s/practice/session?concept=${encodeURIComponent(conceptCode)}`}
            variant="primary"
            label={t('startQuickTest')}
          />
        </HStack>
      </Stack>
    </Card>
  );
}
