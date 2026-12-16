'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {ConceptPracticeCard} from '../practice/ConceptPracticeCard';
import {BackButton} from '../shell/BackButton';
import {useIsPhone} from '../useIsPhone';
import styles from './ChapterScreen.module.css';
import type {ChapterView, ConceptView} from './student-types';

/**
 * Chapter and concept — design/StudentChapter.dc.html on a desktop,
 * design/ConceptMobile.dc.html on a phone.
 *
 * Desktop shows the concept together with the quick test under it. The
 * chapter's study material is its roadmap (D-123), linked from the header. A phone has no room for that, so the same three sections become
 * tabs. It is the one layout in this project that cannot be a media query:
 * tabs have to know which section is showing.
 *
 * The quick test is the paper engine's smallest paper: five objective
 * questions from this one concept, checked one at a time (spec §8.1).
 */

type Panel = 'explanation' | 'quiz';

export function ChapterScreen({
  chapter,
  streamName,
  initialConceptCode,
  roadmapHref,
}: {
  chapter: ChapterView;
  streamName: string;
  initialConceptCode: string | null;
  /** This chapter's roadmap, when one is up. */
  roadmapHref: string | null;
}) {
  const t = useTranslations('syllabus');
  const back = useTranslations('back');
  const isPhone = useIsPhone();

  // The eyebrow names the topic a concept sits under, as the design does —
  // "CONCEPT 3.2.1 · EVENTS" — so the flattened list carries it along.
  const concepts = chapter.topics.flatMap((topic) =>
    topic.concepts.map((entry) => ({...entry, topicName: topic.name})),
  );
  const [conceptCode, setConceptCode] = useState(initialConceptCode ?? concepts[0]?.code ?? '');
  const [panel, setPanel] = useState<Panel>('explanation');

  const concept = concepts.find((entry) => entry.code === conceptCode) ?? concepts[0] ?? null;

  const router = useRouter();
  const [starting, startTransition] = useTransition();

  /** The whole chapter's Q1–Q6, untimed, checked as you go (v2 §4). */
  const startChapterTest = () => {
    startTransition(() => {
      router.push(`/s/practice/session?chapter=${encodeURIComponent(chapter.code)}`);
    });
  };

  return (
    <Stack gap={5} className={styles.page}>
      <HStack gap={3} vAlign="center" wrap="wrap">
        {/* Its real parent: the syllabus index only redirects to the roadmaps. */}
        <BackButton href="/s/roadmap" label={back('allRoadmaps')} isCompact />
        <Text color="secondary" type="supporting">
          {streamName} / {t('breadcrumbChapter', {number: chapter.number})}
        </Text>
      </HStack>

      <HStack justify="between" vAlign="end" wrap="wrap" gap={4}>
        <Stack gap={2}>
          <Heading level={1}>
            {t('chapterHeading', {number: chapter.number, name: chapter.name})}
          </Heading>
          <HStack gap={2} vAlign="center" wrap="wrap">
            {chapter.boardMarks > 0 ? (
              <Badge variant="neutral" label={t('boardMarks', {marks: chapter.boardMarks})} />
            ) : null}
            {chapter.sectionBreakdown.length > 0 ? (
              <Text color="secondary" type="supporting">
                {chapter.sectionBreakdown
                  .map((entry) =>
                    entry.optional > 0
                      ? t('sectionMarksOr', {
                          section: entry.section,
                          marks: entry.marks,
                          optional: entry.optional,
                        })
                      : t('sectionMarks', {section: entry.section, marks: entry.marks}),
                  )
                  .join(' · ')}
              </Text>
            ) : null}
          </HStack>
        </Stack>

        <HStack gap={2} wrap="wrap">
          {roadmapHref ? (
            <Button variant="secondary" href={roadmapHref} label={t('chapterRoadmap')} />
          ) : null}
          {/* Live since M6 built chapter tests; it was a disabled M4
              placeholder until the engine behind it existed. */}
          <Button
            variant="primary"
            label={t('chapterTest')}
            isDisabled={starting}
            onClick={startChapterTest}
          />
        </HStack>
      </HStack>

      <Stack className={styles.panes}>
        <Card padding={3}>
          <Stack gap={1}>
            <HStack justify="between" vAlign="center" padding={2}>
              <Text weight="semibold">{t('topics')}</Text>
              <Text color="secondary" type="supporting">
                {t('doneOf', {done: chapter.doneCount, total: chapter.conceptCount})}
              </Text>
            </HStack>

            {chapter.topics.map((topic) => (
              <Stack key={topic.id} gap={1}>
                <HStack
                  as="div"
                  vAlign="center"
                  gap={2}
                  className={`${styles.treeRow} ${styles.treeTopic}`}
                >
                  <Stack as="span" className={`${styles.dot} ${styles.dotTodo}`} />
                  <Text color="inherit">
                    {topic.number} {topic.name}
                  </Text>
                </HStack>

                {topic.concepts.map((entry) => (
                  <button
                    key={entry.code}
                    type="button"
                    className={`${styles.treeRow} ${styles.treeConcept} ${
                      entry.code === concept?.code ? styles.treeRowSelected : ''
                    }`}
                    aria-current={entry.code === concept?.code ? 'true' : undefined}
                    onClick={() => {
                      setConceptCode(entry.code);
                      setPanel('explanation');
                    }}
                  >
                    <Stack
                      as="span"
                      className={`${styles.dot} ${
                        entry.state === 'done'
                          ? styles.dotDone
                          : entry.code === concept?.code
                            ? styles.dotNow
                            : styles.dotTodo
                      }`}
                    />
                    <Text color="inherit">{entry.name}</Text>
                  </button>
                ))}
              </Stack>
            ))}
          </Stack>
        </Card>

        {concept ? (
          <ConceptPanel
            concept={concept}
            topicName={concept.topicName}
            isPhone={isPhone}
            panel={panel}
            onPanel={setPanel}
          />
        ) : (
          <Card padding={6}>
            <Text color="secondary">{t('noConcepts')}</Text>
          </Card>
        )}
      </Stack>
    </Stack>
  );
}

function ConceptPanel({
  concept,
  topicName,
  isPhone,
  panel,
  onPanel,
}: {
  concept: ConceptView;
  topicName: string;
  isPhone: boolean;
  panel: Panel;
  onPanel: (panel: Panel) => void;
}) {
  const t = useTranslations('syllabus');

  const showExplanation = !isPhone || panel === 'explanation';
  const showQuiz = !isPhone || panel === 'quiz';

  return (
    <Stack gap={4}>
      <Stack className={styles.mobileTabs}>
        <SegmentedControl
          label={t('conceptSections')}
          layout="fill"
          value={panel}
          onChange={(value) => onPanel(value as Panel)}
        >
          <SegmentedControlItem value="explanation" label={t('tabExplanation')} />
          <SegmentedControlItem value="quiz" label={t('tabQuickTest')} />
        </SegmentedControl>
      </Stack>

      {showExplanation ? (
        <Card padding={6}>
          <Stack gap={3}>
            <Text color="secondary" type="supporting" weight="semibold">
              {t('conceptEyebrow', {
                number: concept.number,
                topic: topicName.toUpperCase(),
              })}
            </Text>

            <Heading level={2}>{concept.name}</Heading>

            {concept.summary ? (
              <Text>{concept.summary}</Text>
            ) : (
              <Text color="secondary">{t('noSummary')}</Text>
            )}
          </Stack>
        </Card>
      ) : null}

      {showQuiz ? (
        <ConceptPracticeCard conceptCode={concept.code} conceptName={concept.name} />
      ) : null}
    </Stack>
  );
}
