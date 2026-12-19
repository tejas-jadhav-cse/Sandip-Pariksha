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
import {useIsPhone} from '@/components/useIsPhone';
import {Search as SearchIcon, SearchX} from 'lucide-react';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {BackLink} from '@/components/layout/BackLink';
import {Highlight} from '@/components/search/Highlight';

/**
 * Topic search — design/SearchMobile.dc.html, on the Astryx page frame
 * (D-137): a search field, a segmented filter that carries the counts, and
 * each kind of hit as one divided list of rows (D-120). The same four kinds
 * the search pop-up shows — roadmaps, concepts, questions, papers — so its
 * "See all results" never loses half of what it found.
 *
 * The query lives in the URL, so a result is a link a student can keep and a
 * teacher can send. The input and the filter are the only client state here;
 * everything they show was found on the server. The searched words are
 * picked out in each result (`Highlight`, built from pieces, never HTML).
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
  roadmaps: {key: string; label: string; where: string; href: string}[];
  /** Practice questions whose text matched; each opens practice on its concept. */
  questions: {id: string; text: string; conceptName: string; href: string}[];
  /** Model papers, PYQs and test-series papers whose title matched. */
  papers: {id: string; title: string; kind: string; totalMarks: number; href: string}[];
}

type Filter = 'all' | 'roadmaps' | 'concepts' | 'questions' | 'papers';

export function SearchScreen({view}: {view: SearchView}) {
  const t = useTranslations('search');
  const back = useTranslations('back');
  const router = useRouter();
  const [query, setQuery] = useState(view.query);
  const [filter, setFilter] = useState<Filter>('all');
  // On a phone a row's action goes under its text: beside it, the button
  // squeezes the name and trail into a column a word wide. It is the large
  // size there, floored at the 44px touch target (spec §5.4).
  const isPhone = useIsPhone();
  const actionSize = isPhone ? 'lg' : 'sm';

  const run = () => {
    const next = query.trim();
    router.push(next ? `/s/search?q=${encodeURIComponent(next)}` : '/s/search');
  };

  const counts: Record<Exclude<Filter, 'all'>, number> = {
    roadmaps: view.roadmaps.length,
    concepts: view.concepts.length,
    questions: view.questions.length,
    papers: view.papers.length,
  };
  const total = counts.roadmaps + counts.concepts + counts.questions + counts.papers;
  // A filter left on a kind the new search found none of would show an empty
  // page under a non-zero count, so it falls back to everything.
  const shown: Filter = filter !== 'all' && counts[filter] === 0 ? 'all' : filter;
  const isShown = (kind: Exclude<Filter, 'all'>) =>
    counts[kind] > 0 && (shown === 'all' || shown === kind);

  /** A row's action: beside the text on a desktop, under it on a phone. */
  const row = (action: React.ReactNode, description: React.ReactNode) => ({
    description: (
      <VStack gap={1}>
        {description}
        {isPhone ? <HStack paddingBlockStart={1}>{action}</HStack> : null}
      </VStack>
    ),
    endContent: isPhone ? undefined : action,
  });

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
          <VStack gap={3}>
            <Text color="secondary" role="status">
              {t('resultsFor', {count: total, query: view.query})}
            </Text>
            {/* The filter's segments carry the counts (D-120: counts, one
                colour). Five do not fit a phone's width, so they scroll. */}
            <HStack isScrollable>
              <SegmentedControl
                label={t('filterLabel')}
                size={isPhone ? 'sm' : 'md'}
                value={shown}
                onChange={(value: string) => setFilter(value as Filter)}
              >
                <SegmentedControlItem value="all" label={t('filterAll', {count: total})} />
                {(['roadmaps', 'concepts', 'questions', 'papers'] as const).map((kind) => (
                  <SegmentedControlItem
                    key={kind}
                    value={kind}
                    label={t(`filter.${kind}`, {count: counts[kind]})}
                    isDisabled={counts[kind] === 0}
                  />
                ))}
              </SegmentedControl>
            </HStack>
          </VStack>

          {/* Each kind of hit is one list in one card — rows, not a card per
              hit — with its action on the right (D-120). */}
          {isShown('roadmaps') ? (
            <PageSection title={t('roadmaps')}>
              <Card padding={2}>
                <List hasDividers>
                  {view.roadmaps.map((hit) => (
                    <ListItem
                      key={hit.key}
                      label={<Highlight text={hit.label} query={view.query} />}
                      {...row(
                        // The viewer reads the region and opens looking at it.
                        <Button
                          href={hit.href}
                          label={t('openOnMap')}
                          size={actionSize}
                          variant="secondary"
                        />,
                        <Text type="supporting" color="secondary">
                          {hit.where}
                        </Text>,
                      )}
                    />
                  ))}
                </List>
              </Card>
            </PageSection>
          ) : null}

          {isShown('concepts') ? (
            <PageSection title={t('concepts')}>
              <Card padding={2}>
                <List hasDividers>
                  {view.concepts.map((concept) => (
                    <ListItem
                      key={concept.code}
                      align="first-line"
                      label={<Highlight text={concept.name} query={view.query} />}
                      {...row(
                        <Button
                          href={`/s/syllabus/${concept.chapterCode}?concept=${concept.code}`}
                          size={actionSize}
                          variant="secondary"
                          label={t('open')}
                        />,
                        <>
                          <Text type="supporting" color="secondary">
                            {t('conceptWhere', {
                              chapter: concept.chapterName,
                              topic: concept.topicNumber,
                            })}
                          </Text>
                          {concept.summary ? (
                            <Text color="secondary">
                              <Highlight text={concept.summary} query={view.query} />
                            </Text>
                          ) : null}
                        </>,
                      )}
                    />
                  ))}
                </List>
              </Card>
            </PageSection>
          ) : null}

          {isShown('questions') ? (
            <PageSection title={t('questions')}>
              <Card padding={2}>
                <List hasDividers>
                  {view.questions.map((question) => (
                    <ListItem
                      key={question.id}
                      align="first-line"
                      label={<Highlight text={question.text} query={view.query} />}
                      {...row(
                        <Button
                          href={question.href}
                          size={actionSize}
                          variant="secondary"
                          label={t('practise')}
                        />,
                        <Text type="supporting" color="secondary">
                          {question.conceptName}
                        </Text>,
                      )}
                    />
                  ))}
                </List>
              </Card>
            </PageSection>
          ) : null}

          {isShown('papers') ? (
            <PageSection title={t('papers')}>
              <Card padding={2}>
                <List hasDividers>
                  {view.papers.map((paper) => (
                    <ListItem
                      key={paper.id}
                      label={<Highlight text={paper.title} query={view.query} />}
                      {...row(
                        <Button
                          href={paper.href}
                          size={actionSize}
                          variant="secondary"
                          label={t('open')}
                        />,
                        <Text type="supporting" color="secondary">
                          {t('paperWhere', {kind: paper.kind, marks: paper.totalMarks})}
                        </Text>,
                      )}
                    />
                  ))}
                </List>
              </Card>
            </PageSection>
          ) : null}
        </>
      )}
    </PageFrame>
  );
}
