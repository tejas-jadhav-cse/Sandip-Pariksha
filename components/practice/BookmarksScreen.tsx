'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Tab, TabList} from '@astryxdesign/core/TabList';
import {Text} from '@astryxdesign/core/Text';
import {startPracticeAction, toggleBookmarkAction} from '@/app/s/(app)/practice/actions';
import styles from './Practice.module.css';
import type {QuestionTypeCode} from './types';

/**
 * Bookmarks and mistakes (spec §12.2).
 *
 * Two lists that answer the same question from opposite directions: one the
 * student chose, one their answers chose for them. The question text is here
 * and the answer is not — a bookmark is something to go back and work out, not
 * a flashcard with the back showing.
 */

export interface SavedQuestionView {
  questionId: string;
  type: QuestionTypeCode;
  body: string;
  marks: number;
  conceptCode: string;
  conceptName: string;
  chapterCode: string;
  chapterName: string;
}

export function BookmarksScreen({
  bookmarks,
  mistakes,
}: {
  bookmarks: SavedQuestionView[];
  mistakes: SavedQuestionView[];
}) {
  const t = useTranslations('practice');
  const router = useRouter();
  const [tab, setTab] = useState<'bookmarks' | 'mistakes'>(
    bookmarks.length === 0 && mistakes.length > 0 ? 'mistakes' : 'bookmarks',
  );
  const [removed, setRemoved] = useState<string[]>([]);
  const [pending, startTransition] = useTransition();

  const practise = () => {
    startTransition(async () => {
      const started = await startPracticeAction({
        kind: tab === 'bookmarks' ? 'BOOKMARKS' : 'PRACTICE',
      });
      if (started.ok) router.push(`/s/practice/run/${started.attemptId}`);
    });
  };

  const shown = (tab === 'bookmarks' ? bookmarks : mistakes).filter(
    (question) => !removed.includes(question.questionId),
  );

  return (
    <Stack gap={5} className={styles.page}>
      <Stack gap={1}>
        <Heading level={1}>{t('savedTitle')}</Heading>
        <Text color="secondary">{t('savedSubtitle')}</Text>
      </Stack>

      <TabList value={tab} onChange={(value: string) => setTab(value as typeof tab)} hasDivider>
        <Tab value="bookmarks" label={t('tab.bookmarks')} />
        <Tab value="mistakes" label={t('tab.mistakes')} />
      </TabList>

      {shown.length > 0 ? (
        <HStack gap={2}>
          <Button
            variant="primary"
            label={
              tab === 'bookmarks'
                ? t('practiseBookmarks', {count: shown.length})
                : t('practiseMistakes', {count: shown.length})
            }
            onClick={practise}
            isDisabled={pending}
          />
        </HStack>
      ) : null}

      {shown.length === 0 ? (
        <EmptyState title={t(`empty.${tab}.title`)} description={t(`empty.${tab}.body`)} />
      ) : (
        <Stack gap={3}>
          {shown.map((question) => (
            <Card key={question.questionId} padding={4}>
              <Stack gap={2}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Badge variant="neutral" label={t(`typeShort.${question.type}`)} />
                  <Text color="secondary" type="supporting">
                    {question.chapterName} · {question.conceptCode} {question.conceptName}
                  </Text>
                </HStack>
                <Text>{question.body}</Text>
                {tab === 'bookmarks' ? (
                  <HStack gap={2}>
                    <Button
                      variant="ghost"
                      size="sm"
                      label={t('removeBookmark')}
                      isDisabled={pending}
                      onClick={() => {
                        const id = question.questionId;
                        startTransition(async () => {
                          await toggleBookmarkAction(id);
                          setRemoved((all) => [...all, id]);
                        });
                      }}
                    />
                  </HStack>
                ) : null}
              </Stack>
            </Card>
          ))}
        </Stack>
      )}
    </Stack>
  );
}
