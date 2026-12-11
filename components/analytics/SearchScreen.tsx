'use client';

import {useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import styles from './Analytics.module.css';

/**
 * Topic search — design/SearchMobile.dc.html.
 *
 * The query lives in the URL, so a result is a link a student can keep and a
 * teacher can send. The input is the only client state here; everything it
 * finds was found on the server.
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
  notes: {id: string; title: string; chapterCode: string | null}[];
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

export function SearchScreen({view}: {view: SearchView}) {
  const t = useTranslations('search');
  const router = useRouter();
  const [query, setQuery] = useState(view.query);

  const run = () => {
    const next = query.trim();
    router.push(next ? `/s/search?q=${encodeURIComponent(next)}` : '/s/search');
  };

  return (
    <Stack gap={5} className={styles.page}>
      <Stack gap={1}>
        <Heading level={1}>{t('title')}</Heading>
        <Text color="secondary">{t('subtitle')}</Text>
      </Stack>

      <HStack gap={2} vAlign="end" wrap="wrap">
        <TextInput
          label={t('label')}
          value={query}
          onChange={(value: string) => setQuery(value)}
          onKeyDown={(event: React.KeyboardEvent) => {
            if (event.key === 'Enter') run();
          }}
          placeholder={t('placeholder')}
          width={360}
        />
        <Button variant="primary" label={t('go')} onClick={run} />
      </HStack>

      {view.query.length < 2 ? (
        <EmptyState title={t('startTitle')} description={t('startBody')} />
      ) : view.concepts.length + view.notes.length + view.roadmaps.length === 0 ? (
        <EmptyState title={t('noneTitle', {query: view.query})} description={t('noneBody')} />
      ) : (
        <Stack gap={4}>
          <HStack gap={2} wrap="wrap">
            <Badge
              variant="neutral"
              label={t('countAll', {
                count: view.concepts.length + view.notes.length + view.roadmaps.length,
              })}
            />
            <Badge variant="info" label={t('countConcepts', {count: view.concepts.length})} />
            <Badge variant="purple" label={t('countNotes', {count: view.notes.length})} />
            <Badge variant="green" label={t('countRoadmaps', {count: view.roadmaps.length})} />
          </HStack>

          {view.roadmaps.length > 0 ? (
            <Stack gap={3}>
              <span className={styles.kpiLabel}>{t('roadmaps')}</span>
              {view.roadmaps.map((hit) => (
                <Card key={`${hit.assetId}-${hit.x}-${hit.y}`} padding={4}>
                  <Stack gap={2}>
                    <Text type="supporting" color="secondary">
                      {[hit.roadmapTitle, ...hit.trail].join(' · ')}
                    </Text>
                    <Heading level={3}>{hit.label}</Heading>
                    <HStack gap={2} wrap="wrap">
                      <Button
                        as={Link}
                        // The viewer reads these and opens looking at it.
                        href={`/s/roadmap/${hit.assetId}?x=${Math.round(hit.x)}&y=${Math.round(hit.y)}&w=${Math.round(hit.w)}&h=${Math.round(hit.h)}`}
                        label={t('openOnMap')}
                        size="sm"
                      />
                    </HStack>
                  </Stack>
                </Card>
              ))}
            </Stack>
          ) : null}

          {view.concepts.length > 0 ? (
            <Stack gap={3}>
              <span className={styles.kpiLabel}>{t('concepts')}</span>
              {view.concepts.map((concept) => (
                <Card key={concept.code} padding={4}>
                  <Stack gap={2}>
                    <Text type="supporting" color="secondary">
                      {t('conceptWhere', {
                        chapter: concept.chapterName,
                        topic: concept.topicNumber,
                      })}
                    </Text>
                    <Heading level={3}>{concept.name}</Heading>
                    {concept.summary ? <Text color="secondary">{concept.summary}</Text> : null}
                    <HStack gap={2} wrap="wrap">
                      <Button
                        as={Link}
                        href={`/s/syllabus/${concept.chapterCode}?concept=${concept.code}`}
                        size="sm"
                        variant="secondary"
                        label={t('open')}
                      />
                    </HStack>
                  </Stack>
                </Card>
              ))}
            </Stack>
          ) : null}

          {view.notes.length > 0 ? (
            <Stack gap={3}>
              <span className={styles.kpiLabel}>{t('notes')}</span>
              {view.notes.map((note) => (
                <Card key={note.id} padding={4}>
                  <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
                    <Text weight="semibold">{note.title}</Text>
                    {note.chapterCode ? (
                      <Button
                        as={Link}
                        href={`/s/syllabus/${note.chapterCode}`}
                        size="sm"
                        variant="secondary"
                        label={t('open')}
                      />
                    ) : null}
                  </HStack>
                </Card>
              ))}
            </Stack>
          ) : null}
        </Stack>
      )}
    </Stack>
  );
}
