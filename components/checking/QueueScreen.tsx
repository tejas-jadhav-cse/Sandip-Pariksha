import {getTranslations} from 'next-intl/server';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {List, ListItem} from '@astryxdesign/core/List';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {ClipboardCheck} from 'lucide-react';
import {PageSection} from '@/components/layout/PageFrame';
import type {QueuePaper, QueueQuestion} from '@/lib/checking/service';

/**
 * The checking queue by paper (spec §12.3), inside the queue page's frame
 * (D-137).
 *
 * One section per paper, and inside it one row per question with how many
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

  if (papers.length === 0) {
    return (
      <EmptyState
        icon={<ClipboardCheck size={32} aria-hidden="true" />}
        title={t('emptyTitle')}
        description={t('emptyBody')}
      />
    );
  }

  return (
    <VStack gap={6}>
      {papers.map((paper) => (
        <PageSection
          key={paper.paperId}
          title={paper.title}
          description={t('paperMeta', {stream: paper.streamName, students: paper.students})}
          actions={
            <>
              <Badge variant="warning" label={t('pendingCount', {count: paper.pending})} />
              {paper.checked > 0 ? (
                <Badge variant="success" label={t('checkedCount', {count: paper.checked})} />
              ) : null}
            </>
          }
        >
          <Card padding={2}>
            <List hasDividers>
              {(questionsByPaper[paper.paperId] ?? []).map((question) => (
                <ListItem
                  key={question.questionId}
                  label={<Text weight="semibold">{question.label}</Text>}
                  endContent={
                    <HStack gap={3} vAlign="center">
                      <Text
                        type="supporting"
                        color={question.remaining === 0 ? 'secondary' : 'primary'}
                      >
                        {question.remaining === 0
                          ? t('allChecked')
                          : t('leftCount', {count: question.remaining})}
                      </Text>
                      {/* Secondary, as in the by-question view: a row action,
                          not the page's one primary (D-57, D-120). */}
                      <Button
                        href={`/f/checking/${paper.paperId}/${question.questionId}${question.remaining > 0 ? '' : '?review=1'}`}
                        variant="secondary"
                        size="sm"
                        label={question.remaining > 0 ? t('check') : t('review')}
                      />
                    </HStack>
                  }
                />
              ))}
            </List>
          </Card>
        </PageSection>
      ))}
    </VStack>
  );
}
