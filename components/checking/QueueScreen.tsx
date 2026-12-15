import Link from 'next/link';
import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {ClipboardCheck} from 'lucide-react';
import type {QueuePaper, QueueQuestion} from '@/lib/checking/service';
import styles from './Checking.module.css';

/**
 * The checking queue (spec §12.3, design/FacultyDashboard.dc.html).
 *
 * One card per paper, and inside it one row per question with how many
 * answers are left. That is the unit of work: a teacher picks up "Unit Test 2
 * · Q7.3" and marks the same question across the class, which is both faster
 * and fairer than marking one student's paper end to end.
 */

export async function QueueScreen({
  papers,
  questionsByPaper,
}: {
  papers: QueuePaper[];
  questionsByPaper: Record<string, QueueQuestion[]>;
}) {
  const t = await getTranslations('checking');

  const totalPending = papers.reduce((sum, paper) => sum + paper.pending, 0);

  return (
    <Stack gap={5} className={styles.page}>
      <Stack gap={1}>
        <Heading level={1}>{t('queueTitle')}</Heading>
        <Text color="secondary">
          {totalPending > 0 ? t('queueSubtitle', {count: totalPending}) : t('queueClear')}
        </Text>
      </Stack>

      {papers.length === 0 ? (
        <EmptyState
          icon={<ClipboardCheck size={32} aria-hidden="true" />}
          title={t('emptyTitle')}
          description={t('emptyBody')}
        />
      ) : (
        <Stack gap={4}>
          {papers.map((paper) => (
            <Card key={paper.paperId} padding={5}>
              <Stack gap={3}>
                <HStack gap={3} vAlign="center" hAlign="between" wrap="wrap">
                  <Stack gap={1}>
                    <Heading level={2}>{paper.title}</Heading>
                    <Text color="secondary" type="supporting">
                      {t('paperMeta', {
                        stream: paper.streamName,
                        students: paper.students,
                      })}
                    </Text>
                  </Stack>
                  <HStack gap={2} vAlign="center">
                    <Badge variant="warning" label={t('pendingCount', {count: paper.pending})} />
                    {paper.checked > 0 ? (
                      <Badge variant="success" label={t('checkedCount', {count: paper.checked})} />
                    ) : null}
                  </HStack>
                </HStack>

                <Stack gap={1} className={styles.questionList}>
                  {(questionsByPaper[paper.paperId] ?? []).map((question) => (
                    <HStack
                      key={question.questionId}
                      gap={3}
                      vAlign="center"
                      hAlign="between"
                      className={styles.questionRow}
                    >
                      <Text weight="semibold">{question.label}</Text>
                      <HStack gap={3} vAlign="center">
                        <Text
                          type="supporting"
                          color={question.remaining === 0 ? 'secondary' : 'primary'}
                        >
                          {question.remaining === 0
                            ? t('allChecked')
                            : t('leftCount', {count: question.remaining})}
                        </Text>
                        <Button
                          as={Link}
                          href={`/f/checking/${paper.paperId}/${question.questionId}${question.remaining > 0 ? '' : '?review=1'}`}
                          variant={question.remaining > 0 ? 'primary' : 'secondary'}
                          size="sm"
                          label={question.remaining > 0 ? t('check') : t('review')}
                        />
                      </HStack>
                    </HStack>
                  ))}
                </Stack>
              </Stack>
            </Card>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
