'use client';

import Link from 'next/link';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import styles from './StudentRoadmap.module.css';
import type {ChapterCardView, ChaptersScreenView} from './types';

/**
 * The chapter roadmaps (M10A §7.2).
 *
 * Six posters, each the "one-shot" for its chapter. The card shows the
 * poster's own top edge, what it holds and how far through it this student
 * is — and names the people who made it, as every view of their work does
 * (R-1).
 */

export function ChaptersScreen({view}: {view: ChaptersScreenView}) {
  const t = useTranslations('roadmap');

  return (
    <Stack gap={4} className={styles.page}>
      <Stack gap={1}>
        <Text type="supporting" color="secondary">
          {view.streamName}
        </Text>
        <Heading level={1}>{t('chaptersTitle')}</Heading>
        <Text color="secondary">{t('chaptersHelp')}</Text>
      </Stack>

      {view.hasCompleteMap ? (
        <Card padding={4}>
          <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
            <Stack gap={1}>
              <Heading level={2}>{t('title')}</Heading>
              <Text color="secondary">
                {t('headline', {
                  percent: view.overall.percent,
                  done: view.overall.done,
                  total: view.overall.leaves,
                })}
              </Text>
            </Stack>
            <Button as={Link} href="/s/roadmap" variant="secondary" label={t('openWholeMap')} />
          </HStack>
        </Card>
      ) : null}

      {view.plan ? (
        <Card padding={4}>
          <Stack gap={2}>
            <Text type="supporting" color="secondary">
              {t('planEyebrow')}
            </Text>
            <Heading level={2}>
              {t('chapterNumber', {number: view.plan.number})} · {view.plan.name}
            </Heading>
            {/* The reason, in a sentence: this is the chapter that stands to
                cost the most in the paper, not simply the least finished. */}
            <Text color="secondary">
              {t('planWhy', {
                marks: view.plan.boardMarks,
                percent: view.plan.percent,
              })}
            </Text>
            <HStack gap={2} wrap="wrap">
              <Button
                as={Link}
                href={planHref(view.plan)}
                variant="primary"
                label={
                  view.plan.startLabel
                    ? t('planStartAt', {label: view.plan.startLabel})
                    : t('planStart')
                }
              />
            </HStack>
          </Stack>
        </Card>
      ) : null}

      <div className={styles.chapterGrid}>
        {view.chapters.map((chapter) => (
          <ChapterCard key={chapter.number} chapter={chapter} />
        ))}
      </div>
    </Stack>
  );
}

function ChapterCard({chapter}: {chapter: ChapterCardView}) {
  const t = useTranslations('roadmap');
  const href = `/s/roadmaps/${chapter.number}`;
  const resume = chapter.continueKey ?? chapter.firstUnfinishedKey;

  return (
    <Card padding={4}>
      <Stack gap={3}>
        {chapter.documentId ? (
          /* eslint-disable-next-line @next/next/no-img-element -- streamed
             through the app behind an auth check (D-33), not a public URL */
          <img
            className={styles.thumb}
            src={`/api/roadmaps/${chapter.documentId}/thumb.webp`}
            alt=""
          />
        ) : (
          <div className={styles.thumbEmpty} />
        )}

        <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
          <Text type="supporting" color="secondary">
            {t('chapterNumber', {number: chapter.number})}
          </Text>
          <Badge variant="neutral" label={t('marks', {marks: chapter.boardMarks})} />
        </HStack>

        <Heading level={3}>{chapter.name}</Heading>

        {chapter.counts ? (
          <Text type="supporting" color="secondary">
            {t('counts', {
              branches: chapter.counts.branches ?? 0,
              topics: chapter.counts.topics ?? 0,
              subNodes: chapter.counts.subNodes ?? 0,
            })}
          </Text>
        ) : null}

        <div className={styles.bar} aria-hidden="true">
          <span
            className={styles.barDone}
            style={{width: `${share(chapter.totals.done, chapter.totals.leaves)}%`}}
          />
          <span
            className={styles.barLearning}
            style={{width: `${share(chapter.totals.learning, chapter.totals.leaves)}%`}}
          />
        </div>
        <Text type="supporting" color="secondary">
          {t('chapterProgress', {
            percent: chapter.totals.percent,
            done: chapter.totals.done,
            total: chapter.totals.leaves,
          })}
        </Text>

        {chapter.documentId ? (
          <Button
            as={Link}
            href={resume ? `${href}?node=${encodeURIComponent(resume)}` : href}
            variant={resume ? 'primary' : 'secondary'}
            label={resume ? t('continue') : t('start')}
          />
        ) : (
          <Badge variant="neutral" label={t('comingSoon')} />
        )}

        {/* R-1: the creators are named wherever their work is shown. */}
        {chapter.creditsText ? (
          <Text type="supporting" color="secondary">
            {chapter.creditsText}
          </Text>
        ) : null}
      </Stack>
    </Card>
  );
}

function planHref(plan: NonNullable<ChaptersScreenView['plan']>): string {
  const base = `/s/roadmaps/${plan.number}`;
  return plan.startKey ? `${base}?node=${encodeURIComponent(plan.startKey)}` : base;
}

function share(part: number, total: number): number {
  return total <= 0 ? 0 : Math.round((part / total) * 1000) / 10;
}
