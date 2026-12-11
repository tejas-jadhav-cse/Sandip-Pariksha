'use client';

import {useCallback, useEffect, useMemo, useState} from 'react';
import Link from 'next/link';
import {usePathname, useRouter, useSearchParams} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {ListView} from './ListView';
import {MapView} from './MapView';
import {NodeDrawer} from './NodeDrawer';
import {PosterViewer} from './PosterViewer';
import styles from './StudentRoadmap.module.css';
import type {MapNodeView, NodeStatusCode, RoadmapScreenView} from './types';

/**
 * The Syllabus Roadmap (M10A §7.1).
 *
 * Three ways to read the same tree — the native map, a text outline and the
 * poster itself — over one set of statuses. Which one a student last used is
 * remembered, because choosing it again every lesson is the kind of small
 * friction that stops a tool being opened at all.
 *
 * Ticking a topic is optimistic: the node changes colour at once and the
 * write follows. If the write fails the tick goes back and a line says so,
 * which is better than a spinner on something that takes 40ms.
 */

type Mode = 'map' | 'list' | 'poster';
const MODE_KEY = 'roadmap.mode';

export function RoadmapScreen({view}: {view: RoadmapScreenView}) {
  const t = useTranslations('roadmap');
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const [mode, setMode] = useState<Mode>('map');
  const [statuses, setStatuses] = useState(view.statuses);
  const [selected, setSelected] = useState<string | null>(params.get('node'));
  const [failed, setFailed] = useState(false);
  /**
   * True once this has hydrated.
   *
   * Until then the nodes are server-rendered buttons with no handlers on
   * them, so a click does nothing and silently. Saying so in the DOM lets a
   * test wait for the page to be alive rather than for it to merely look
   * alive, which is the difference between a real failure and a race.
   */
  const [ready, setReady] = useState(false);

  // The poster is a desktop thing and the map needs room to pan; on a phone
  // the outline is the readable view, so it is what opens there (§7.1).
  useEffect(() => {
    setReady(true);
    const stored = window.localStorage.getItem(MODE_KEY);
    if (stored === 'map' || stored === 'list' || stored === 'poster') {
      setMode(stored);
    } else if (window.matchMedia('(max-width: 767px)').matches) {
      setMode('list');
    }
  }, []);

  const choose = (next: Mode) => {
    setMode(next);
    window.localStorage.setItem(MODE_KEY, next);
  };

  const byKey = useMemo(() => new Map(view.nodes.map((node) => [node.key, node])), [view.nodes]);
  const childrenOf = useMemo(() => {
    const map = new Map<string, MapNodeView[]>();
    for (const node of view.nodes) {
      if (!node.parentKey) continue;
      const list = map.get(node.parentKey) ?? [];
      list.push(node);
      map.set(node.parentKey, list);
    }
    return map;
  }, [view.nodes]);

  const node = selected ? (byKey.get(selected) ?? null) : null;
  const index = node ? view.nodes.findIndex((candidate) => candidate.key === node.key) : -1;

  const select = useCallback(
    (key: string | null) => {
      setSelected(key);
      // The URL carries the selection so a node can be linked to and a reload
      // lands back on it.
      const next = new URLSearchParams(params.toString());
      if (key) next.set('node', key);
      else next.delete('node');
      router.replace(`${pathname}${next.size > 0 ? `?${next.toString()}` : ''}`, {scroll: false});
    },
    [params, pathname, router],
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
        // The totals on the strip and the bar are rolled up on the server, so
        // the page is refreshed once the write lands rather than recomputed
        // here in a second implementation that could disagree with it.
        router.refresh();
      } catch {
        // Only this node goes back, not the whole map: another tick may have
        // landed in the meantime and must not be undone by this one failing.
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

  // Keyboard, as on roadmap.sh (§7.1). Ignored while a field has focus so
  // that typing a "d" into a search box does not tick a topic off.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.ctrlKey || event.metaKey || event.altKey) return;

      // Escape closes the drawer from anywhere, including from inside the
      // status radios — that is where the focus usually is when a student
      // wants to get out of it.
      if (event.key === 'Escape') {
        select(null);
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

  const breadcrumb = useMemo(() => {
    const chain: MapNodeView[] = [];
    let cursor = node?.parentKey ?? null;
    while (cursor) {
      const parent = byKey.get(cursor);
      if (!parent) break;
      chain.unshift(parent);
      cursor = parent.parentKey;
    }
    return chain;
  }, [node, byKey]);

  const files =
    node && node.level === 'CHAPTER'
      ? (view.teacherFiles.find((chapter) => chapter.number === node.chapterNumber)?.items ?? [])
      : [];

  const {done, learning, skipped, leaves, percent} = view.overall;

  return (
    <Stack gap={4} className={styles.page}>
      <HStack gap={3} hAlign="between" vAlign="end" wrap="wrap">
        <Stack gap={1}>
          <Text type="supporting" color="secondary">
            {view.streamName}
          </Text>
          <Heading level={1}>{t('title')}</Heading>
          <Text color="secondary">{t('help')}</Text>
          {/* R-1: the creators are named wherever their work is shown. */}
          {view.creditsText ? (
            <Text type="supporting" color="secondary">
              {view.creditsText}
            </Text>
          ) : null}
        </Stack>

        <HStack gap={2} wrap="wrap">
          <Button
            as={Link}
            href={`/api/roadmaps/${view.documentId}/original.pdf`}
            target="_blank"
            variant="secondary"
            label={t('originalPdf')}
          />
        </HStack>
      </HStack>

      <Card padding={4}>
        <Stack gap={3}>
          <div className={styles.toolbar}>
            <SegmentedControl
              label={t('viewPicker')}
              size="sm"
              value={mode}
              onChange={(value) => choose(value as Mode)}
            >
              <SegmentedControlItem value="map" label={t('mapView')} />
              <SegmentedControlItem value="list" label={t('listView')} />
              <SegmentedControlItem value="poster" label={t('posterView')} />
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

          <div className={styles.legend}>
            <LegendKey color="var(--color-success)" text={t('legendDone', {count: done})} />
            <LegendKey color="var(--color-warning)" text={t('legendLearning', {count: learning})} />
            <LegendKey
              color="var(--color-border-emphasized)"
              text={t('legendSkipped', {count: skipped})}
            />
            <LegendKey
              color="var(--color-neutral)"
              text={t('legendTodo', {count: leaves - done - learning - skipped})}
            />
          </div>

          {failed ? <Banner status="error" collapsible={false} title={t('saveFailed')} /> : null}
        </Stack>
      </Card>

      <div className={styles.strip}>
        {view.chapters.map((chapter) => (
          <button
            key={chapter.number}
            type="button"
            className={styles.chapterCard}
            onClick={() => chapter.key && select(chapter.key)}
          >
            <div className={styles.chapterHead}>
              <Text type="supporting" color="secondary">
                {t('chapterNumber', {number: chapter.number})}
              </Text>
              <Badge variant="neutral" label={t('marks', {marks: chapter.boardMarks})} />
            </div>
            <Text weight="semibold">{chapter.name}</Text>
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
          </button>
        ))}
      </div>

      <div
        className={node ? styles.withDrawer : undefined}
        data-roadmap-ready={ready ? 'true' : 'false'}
      >
        <div>
          {mode === 'map' ? (
            <MapView
              nodes={view.nodes}
              edges={view.edges}
              width={view.mapWidth}
              height={view.mapHeight}
              spineX={view.spineX}
              statuses={statuses}
              selected={selected}
              onSelect={select}
            />
          ) : null}

          {mode === 'list' ? (
            <Card padding={0}>
              <ListView
                nodes={view.nodes}
                statuses={statuses}
                selected={selected}
                onSelect={select}
              />
            </Card>
          ) : null}

          {mode === 'poster' ? (
            <PosterViewer
              documentId={view.documentId}
              label={t('posterAlt', {title: view.title})}
            />
          ) : null}
        </div>

        {node ? (
          <div className={styles.drawer}>
            <NodeDrawer
              node={node}
              breadcrumb={breadcrumb}
              childNodes={childrenOf.get(node.key) ?? []}
              statuses={statuses}
              prevKey={index > 0 ? view.nodes[index - 1]!.key : null}
              nextKey={
                index >= 0 && index < view.nodes.length - 1 ? view.nodes[index + 1]!.key : null
              }
              files={files}
              onSelect={select}
              onStatus={(key, status) => void setStatus(key, status)}
              onClose={() => select(null)}
            />
          </div>
        ) : null}
      </div>
    </Stack>
  );
}

function LegendKey({color, text}: {color: string; text: string}) {
  return (
    <span className={styles.legendKey}>
      <i className={styles.swatch} style={{background: color}} aria-hidden="true" />
      {text}
    </span>
  );
}

function share(part: number, total: number): number {
  return total <= 0 ? 0 : Math.round((part / total) * 1000) / 10;
}
