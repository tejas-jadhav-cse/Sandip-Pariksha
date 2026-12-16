import {getTranslations} from 'next-intl/server';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {BackButton} from '@/components/shell/BackButton';
import {Text} from '@astryxdesign/core/Text';
import {requireUser} from '@/lib/auth/current-user';
import {studentContext} from '@/lib/attempts/context';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {CustomMockBuilder} from '@/components/practice/CustomMockBuilder';
import styles from '@/components/practice/Practice.module.css';

/**
 * "Build your own" (v2 §3): the custom-mock builder, reached from the Mock
 * test tab. It is no longer a tab of its own.
 */

export const dynamic = 'force-dynamic';

export default async function BuildMockPage() {
  const user = await requireUser('/s/tests/build');
  const context = await studentContext(user);
  if (!context || !context.standardIsLive) {
    return <ComingSoon standardNumber={user.student?.standardNumber ?? 11} />;
  }
  const t = await getTranslations('tests');
  const back = await getTranslations('back');

  return (
    <Stack gap={5} className={styles.page}>
      <Stack gap={1}>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <BackButton href="/s/tests" label={back('tests')} />
          <Heading level={1}>{t('buildTitle')}</Heading>
        </HStack>
        <Text color="secondary">{t('buildSubtitle')}</Text>
      </Stack>
      <CustomMockBuilder blueprint={context.blueprint} chapters={context.chapters} />
    </Stack>
  );
}
