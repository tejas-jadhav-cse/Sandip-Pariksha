'use client';

import {useMemo, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxList, CheckboxListItem} from '@astryxdesign/core/CheckboxList';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {VStack} from '@astryxdesign/core/Stack';
import {Table, type TableColumn, pixel, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {startPracticeAction} from '@/app/s/(app)/practice/actions';
import {PageSection} from '@/components/layout/PageFrame';
import type {Blueprint, SectionCode} from '@/lib/engine/blueprint';
import {summariseCustomMock} from '@/lib/engine/paper';
import type {CustomChapterView} from './types';

/**
 * The custom mock builder (design/StudentPractice.dc.html), on the Astryx
 * two-column form template (D-137): the chapters to choose on the left as a
 * checkbox list, the paper they make on the right as one summary card.
 *
 * The arithmetic runs in the browser so the totals move as a chapter is
 * ticked — and it runs through `summariseCustomMock`, the same pure function
 * the server generates from. A second copy of "marks ÷ marks-each, rounded up
 * to five minutes" would be a copy that drifts, and the student would find out
 * by starting a paper that was not the one the aside promised.
 *
 * The blueprint travels to the browser to make that possible. It is the
 * board's published pattern and the chapter pages already print it, so there
 * is nothing in it a student should not have.
 */

/** Q8A and Q8B are two questions of one section, as a student thinks of it. */
const DISPLAY_SECTIONS: readonly SectionCode[] = ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8A'];

type MixRow = {section: SectionCode; label: string; marks: number; questions: number};

export function CustomMockBuilder({
  blueprint,
  chapters,
}: {
  blueprint: Blueprint;
  chapters: CustomChapterView[];
}) {
  const t = useTranslations('practice');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [chosen, setChosen] = useState<string[]>([]);
  const [problem, setProblem] = useState<string | null>(null);

  const summary = useMemo(() => summariseCustomMock(blueprint, chosen), [blueprint, chosen]);

  // One "Q8" row, the way the paper prints it and the design shows it.
  const rows: MixRow[] = DISPLAY_SECTIONS.map((code) => {
    const mine = summary.rows.filter((row) =>
      code === 'Q8A' ? row.section.startsWith('Q8') : row.section === code,
    );
    return {
      section: code,
      label: t(`section.${code === 'Q8A' ? 'Q8' : code}`),
      marks: mine.reduce((total, row) => total + row.marks, 0),
      questions: mine.reduce((total, row) => total + row.questions, 0),
    };
  });

  // A section the chosen chapters put nothing into is greyed, not hidden: the
  // student sees the whole board pattern and which part of it they are taking.
  const tone = (row: MixRow) => (row.marks > 0 ? 'primary' : 'disabled');
  const columns: TableColumn<MixRow>[] = [
    {
      key: 'label',
      header: t('columnSection'),
      width: proportional(1),
      renderCell: (row) => <Text color={tone(row)}>{row.label}</Text>,
    },
    {
      key: 'questions',
      header: t('columnQs'),
      width: pixel(64),
      align: 'end',
      renderCell: (row) => (
        <Text color={tone(row)} hasTabularNumbers>
          {row.questions}
        </Text>
      ),
    },
    {
      key: 'marks',
      header: t('columnMarks'),
      width: pixel(72),
      align: 'end',
      renderCell: (row) => (
        <Text color={tone(row)} weight="semibold" hasTabularNumbers>
          {row.marks}
        </Text>
      ),
    },
  ];

  const choose = (codes: string[]) => {
    setProblem(null);
    setChosen(codes);
  };

  const start = () => {
    setProblem(null);
    startTransition(async () => {
      const started = await startPracticeAction({kind: 'CUSTOM', chapterCodes: chosen});
      if (started.ok) {
        router.push(`/s/exam/${started.attemptId}`);
        return;
      }
      setProblem(
        started.reason === 'short'
          ? t('shortBank', {
              cells: started.shortCells
                .map((cell) => t('shortCell', {chapter: cell.chapterCode, section: cell.section}))
                .join(', '),
            })
          : t('cannotBuild'),
      );
    });
  };

  return (
    <Grid columns={{minWidth: 320, max: 2}} gap={6} align="start">
      <PageSection title={t('chooseChapters')} description={t('boardProportion')}>
        <Card padding={2}>
          <CheckboxList
            label={t('chooseChapters')}
            isLabelHidden
            value={chosen}
            onChange={choose}
            hasDividers
            isDisabled={pending}
          >
            {chapters.map((chapter) => (
              <CheckboxListItem
                key={chapter.code}
                value={chapter.code}
                label={`${chapter.number} ${chapter.name}`}
                description={t('marksInBoardPaper', {marks: chapter.boardMarks})}
              />
            ))}
          </CheckboxList>
        </Card>
      </PageSection>

      <Card padding={5}>
        <VStack gap={5}>
          <Text type="supporting" color="secondary" weight="semibold">
            {t('yourCustomMock')}
          </Text>

          {/* The three totals are the only headings on the page that are
              bare numbers. */}
          <Grid columns={3} gap={4}>
            {[
              {value: summary.totalMarks, label: t('marks')},
              {value: summary.totalMarks > 0 ? summary.durationMin : 0, label: t('minutes')},
              {value: summary.totalQuestions, label: t('questions')},
            ].map((total) => (
              <VStack key={total.label} gap={0}>
                <Heading level={2} accessibilityLevel={3}>
                  {total.value}
                </Heading>
                <Text type="supporting" color="secondary">
                  {total.label}
                </Text>
              </VStack>
            ))}
          </Grid>

          <Table data={rows} columns={columns} idKey="section" density="compact" />

          {problem ? <Banner status="warning" collapsible={false} title={problem} /> : null}

          <VStack gap={2}>
            <Button
              variant="primary"
              size="lg"
              label={t('startInExamScreen')}
              onClick={start}
              isDisabled={pending || chosen.length === 0}
              width="100%"
            />
            <Text type="supporting" color="secondary">
              {t('durationNote', {
                duration: blueprint.durationMin,
                total: blueprint.totalMarks,
              })}
            </Text>
          </VStack>
        </VStack>
      </Card>
    </Grid>
  );
}
