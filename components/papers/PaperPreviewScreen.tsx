'use client';

import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CodeBlock} from '@astryxdesign/core/CodeBlock';
import {Divider} from '@astryxdesign/core/Divider';
import {List, ListItem} from '@astryxdesign/core/List';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {BackLink} from '@/components/layout/BackLink';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import type {PaperPreviewView} from '@/lib/papers/service';
import {OPTION_LETTERS} from '@/lib/questions/definition';
import {DifficultyResult} from './PaperGenerator';
import {KindBadge, statusLabel} from './PapersScreen';

/**
 * A model paper, PYQ or live exam paper as the teacher checks it before
 * publishing (D-126):
 * every section in board order, every question with its answer underneath.
 * Read-only; the details are edited from the list. On the Astryx detail-page
 * template (D-137): the back link and the paper's chips in the header, one
 * section per board section.
 */
export function PaperPreviewScreen({paper}: {paper: PaperPreviewView}) {
  const t = useTranslations('papers');
  const back = useTranslations('back');
  const level = useTranslations('difficultyMix');
  const bank = useTranslations('questions');

  return (
    <PageFrame
      title={paper.title}
      before={<BackLink href={`/f/papers?course=${paper.courseId}`} label={back('papers')} />}
      subtitle={t('previewMeta', {marks: paper.totalMarks, minutes: paper.durationMin ?? 0})}
      meta={
        <>
          <KindBadge paper={paper} />
          <Badge
            variant={paper.status === 'PUBLISHED' ? 'green' : 'neutral'}
            label={statusLabel(paper, t)}
          />
        </>
      }
      actions={
        paper.hasPdf ? (
          <Button
            href={`/api/papers/${paper.id}/pdf`}
            variant="secondary"
            label={t('downloadPdf')}
          />
        ) : undefined
      }
    >
      {paper.generated ? <DifficultyResult {...paper.generated} /> : null}

      {paper.sections.map((section) => (
        <PageSection key={section.code} title={t(`section.${section.code}`)}>
          <Card padding={5}>
            <VStack gap={4}>
              {section.questions.map((question, index) => (
                <VStack key={question.id} gap={4}>
                  {index > 0 ? <Divider /> : null}
                  <VStack gap={2}>
                    <HStack gap={2} vAlign="center" wrap="wrap">
                      <Text weight="semibold">
                        {section.code}.{index + 1}
                      </Text>
                      <Text type="supporting" color="secondary">
                        {t('questionMeta', {marks: question.marks, concept: question.conceptCode})}
                        {` · ${level(`level.${question.difficulty}`)}`}
                      </Text>
                      {question.liveUses > 0 ? (
                        <Badge
                          variant="blue"
                          label={bank('liveUses', {count: question.liveUses})}
                        />
                      ) : null}
                    </HStack>
                    {question.type === 'CODE' ? (
                      <CodeBlock
                        code={question.body}
                        hasLanguageLabel={false}
                        hasCopyButton={false}
                        isWrapped
                        width="100%"
                      />
                    ) : (
                      <Text>{question.body}</Text>
                    )}
                    {question.options.length > 0 ? (
                      <List density="compact" edge="flush">
                        {question.options.map((option, optionIndex) => (
                          <ListItem
                            key={option}
                            label={`${OPTION_LETTERS[optionIndex] ?? optionIndex + 1}. ${option}`}
                          />
                        ))}
                      </List>
                    ) : null}
                    <Card variant="green" padding={3}>
                      <Text>{t('answer', {answer: question.answer})}</Text>
                    </Card>
                  </VStack>
                </VStack>
              ))}
            </VStack>
          </Card>
        </PageSection>
      ))}
    </PageFrame>
  );
}
