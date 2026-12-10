'use client';

import {useMemo, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {startPracticeAction} from '@/app/s/(app)/practice/actions';
import type {Blueprint, SectionCode} from '@/lib/engine/blueprint';
import {summariseCustomMock} from '@/lib/engine/paper';
import styles from './Practice.module.css';
import type {CustomChapterView} from './types';

/**
 * The custom mock builder (design/StudentPractice.dc.html).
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
  const rows = DISPLAY_SECTIONS.map((code) => {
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

  const toggle = (code: string) => {
    setProblem(null);
    setChosen((all) => (all.includes(code) ? all.filter((c) => c !== code) : [...all, code]));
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
    // HStack, not Stack with a row in CSS: Astryx sets the direction on the
    // component, and a class in a module cannot win against it.
    <HStack gap={4} wrap="wrap" vAlign="start" className={styles.builder}>
      <Stack gap={3} className={styles.chapterColumn}>
        <HStack gap={2} vAlign="end" hAlign="between" wrap="wrap">
          <Heading level={2}>{t('chooseChapters')}</Heading>
          <Text color="secondary" type="supporting">
            {t('boardProportion')}
          </Text>
        </HStack>

        <Stack gap={3} className={styles.chapterGrid}>
          {chapters.map((chapter) => (
            <Card key={chapter.code} padding={4}>
              <CheckboxInput
                label={`${chapter.number} ${chapter.name}`}
                description={t('marksInBoardPaper', {marks: chapter.boardMarks})}
                value={chosen.includes(chapter.code)}
                onChange={() => toggle(chapter.code)}
                isDisabled={pending}
              />
            </Card>
          ))}
        </Stack>
      </Stack>

      <Card padding={5} className={styles.summary}>
        <Stack gap={4}>
          <Text weight="semibold" type="supporting" color="secondary" display="block">
            {t('yourCustomMock')}
          </Text>

          <Stack gap={2} className={styles.tiles}>
            {[
              {value: summary.totalMarks, label: t('marks')},
              {value: summary.totalMarks > 0 ? summary.durationMin : 0, label: t('minutes')},
              {value: summary.totalQuestions, label: t('questions')},
            ].map((tile) => (
              <Stack key={tile.label} gap={0} className={styles.tile}>
                <Heading level={3}>{tile.value}</Heading>
                <Text color="secondary" type="supporting">
                  {tile.label}
                </Text>
              </Stack>
            ))}
          </Stack>

          <table className={styles.mixTable}>
            <thead>
              <tr>
                <th>
                  <Text color="secondary" type="supporting" weight="semibold">
                    {t('columnSection')}
                  </Text>
                </th>
                <th>
                  <Text color="secondary" type="supporting" weight="semibold">
                    {t('columnQs')}
                  </Text>
                </th>
                <th className={styles.mixNumber}>
                  <Text color="secondary" type="supporting" weight="semibold">
                    {t('columnMarks')}
                  </Text>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.section}>
                  <td>
                    <Text color={row.marks > 0 ? 'primary' : 'disabled'} type="supporting">
                      {row.label}
                    </Text>
                  </td>
                  <td>
                    <Text color={row.marks > 0 ? 'primary' : 'disabled'} type="supporting">
                      {row.questions}
                    </Text>
                  </td>
                  <td className={styles.mixNumber}>
                    <Text
                      color={row.marks > 0 ? 'primary' : 'disabled'}
                      type="supporting"
                      weight="semibold"
                    >
                      {row.marks}
                    </Text>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {problem ? <Banner status="warning" collapsible={false} title={problem} /> : null}

          <Button
            variant="primary"
            label={t('startInExamScreen')}
            onClick={start}
            isDisabled={pending || chosen.length === 0}
            width="100%"
          />

          <Text color="secondary" type="supporting">
            {t('durationNote', {
              duration: blueprint.durationMin,
              total: blueprint.totalMarks,
            })}
          </Text>
        </Stack>
      </Card>
    </HStack>
  );
}
