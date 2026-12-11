'use client';

import {useCallback, useEffect, useMemo, useState} from 'react';
import Link from 'next/link';
import {usePathname, useRouter, useSearchParams} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Drawer} from '@astryxdesign/core/Drawer';
import {Heading} from '@astryxdesign/core/Heading';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {ChapterDrawer} from './ChapterDrawer';
import {ChapterOutline} from './ChapterOutline';
import {STATUS_MARK} from './MapView';
import {PosterViewer, type ViewerOverlay} from './PosterViewer';
import styles from './StudentRoadmap.module.css';
import type {BoxView, ChapterNodeItem, ChapterScreenView, NodeStatusCode} from './types';

/**
 * One chapter's poster (M10A §7.3).
 *
 * The poster is the page. Every definition, example, exam tip and comparison
 * table on it was drawn by the people who made it, so it is shown as it is
 * and a hotspot is laid over each card — rather than the words being re-typed
 * into a database and rendered back (R-3).
 *
 * The hotspots are real buttons and the outline beside them holds the same
 * text, so the chapter can be read and ticked off entirely without a mouse,
 * and Ctrl+F finds any topic on it.
 */

type Mode = 'map' | 'list';
const MODE_KEY = 'roadmap.chapterMode';

export function ChapterRoadmapScreen({view}: {view: ChapterScreenView}) {
  const t = useTranslations('roadmap');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const [mode, setMode] = useState<Mode>('map');
  const [statuses, setStatuses] = useState(view.statuses);
  const [selected, setSelected] = useState<string | null>(params.get('node'));
  const [focus, setFocus] = useState<{box: BoxView; nonce: number} | null>(null);
  const [failed, setFailed] = useState(false);
  const [tipsOpen, setTipsOpen] = useState(false);
  const [compareOpen, setCompareOpen] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setReady(true);
    const stored = window.localStorage.getItem(MODE_KEY);
    if (stored === 'map' || stored === 'list') setMode(stored);
    else if (window.matchMedia('(max-width: 767px)').matches) setMode('list');
  }, []);

  const choose = (next: Mode) => {
    setMode(next);
    window.localStorage.setItem(MODE_KEY, next);
  };

  const byKey = useMemo(() => new Map(view.nodes.map((node) => [node.key, node])), [view.nodes]);
  const childrenOf = useMemo(() => {
    const map = new Map<string, ChapterNodeItem[]>();
    for (const node of view.nodes) {
      if (!node.parentKey) continue;
      map.set(node.parentKey, [...(map.get(node.parentKey) ?? []), node]);
    }
    return map;
  }, [view.nodes]);

  const sections = useMemo(
    () => view.nodes.filter((node) => node.level === 'SECTION'),
    [view.nodes],
  );
  const compareTables = useMemo(
    () => view.regions.filter((region) => region.kind === 'COMPARE_TABLE'),
    [view.regions],
  );
  const diagrams = useMemo(
    () => view.regions.filter((region) => region.kind === 'DIAGRAM'),
    [view.regions],
  );

  const node = selected ? (byKey.get(selected) ?? null) : null;
  const index = node ? view.nodes.findIndex((candidate) => candidate.key === node.key) : -1;

  const select = useCallback(
    (key: string | null, fly = true) => {
      setSelected(key);
      const target = key ? byKey.get(key) : null;
      if (fly && target) setFocus({box: target.box, nonce: Date.now()});

      const next = new URLSearchParams(params.toString());
      if (key) next.set('node', key);
      else next.delete('node');
      router.replace(`${pathname}${next.size > 0 ? `?${next.toString()}` : ''}`, {scroll: false});
    },
    [byKey, params, pathname, router],
  );

  const setStatus = useCallback(
    async (key: string, status: NodeStatusCode | null) => {
      const before = statuses[key];
      setFailed(false);
      setStatuses((current) => {
        const next = {...current};
        if (status) next[key] = status;
        else delete next[key];
        return next;
      });

      try {
        const response = await fetch('/api/roadmaps/progress', {
          method: 'PUT',
          headers: {'content-type': 'application/json'},
          body: JSON.stringify({key, status}),
        });
        if (!response.ok) throw new Error(String(response.status));
        router.refresh();
      } catch {
        setStatuses((current) => {
          const next = {...current};
          if (before) next[key] = before;
          else delete next[key];
          return next;
        });
        setFailed(true);
      }
    },
    [statuses, router],
  );

  // The same keys as the complete map, so the two roadmaps feel like one
  // thing rather than two tools that happen to share a database.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'Escape') {
        setTipsOpen(false);
        setCompareOpen(false);
        select(null, false);
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest('input, textarea, select, [contenteditable="true"]')) return;
      if (!selected) return;

      const key = event.key.toLowerCase();
      if (key === 'd') void setStatus(selected, 'DONE');
      else if (key === 'l') void setStatus(selected, 'LEARNING');
      else if (key === 's') void setStatus(selected, 'SKIPPED');
      else if (key === 'r') void setStatus(selected, null);
      else if (event.key === 'ArrowLeft' && index > 0) select(view.nodes[index - 1]!.key);
      else if (event.key === 'ArrowRight' && index >= 0 && index < view.nodes.length - 1) {
        select(view.nodes[index + 1]!.key);
      } else return;

      event.preventDefault();
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [selected, index, view.nodes, select, setStatus]);

  const overlays = useMemo<ViewerOverlay[]>(
    () =>
      view.nodes
        .filter((candidate) => candidate.hotspot)
        .map((candidate) => {
          const status = statuses[candidate.key];
          return {
            key: candidate.key,
            box: candidate.hotspot!,
            mark: status ? STATUS_MARK[status] : '',
            className: [
              styles.hotspot,
              status ? styles[`hotspot${status}`] : '',
              selected === candidate.key ? styles.hotspotSelected : '',
            ]
              .filter(Boolean)
              .join(' '),
            label: `${candidate.label}, ${t(`status.${status ?? 'NONE'}`)}`,
          };
        }),
    [view.nodes, statuses, selected, t],
  );

  const breadcrumb = useMemo(() => {
    const chain: ChapterNodeItem[] = [];
    let cursor = node?.parentKey ?? null;
    while (cursor) {
      const parent = byKey.get(cursor);
      if (!parent) break;
      chain.unshift(parent);
      cursor = parent.parentKey;
    }
    return chain;
  }, [node, byKey]);

  const siblings = node?.parentKey ? (childrenOf.get(node.parentKey) ?? []) : [];
  const position =
    siblings.length > 1
      ? {index: siblings.findIndex((item) => item.key === node?.key) + 1, total: siblings.length}
      : null;

  const {done, learning, skipped, leaves, percent} = view.totals;

  return (
    <Stack gap={4} className={styles.page}>
      <Stack gap={2}>
        <AstryxLink href="/s/roadmaps">{t('backToChapters')}</AstryxLink>
        <HStack gap={3} hAlign="between" vAlign="end" wrap="wrap">
          <Stack gap={2}>
            <Heading level={1}>
              {t('chapterNumber', {number: view.chapterNumber})} · {view.chapterName}
            </Heading>
            <div className={styles.pills}>
              <Badge variant="neutral" label={t('marks', {marks: view.boardMarks})} />
              {view.counts ? (
                <Badge
                  variant="neutral"
                  label={t('counts', {
                    branches: view.counts.branches ?? 0,
                    topics: view.counts.topics ?? 0,
                    subNodes: view.counts.subNodes ?? 0,
                  })}
                />
              ) : null}
              {/* R-1 */}
              {view.creditsText ? (
                <Text type="supporting" color="secondary">
                  {view.creditsText}
                </Text>
              ) : null}
            </div>
          </Stack>

          <HStack gap={2} wrap="wrap">
            <Button
              variant="secondary"
              label={t('tips', {count: view.callouts.length})}
              isDisabled={view.callouts.length === 0}
              onClick={() => setTipsOpen(true)}
            />
            <Button
              variant="secondary"
              label={t('compare', {count: compareTables.length})}
              isDisabled={compareTables.length === 0}
              onClick={() => setCompareOpen(true)}
            />
            <Button
              as={Link}
              href={`/api/roadmaps/${view.documentId}/original.pdf`}
              target="_blank"
              variant="secondary"
              label={t('originalPdf')}
            />
            <Button
              as={Link}
              href={`/s/practice?chapter=${view.chapterCode}`}
              variant="primary"
              label={t('chapterTest')}
            />
          </HStack>
        </HStack>
      </Stack>

      <Card padding={4}>
        <Stack gap={3}>
          <div className={styles.toolbar}>
            <SegmentedControl
              label={t('viewPicker')}
              size="sm"
              value={mode}
              onChange={(value) => choose(value as Mode)}
            >
              <SegmentedControlItem value="map" label={t('chapterPosterView')} />
              <SegmentedControlItem value="list" label={t('listView')} />
            </SegmentedControl>
            <Text weight="semibold">{t('headline', {percent, done, total: leaves})}</Text>
          </div>

          <div
            className={styles.bar}
            role="img"
            aria-label={t('barLabel', {done, learning, skipped, total: leaves})}
          >
            <span className={styles.barDone} style={{width: `${share(done, leaves)}%`}} />
            <span className={styles.barLearning} style={{width: `${share(learning, leaves)}%`}} />
            <span className={styles.barSkipped} style={{width: `${share(skipped, leaves)}%`}} />
          </div>

          {failed ? <Banner status="error" collapsible={false} title={t('saveFailed')} /> : null}
        </Stack>
      </Card>

      <div
        className={node ? styles.chapterBodyWithDrawer : styles.chapterBody}
        data-roadmap-ready={ready ? 'true' : 'false'}
      >
        <Card padding={3}>
          <Stack gap={2}>
            <Heading level={3}>{t('contents')}</Heading>
            <div className={styles.contents}>
              {sections.map((section) => (
                <button
                  key={section.key}
                  type="button"
                  className={styles.contentsRow}
                  aria-current={selected === section.key}
                  onClick={() => select(section.key)}
                >
                  <span
                    className={`${styles.dot} ${
                      section.totals.percent === 100
                        ? styles.dotDone
                        : section.totals.done > 0
                          ? styles.dotPart
                          : ''
                    }`}
                    aria-hidden="true"
                  />
                  <span className={styles.outlineLabel}>
                    <Text type="supporting">
                      {section.sectionCode ? `${section.sectionCode} ` : ''}
                      {section.label}
                    </Text>
                  </span>
                  <Text type="supporting" color="secondary">
                    {t('doneOf', {done: section.totals.done, total: section.totals.leaves})}
                  </Text>
                </button>
              ))}

              {compareTables.length > 0 ? (
                <button
                  type="button"
                  className={styles.contentsRow}
                  onClick={() => {
                    setFocus({box: compareTables[0]!.box, nonce: Date.now()});
                    choose('map');
                  }}
                >
                  <span className={styles.dot} aria-hidden="true" />
                  <span className={styles.outlineLabel}>
                    <Text type="supporting">{t('confusedConcepts')}</Text>
                  </span>
                  <Text type="supporting" color="secondary">
                    {compareTables.length}
                  </Text>
                </button>
              ) : null}

              {diagrams.length > 0 ? (
                <button
                  type="button"
                  className={styles.contentsRow}
                  onClick={() => {
                    setFocus({box: diagrams[0]!.box, nonce: Date.now()});
                    choose('map');
                  }}
                >
                  <span className={styles.dot} aria-hidden="true" />
                  <span className={styles.outlineLabel}>
                    <Text type="supporting">{t('bookDiagrams')}</Text>
                  </span>
                  <Text type="supporting" color="secondary">
                    {diagrams.length}
                  </Text>
                </button>
              ) : null}
            </div>
          </Stack>
        </Card>

        <div>
          {mode === 'map' ? (
            <PosterViewer
              documentId={view.documentId}
              label={t('posterAlt', {title: view.title})}
              space={{width: view.width, height: view.height}}
              overlays={overlays}
              onOverlayClick={(key) => select(key, false)}
              focus={focus}
            />
          ) : (
            <Card padding={0}>
              <ChapterOutline
                nodes={view.nodes}
                callouts={view.callouts}
                statuses={statuses}
                selected={selected}
                onSelect={(key) => select(key, false)}
              />
            </Card>
          )}
        </div>

        {node ? (
          <div className={styles.drawer}>
            <ChapterDrawer
              documentId={view.documentId}
              node={node}
              breadcrumb={breadcrumb}
              childNodes={childrenOf.get(node.key) ?? []}
              callouts={view.callouts.filter((callout) => callout.nodeKey === node.key)}
              statuses={statuses}
              position={position}
              prevKey={index > 0 ? view.nodes[index - 1]!.key : null}
              nextKey={
                index >= 0 && index < view.nodes.length - 1 ? view.nodes[index + 1]!.key : null
              }
              onSelect={(key) => select(key)}
              onStatus={(key, status) => void setStatus(key, status)}
              onClose={() => select(null, false)}
            />
          </div>
        ) : null}
      </div>

      <Drawer
        isOpen={tipsOpen}
        onOpenChange={setTipsOpen}
        label={t('tips', {count: view.callouts.length})}
        padding={4}
      >
        <Stack gap={3}>
          <Heading level={2}>{t('tips', {count: view.callouts.length})}</Heading>
          {view.callouts.map((callout) => (
            <button
              key={callout.id}
              type="button"
              className={`${styles.callout} ${styles.calloutClickable} ${styles[`callout${callout.kind}`] ?? ''}`}
              onClick={() => {
                setFocus({box: callout.box, nonce: Date.now()});
                setTipsOpen(false);
                choose('map');
              }}
            >
              <Text type="supporting" weight="semibold">
                {t(`callout.${callout.kind}`)}
              </Text>
              <Text type="supporting" color="secondary">
                {callout.text}
              </Text>
            </button>
          ))}
        </Stack>
      </Drawer>

      <Drawer
        isOpen={compareOpen}
        onOpenChange={setCompareOpen}
        label={t('compare', {count: compareTables.length})}
        padding={4}
      >
        <Stack gap={3}>
          <Heading level={2}>{t('confusedConcepts')}</Heading>
          {compareTables.map((region) => (
            <button
              key={region.id}
              type="button"
              className={`${styles.callout} ${styles.calloutClickable}`}
              onClick={() => {
                setFocus({box: region.box, nonce: Date.now()});
                setCompareOpen(false);
                choose('map');
              }}
            >
              <Text weight="semibold">{region.label ?? t('comparison')}</Text>
            </button>
          ))}
        </Stack>
      </Drawer>
    </Stack>
  );
}

function share(part: number, total: number): number {
  return total <= 0 ? 0 : Math.round((part / total) * 1000) / 10;
}
