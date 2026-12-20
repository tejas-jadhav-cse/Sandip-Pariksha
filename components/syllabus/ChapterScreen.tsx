'use client';

import {useEffect, useRef, useState} from 'react';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Heading} from '@astryxdesign/core/Heading';
import {Icon} from '@astryxdesign/core/Icon';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {Token} from '@astryxdesign/core/Token';
import {TreeList, type TreeListItemData} from '@astryxdesign/core/TreeList';
import {Circle, CircleCheck, Map as MapIcon} from 'lucide-react';
import {BackLink} from '@/components/layout/BackLink';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {ConceptPracticeCard} from '../practice/ConceptPracticeCard';
import {useIsPhone} from '../useIsPhone';
import type {ChapterView, ConceptView} from './student-types';
import {isMotionReduced} from '@/lib/motion';
import styles from './ChapterScreen.module.css';

/**
 * Chapter and concept (spec §12.2), on the Astryx course-detail /
 * detail-page templates (D-137): the chapter, its board marks and the
 * sections they fall in, in the page header; then the topic tree beside the
 * concept it opens.
 *
 * The chapter's study material is its roadmap (D-123), linked from the
 * header and, for a concept the roadmap names, straight to the spot on it.
 *
 * Two columns from 1024px, one below — by CSS, so a phone's first paint is
 * already one column. On a phone the tree starts folded to the open
 * concept's topic, and choosing a concept scrolls it into view: it is
 * drawn under the tree, out of sight. The concept's few lines and its
 * practice card sit together on every screen; they were tabs on a phone.
 */

export function ChapterScreen({
  chapter,
  streamName,
  initialConceptCode,
  roadmapHref,
  conceptPlaces,
}: {
  chapter: ChapterView;
  streamName: string;
  initialConceptCode: string | null;
  /** This chapter's roadmap, when one is up. */
  roadmapHref: string | null;
  /** Concept code → the roadmap opened at that concept, where the roadmap names it. */
  conceptPlaces: Record<string, string>;
}) {
  const t = useTranslations('syllabus');
  const back = useTranslations('back');
  const isPhone = useIsPhone();
  const detail = useRef<HTMLElement>(null);

  // The eyebrow names the topic a concept sits under — "CONCEPT 3.2.1 ·
  // EVENTS" — so the flattened list carries it along.
  const concepts = chapter.topics.flatMap((topic) =>
    topic.concepts.map((entry) => ({...entry, topicId: topic.id, topicName: topic.name})),
  );
  const [conceptCode, setConceptCode] = useState(initialConceptCode ?? concepts[0]?.code ?? '');
  const [scrollTo, setScrollTo] = useState(0);
  const concept = concepts.find((entry) => entry.code === conceptCode) ?? concepts[0] ?? null;

  // A concept chosen on a phone is below the tree: bring it into view.
  useEffect(() => {
    if (scrollTo === 0) return;
    const reduce = isMotionReduced();
    detail.current?.scrollIntoView({behavior: reduce ? 'auto' : 'smooth', block: 'start'});
  }, [scrollTo]);

  const sectionChips = chapter.sectionBreakdown.map((entry) => {
    const name = t(`sectionName.${entry.section}`);
    return {
      key: entry.section,
      label:
        entry.optional > 0
          ? t('sectionChipOr', {name, marks: entry.marks, optional: entry.optional})
          : t('sectionChip', {name, marks: entry.marks}),
    };
  });

  const tree: TreeListItemData[] = chapter.topics.map((topic) => ({
    id: topic.id,
    label: `${topic.number} ${topic.name}`,
    // A phone shows only the open concept's topic at first; the rest are a
    // tap away instead of a long scroll above the concept.
    isExpanded: !isPhone || topic.id === concept?.topicId,
    children: topic.concepts.map((entry) => ({
      id: entry.code,
      label: entry.name,
      isSelected: entry.code === concept?.code,
      // Done or not yet, as the design draws it, with words for a screen
      // reader; the count above says it in words too.
      startContent:
        entry.state === 'done' ? (
          <Icon icon={CircleCheck} color="success" size="sm" label={t('conceptDone')} />
        ) : (
          <Icon icon={Circle} color="secondary" size="sm" label={t('conceptNotDone')} />
        ),
      onClick: () => {
        setConceptCode(entry.code);
        if (isPhone) setScrollTo((count) => count + 1);
      },
    })),
  }));

  return (
    <PageFrame
      before={
        // Its real parent: the syllabus index only redirects to the roadmaps.
        <BackLink href="/s/roadmap" label={back('syllabusAndRoadmaps')} />
      }
      title={t('chapterHeading', {number: chapter.number, name: chapter.name})}
      subtitle={[
        streamName,
        chapter.boardMarks > 0 ? t('boardMarks', {marks: chapter.boardMarks}) : null,
      ]
        .filter(Boolean)
        .join(' · ')}
      meta={
        sectionChips.length > 0
          ? sectionChips.map((chip) => <Token key={chip.key} size="sm" label={chip.label} />)
          : undefined
      }
      actions={
        <>
          {roadmapHref ? (
            <Button variant="secondary" href={roadmapHref} label={t('chapterRoadmap')} />
          ) : null}
          <Button
            variant="primary"
            href={`/s/practice/session?chapter=${encodeURIComponent(chapter.code)}`}
            label={t('practiseChapter')}
          />
        </>
      }
    >
      <VStack gap={6} className={styles.layout}>
        <PageSection
          title={t('topics')}
          description={t('doneOf', {done: chapter.doneCount, total: chapter.conceptCount})}
        >
          <TreeList items={tree} aria-label={t('topics')} />
        </PageSection>
        <VStack ref={detail} className={styles.detail}>
          {concept ? (
            <ConceptPanel
              concept={concept}
              topicName={concept.topicName}
              roadmapPlace={conceptPlaces[concept.code] ?? null}
            />
          ) : (
            <Text color="secondary">{t('noConcepts')}</Text>
          )}
        </VStack>
      </VStack>
    </PageFrame>
  );
}

function ConceptPanel({
  concept,
  topicName,
  roadmapPlace,
}: {
  concept: ConceptView;
  topicName: string;
  roadmapPlace: string | null;
}) {
  const t = useTranslations('syllabus');

  return (
    <VStack gap={6}>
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
        {roadmapPlace ? (
          <HStack paddingBlockStart={2}>
            <Button
              variant="secondary"
              size="sm"
              href={roadmapPlace}
              icon={<MapIcon size={16} aria-hidden="true" />}
              label={t('showOnRoadmap')}
            />
          </HStack>
        ) : null}
      </VStack>

      <ConceptPracticeCard conceptCode={concept.code} conceptName={concept.name} />
    </VStack>
  );
}
