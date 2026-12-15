import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {getTranslations} from 'next-intl/server';
import {Hourglass} from 'lucide-react';

/**
 * What a Std 11 student sees everywhere a content area would be (spec §1, §2.5).
 *
 * Std 11 is built and seeded but not launched: its syllabus changes with
 * Maharashtra's NEP rollout for 2027-28, and will be loaded then as a new
 * version. Until the super admin turns the standard on, every learning page
 * says so rather than showing an empty tree, which would read as a fault.
 */
export async function ComingSoon({standardNumber}: {standardNumber: number}) {
  const t = await getTranslations('syllabus');
  const tCommon = await getTranslations('common');

  return (
    <Card padding={6}>
      <Stack gap={3}>
        <HStack gap={2} vAlign="center">
          <Hourglass size={20} aria-hidden="true" />
          <Heading level={2}>{tCommon('comingSoon')}</Heading>
        </HStack>
        <Text color="secondary">{t('comingSoonBody', {standard: standardNumber})}</Text>
        <Text color="secondary" type="supporting">
          {t('comingSoonHint')}
        </Text>
      </Stack>
    </Card>
  );
}
