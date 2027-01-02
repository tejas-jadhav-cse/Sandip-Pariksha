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
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Table, type TableColumn, pixel, proportional} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {startTimedPaperAction} from '@/app/s/(app)/tests/actions';
import {DifficultyMixField} from '@/components/papers/DifficultyMixField';
import {PageSection} from '@/components/layout/PageFrame';
import type {Blueprint, SectionCode} from '@/lib/engine/blueprint';
import type {DifficultyMix} from '@/lib/engine/difficulty';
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
 *
 * Starting the same chapters at the same difficulty again resumes the paper already open on them; a
 * different custom mock already under way is offered back first (UI review,
 * 19 Dec 2026), so a paper with its clock running is never abandoned by
 * accident.
 */

/** Q8A and Q8B are two questions of one section, as a student thinks of it. */
const DISPLAY_SECTIONS: readonly SectionCode[] = ['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7', 'Q8A'];

type MixRow = {section: SectionCode; label: string; marks: number; questions: number};

type Problem =
  | {kind: 'short'; text: string}
  | {kind: 'cannot'}
  | {kind: 'open'; attemptId: string; title: string; left: string};

export function CustomMockBuilder({
  blueprint,
  chapters,
}: {
  blueprint: Blueprint;
  chapters: CustomChapterView[];
}) {
  const t = useTranslations('practice');
  const level = useTranslations('difficultyMix');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [chosen, setChosen] = useState<string[]>([]);
  // Any difficulty until the student asks for a mix.
  const [mix, setMix] = useState<DifficultyMix | null>(null);
  const [problem, setProblem] = useState<Problem | null>(null);

  const summary = useMemo(() => summariseCustomMock(blueprint, chosen), [blueprint, chosen]);

  const sectionLabel = (code: SectionCode) => t(`section.${code.startsWith('Q8') ? 'Q8' : code}`);
  const chapterName = (code: string) => {
    const chapter = chapters.find((entry) => entry.code === code);
    return chapter ? `${chapter.number} ${chapter.name}` : code;
  };

  // One "Q8" row, the way the paper prints it and the design shows it.
  const rows: MixRow[] = DISPLAY_SECTIONS.map((code) => {
    const mine = summary.rows.filter((row) =>
      code === 'Q8A' ? row.section.startsWith('Q8') : row.section === code,
    );
    return {
      section: code,
      label: sectionLabel(code),
      marks: mine.reduce((total, row) => total + row.marks, 0),
      questions: mine.reduce((total, row) => total + row.questions, 0),
    };
  });

  // A section the chosen chapters put nothing into is quieter, not hidden:
  // the student sees the whole board pattern and which part of it they are
  // taking. Secondary text, not the disabled colour, which fails contrast.
  const tone = (row: MixRow) => (row.marks > 0 ? 'primary' : 'secondary');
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

  const allChosen = chosen.length === chapters.length && chapters.length > 0;

  const start = (replaceOpen = false) => {
    setProblem(null);
    startTransition(async () => {
      const started = await startTimedPaperAction({
        kind: 'CUSTOM',
        chapterCodes: chosen,
        mix,
        replaceOpen,
      });
      if (started.ok) {
        router.push(`/s/exam/${started.attemptId}`);
        return;
      }
      if (started.reason === 'open') {
        const seconds = started.open.secondsLeft ?? 0;
        setProblem({
          kind: 'open',
          attemptId: started.open.attemptId,
          title: started.open.title,
          left:
            seconds >= 3600
              ? t('openLeftHours', {
                  hours: Math.floor(seconds / 3600),
                  minutes: Math.floor((seconds % 3600) / 60),
                })
              : t('openLeftMinutes', {minutes: Math.max(1, Math.floor(seconds / 60))}),
        });
        return;
      }
      if (started.reason === 'short') {
        setProblem({
          kind: 'short',
          text: t('shortBank', {
            cells: started.shortCells
              .map((cell) =>
                t('shortCell', {
                  chapter: chapterName(cell.chapterCode ?? ''),
                  section: sectionLabel(cell.section),
                }),
              )
              .join('; '),
          }),
        });
        return;
      }
      setProblem({kind: 'cannot'});
    });
  };

  return (
    <Grid columns={{minWidth: 320, max: 2}} gap={6} align="start">
      <PageSection
        title={t('chooseChapters')}
        description={t('boardProportion')}
        actions={
          <Button
            variant="ghost"
            size="sm"
            label={allChosen ? t('clearChapters') : t('selectAllChapters')}
            onClick={() => choose(allChosen ? [] : chapters.map((chapter) => chapter.code))}
            isDisabled={pending}
          />
        }
      >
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

          <DifficultyMixField
            value={mix}
            onChange={(next) => {
              setProblem(null);
              setMix(next);
            }}
            questions={summary.totalQuestions}
            isDisabled={pending}
          />
          {mix ? (
            <Text type="supporting" color="secondary">
              {level('shortNote')}
            </Text>
          ) : null}

          {problem?.kind === 'short' ? (
            <Banner status="warning" collapsible={false} title={problem.text} />
          ) : problem?.kind === 'cannot' ? (
            <Banner status="warning" collapsible={false} title={t('cannotBuild')} />
          ) : problem?.kind === 'open' ? (
            <Banner
              status="info"
              collapsible={false}
              title={t('openTitle', {title: problem.title, left: problem.left})}
              description={t('openBody')}
            >
              <HStack gap={2} wrap="wrap">
                <Button
                  href={`/s/exam/${problem.attemptId}`}
                  variant="primary"
                  size="sm"
                  label={t('openContinue')}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  label={t('openStartNew')}
                  onClick={() => start(true)}
                  isLoading={pending}
                />
              </HStack>
            </Banner>
          ) : null}

          <VStack gap={2}>
            <Button
              variant="primary"
              size="lg"
              label={t('startInExamScreen')}
              onClick={() => start()}
              isDisabled={chosen.length === 0}
              isLoading={pending}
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
