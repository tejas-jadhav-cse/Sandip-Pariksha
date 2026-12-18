'use client';

import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';

/**
 * Practice on one concept (design/StudentChapter.dc.html).
 *
 * A link, not a test that starts on the card: a practice session is drawn
 * when it is opened (v2 §4), and a student who came to read the concept
 * leaves nothing behind by reading it.
 *
 * A self-contained widget beside the concept's text, so it is a `Card` (D-137):
 * the eyebrow, the title, one line on what happens, and the one action.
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
    <Card padding={5}>
      <VStack gap={4}>
        <VStack gap={1}>
          <Text type="supporting" color="secondary">
            {t('sessionMeta')}
          </Text>
          <Heading level={3}>{t('quickTestTitle', {name: conceptName})}</Heading>
          <Text color="secondary">{t('quickTestBlurb')}</Text>
        </VStack>
        <HStack gap={2} wrap="wrap">
          <Button
            href={`/s/practice/session?concept=${encodeURIComponent(conceptCode)}`}
            variant="primary"
            label={t('startQuickTest')}
          />
        </HStack>
      </VStack>
    </Card>
  );
}
