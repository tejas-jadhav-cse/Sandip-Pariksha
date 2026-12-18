'use client';

import {useState, useTransition} from 'react';
import {BackLink} from '@/components/layout/BackLink';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Heading} from '@astryxdesign/core/Heading';
import {Icon} from '@astryxdesign/core/Icon';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TreeList, type TreeListItemData} from '@astryxdesign/core/TreeList';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {Circle, CircleCheck} from 'lucide-react';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {ConceptPracticeCard} from '../practice/ConceptPracticeCard';
import {useIsPhone} from '../useIsPhone';
import type {ChapterView, ConceptView} from './student-types';

/**
 * Chapter and concept (spec §12.2), on the Astryx course-detail /
 * detail-page templates (D-137): the chapter and its board marks in the page
 * header, then the topic tree beside the concept it opens.
 *
 * The chapter's study material is its roadmap (D-123), linked from the
 * header. A phone has no room for the concept and its quick test side by
 * side, so there they become tabs — the one layout here that cannot be
 * arrangement alone: tabs have to know which section is showing.
 *
 * The quick test is the paper engine's smallest paper: objective questions
 * from this one concept, checked one at a time (spec §8.1).
 */

type Panel = 'explanation' | 'quiz';

/** Wide enough for the tree beside the concept; below it they stack. */
const TWO_COLUMNS = '(min-width: 1024px)';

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
  const isWide = useMediaQuery(TWO_COLUMNS, true);

  // The eyebrow names the topic a concept sits under — "CONCEPT 3.2.1 ·
  // EVENTS" — so the flattened list carries it along.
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

  const marksLine = [
    streamName,
    chapter.boardMarks > 0 ? t('boardMarks', {marks: chapter.boardMarks}) : null,
    ...chapter.sectionBreakdown.map((entry) =>
      entry.optional > 0
        ? t('sectionMarksOr', {
            section: entry.section,
            marks: entry.marks,
            optional: entry.optional,
          })
        : t('sectionMarks', {section: entry.section, marks: entry.marks}),
    ),
  ]
    .filter(Boolean)
    .join(' · ');

  const tree: TreeListItemData[] = chapter.topics.map((topic) => ({
    id: topic.id,
    label: `${topic.number} ${topic.name}`,
    isExpanded: true,
    children: topic.concepts.map((entry) => ({
      id: entry.code,
      label: entry.name,
      isSelected: entry.code === concept?.code,
      // Done or not yet, as the design draws it; the count above says it in
      // words.
      startContent:
        entry.state === 'done' ? (
          <Icon icon={CircleCheck} color="success" size="sm" />
        ) : (
          <Icon icon={Circle} color="secondary" size="sm" />
        ),
      onClick: () => {
        setConceptCode(entry.code);
        setPanel('explanation');
      },
    })),
  }));

  const topics = (
    <PageSection
      title={t('topics')}
      description={t('doneOf', {done: chapter.doneCount, total: chapter.conceptCount})}
    >
      <TreeList items={tree} aria-label={t('topics')} />
    </PageSection>
  );

  const detail = concept ? (
    <ConceptPanel
      concept={concept}
      topicName={concept.topicName}
      isPhone={isPhone}
      panel={panel}
      onPanel={setPanel}
    />
  ) : (
    <Text color="secondary">{t('noConcepts')}</Text>
  );

  return (
    <PageFrame
      before={
        // Its real parent: the syllabus index only redirects to the roadmaps.
        <BackLink href="/s/roadmap" label={back('allRoadmaps')} />
      }
      title={t('chapterHeading', {number: chapter.number, name: chapter.name})}
      subtitle={marksLine}
      actions={
        <>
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
        </>
      }
    >
      {isWide ? (
        <HStack gap={6} vAlign="start">
          <VStack width={300}>{topics}</VStack>
          <StackItem size="fill">{detail}</StackItem>
        </HStack>
      ) : (
        <>
          {topics}
          {detail}
        </>
      )}
    </PageFrame>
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
    <VStack gap={6}>
      {isPhone ? (
        <SegmentedControl
          label={t('conceptSections')}
          layout="fill"
          value={panel}
          onChange={(value) => onPanel(value as Panel)}
        >
          <SegmentedControlItem value="explanation" label={t('tabExplanation')} />
          <SegmentedControlItem value="quiz" label={t('tabQuickTest')} />
        </SegmentedControl>
      ) : null}

      {showExplanation ? (
        <VStack as="section" gap={2}>
          <Text type="supporting" color="secondary" weight="semibold">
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
        </VStack>
      ) : null}

      {showQuiz ? (
        <ConceptPracticeCard conceptCode={concept.code} conceptName={concept.name} />
      ) : null}
    </VStack>
  );
}
