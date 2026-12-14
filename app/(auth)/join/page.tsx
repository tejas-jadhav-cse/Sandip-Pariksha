import {getTranslations} from 'next-intl/server';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Stack} from '@astryxdesign/core/Stack';
import {JoinCodeForm} from '@/components/live/JoinCodeForm';
import styles from '@/components/live/JoinPublic.module.css';

/** "Have a test code?" from the sign-in page (v2 §5): a code box, then /join/<code>. */
export default async function JoinCodePage() {
  const t = await getTranslations('join');
  return (
    <Stack className={styles.page}>
      <Card padding={6} className={styles.card}>
        <Stack gap={4}>
          <Heading level={1}>{t('title')}</Heading>
          <JoinCodeForm />
        </Stack>
      </Card>
    </Stack>
  );
}
