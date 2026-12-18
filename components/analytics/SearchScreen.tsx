'use client';

import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {List, ListItem} from '@astryxdesign/core/List';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {Search as SearchIcon, SearchX} from 'lucide-react';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {BackLink} from '@/components/layout/BackLink';

/**
 * Topic search — design/SearchMobile.dc.html, on the Astryx page frame
 * (D-137): a search field, a segmented filter that carries the counts, and
 * each kind of hit as one divided list of rows (D-120).
 *
 * The query lives in the URL, so a result is a link a student can keep and a
 * teacher can send. The input and the filter are the only client state here;
 * everything they show was found on the server.
 *
 * Matches are not highlighted inside the text. The design marks them, and
 * doing it safely means building the string out of pieces rather than
 * interpolating HTML; with summaries at two to five lines it adds a
 * dangerouslySetInnerHTML-shaped risk for very little, so it waits for the
 * Phase 2 search that has snippets to mark (TODO.md).
 */

export interface SearchView {
  query: string;
  concepts: {
    code: string;
    name: string;
    summary: string | null;
    chapterCode: string;
    chapterName: string;
    topicNumber: string;
  }[];
  /**
   * Hits on the roadmap posters.
   *
   * These come first in the results. The posters hold far more of what a
   * chapter covers than the seeded syllabus does, so for most searches they
   * are the answer — and a student who finds the thing on the map can see
   * what it sits next to, which a list cannot show.
   */
  roadmaps: {
    assetId: string;
    roadmapTitle: string;
    label: string;
    trail: string[];
    x: number;
    y: number;
    w: number;
    h: number;
  }[];
}

type Filter = 'all' | 'roadmaps' | 'concepts';

export function SearchScreen({view}: {view: SearchView}) {
  const t = useTranslations('search');
  const back = useTranslations('back');
  const router = useRouter();
  const [query, setQuery] = useState(view.query);
  const [filter, setFilter] = useState<Filter>('all');
  // On a phone a row's action goes under its text: beside it, the button
  // squeezes the name and trail into a column a word wide.
  const isPhone = useMediaQuery('(max-width: 767px)');

  const run = () => {
    const next = query.trim();
    router.push(next ? `/s/search?q=${encodeURIComponent(next)}` : '/s/search');
  };

  const total = view.concepts.length + view.roadmaps.length;
  // A filter left on a kind the new search found none of would show an empty
  // page under a non-zero count, so it falls back to everything.
  const shown: Filter =
    (filter === 'roadmaps' && view.roadmaps.length === 0) ||
    (filter === 'concepts' && view.concepts.length === 0)
      ? 'all'
      : filter;

  return (
    <PageFrame
      title={t('title')}
      subtitle={t('subtitle')}
      before={
        <HStack>
          <BackLink href="/s" label={back('home')} />
        </HStack>
      }
      width="narrow"
    >
      <HStack gap={2} vAlign="end">
        <StackItem size="fill">
          <TextInput
            type="search"
            label={t('label')}
            value={query}
            onChange={(value: string) => setQuery(value)}
            onEnter={run}
            placeholder={t('placeholder')}
            startIcon={<SearchIcon size={16} aria-hidden="true" />}
            enterKeyHint="search"
            width="100%"
          />
        </StackItem>
        <Button variant="primary" label={t('go')} onClick={run} />
      </HStack>

      {view.query.length < 2 ? (
        <EmptyState
          icon={<SearchIcon size={32} aria-hidden="true" />}
          title={t('startTitle')}
          description={t('startBody')}
        />
      ) : total === 0 ? (
        <EmptyState
          icon={<SearchX size={32} aria-hidden="true" />}
          title={t('noneTitle', {query: view.query})}
          description={t('noneBody')}
        />
      ) : (
        <>
          {/* The filter's segments carry the counts (D-120: counts, one colour). */}
          <HStack>
            <SegmentedControl
              label={t('filterLabel')}
              size={isPhone ? 'sm' : 'md'}
              value={shown}
              onChange={(value: string) => setFilter(value as Filter)}
            >
              <SegmentedControlItem value="all" label={t('countAll', {count: total})} />
              <SegmentedControlItem
                value="roadmaps"
                label={t('countRoadmaps', {count: view.roadmaps.length})}
                isDisabled={view.roadmaps.length === 0}
              />
              <SegmentedControlItem
                value="concepts"
                label={t('countConcepts', {count: view.concepts.length})}
                isDisabled={view.concepts.length === 0}
              />
            </SegmentedControl>
          </HStack>

          {/* Each kind of hit is one list in one card — rows, not a card per
              hit — with its action on the right (D-120). */}
          {view.roadmaps.length > 0 && shown !== 'concepts' ? (
            <PageSection title={t('roadmaps')}>
              <Card padding={2}>
                <List hasDividers>
                  {view.roadmaps.map((hit) => {
                    const action = (
                      <Button
                        // The viewer reads these and opens looking at it.
                        href={`/s/roadmap/${hit.assetId}?x=${Math.round(hit.x)}&y=${Math.round(hit.y)}&w=${Math.round(hit.w)}&h=${Math.round(hit.h)}`}
                        label={t('openOnMap')}
                        size="sm"
                        variant="secondary"
                      />
                    );
                    return (
                      <ListItem
                        key={`${hit.assetId}-${hit.x}-${hit.y}`}
                        label={hit.label}
                        description={
                          <VStack gap={2}>
                            <Text type="supporting" color="secondary">
                              {[hit.roadmapTitle, ...hit.trail].join(' · ')}
                            </Text>
                            {isPhone ? <HStack>{action}</HStack> : null}
                          </VStack>
                        }
                        endContent={isPhone ? undefined : action}
                      />
                    );
                  })}
                </List>
              </Card>
            </PageSection>
          ) : null}

          {view.concepts.length > 0 && shown !== 'roadmaps' ? (
            <PageSection title={t('concepts')}>
              <Card padding={2}>
                <List hasDividers>
                  {view.concepts.map((concept) => {
                    const action = (
                      <Button
                        href={`/s/syllabus/${concept.chapterCode}?concept=${concept.code}`}
                        size="sm"
                        variant="secondary"
                        label={t('open')}
                      />
                    );
                    return (
                      <ListItem
                        key={concept.code}
                        align="first-line"
                        label={concept.name}
                        description={
                          <VStack gap={1}>
                            <Text type="supporting" color="secondary">
                              {t('conceptWhere', {
                                chapter: concept.chapterName,
                                topic: concept.topicNumber,
                              })}
                            </Text>
                            {concept.summary ? (
                              <Text color="secondary">{concept.summary}</Text>
                            ) : null}
                            {isPhone ? <HStack paddingBlockStart={1}>{action}</HStack> : null}
                          </VStack>
                        }
                        endContent={isPhone ? undefined : action}
                      />
                    );
                  })}
                </List>
              </Card>
            </PageSection>
          ) : null}
        </>
      )}
    </PageFrame>
  );
}
