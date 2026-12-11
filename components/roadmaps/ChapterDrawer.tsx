'use client';

import {useEffect, useRef} from 'react';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {RadioList, RadioListItem} from '@astryxdesign/core/RadioList';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {STATUS_MARK} from './MapView';
import styles from './StudentRoadmap.module.css';
import type {CalloutView, ChapterNodeItem, NodeStatusCode} from './types';

/**
 * One card of a chapter poster (M10A §7.3).
 *
 * The crop is the card as printed — the words, the diagram, the colour — so
 * a student reading the drawer is reading the poster, not our paraphrase of
 * it (R-3). Everything else here is navigation and a status.
 */

export interface ChapterDrawerProps {
  documentId: string;
  node: ChapterNodeItem;
  breadcrumb: readonly ChapterNodeItem[];
  childNodes: readonly ChapterNodeItem[];
  callouts: readonly CalloutView[];
  statuses: Record<string, NodeStatusCode>;
  position: {index: number; total: number} | null;
  prevKey: string | null;
  nextKey: string | null;
  onSelect: (key: string) => void;
  onStatus: (key: string, status: NodeStatusCode | null) => void;
  onClose: () => void;
}

const NONE = 'NONE';
/** Tapping a sub-node walks round the statuses rather than opening a menu. */
const CYCLE: (NodeStatusCode | null)[] = ['DONE', 'LEARNING', 'SKIPPED', null];

export function ChapterDrawer({
  documentId,
  node,
  breadcrumb,
  childNodes,
  callouts,
  statuses,
  position,
  prevKey,
  nextKey,
  onSelect,
  onStatus,
  onClose,
}: ChapterDrawerProps) {
  const t = useTranslations('roadmap');
  const heading = useRef<HTMLDivElement>(null);

  useEffect(() => {
    heading.current?.focus();
  }, [node.key]);

  const status = statuses[node.key];

  return (
    <Card padding={4}>
      <Stack gap={4}>
        <Stack gap={2}>
          <div className={styles.drawerHead}>
            <span className={styles.drawerCrumb}>
              <Text type="supporting" color="secondary">
                {[
                  ...breadcrumb.map((step) =>
                    step.sectionCode && !step.label.startsWith(step.sectionCode)
                      ? `${step.sectionCode} ${step.label}`
                      : step.label,
                  ),
                  position ? t('topicOf', {index: position.index, total: position.total}) : null,
                ]
                  .filter(Boolean)
                  .join(' › ') || t('roadmapWord')}
              </Text>
            </span>
            <Button size="sm" variant="ghost" label={t('close')} onClick={onClose} />
          </div>

          <div ref={heading} tabIndex={-1}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              {node.sectionCode ? <Badge variant="purple" label={node.sectionCode} /> : null}
              <Heading level={2}>{node.label}</Heading>
            </HStack>
          </div>

          {node.summary ? <Text color="secondary">{node.summary}</Text> : null}
        </Stack>

        {/* eslint-disable-next-line @next/next/no-img-element -- cut from the
            poster on request and streamed behind an auth check (D-33) */}
        <img
          className={styles.crop}
          src={`/api/roadmaps/${documentId}/crop?node=${encodeURIComponent(node.key)}`}
          alt={t('cropAlt', {label: node.label})}
          loading="lazy"
        />

        <RadioList
          label={t('statusLabel')}
          orientation="horizontal"
          value={status ?? NONE}
          onChange={(value: string) =>
            onStatus(node.key, value === NONE ? null : (value as NodeStatusCode))
          }
        >
          <RadioListItem value="DONE" label={`${STATUS_MARK.DONE} ${t('status.DONE')}`} />
          <RadioListItem
            value="LEARNING"
            label={`${STATUS_MARK.LEARNING} ${t('status.LEARNING')}`}
          />
          <RadioListItem value="SKIPPED" label={`${STATUS_MARK.SKIPPED} ${t('status.SKIPPED')}`} />
          <RadioListItem value={NONE} label={t('status.NONE')} />
        </RadioList>

        {childNodes.length > 0 ? (
          <Stack gap={1}>
            <Heading level={3}>{t('inside', {count: childNodes.length})}</Heading>
            {childNodes.map((child) => {
              const childStatus = statuses[child.key];
              return (
                <div key={child.key} className={styles.listRow}>
                  <button
                    type="button"
                    className={styles.childRow}
                    onClick={() => onSelect(child.key)}
                  >
                    <Text color="inherit">{child.label}</Text>
                    {child.summary ? (
                      <Text type="supporting" color="secondary">
                        {child.summary}
                      </Text>
                    ) : null}
                  </button>
                  {/* One tap walks the status round, so a list of six
                      sub-nodes is six taps rather than six menus. */}
                  <Button
                    size="sm"
                    variant="secondary"
                    label={childStatus ? `${STATUS_MARK[childStatus]}` : '·'}
                    aria-label={`${child.label}, ${t(`status.${childStatus ?? 'NONE'}`)}`}
                    onClick={() => onStatus(child.key, cycle(childStatus))}
                  />
                </div>
              );
            })}
          </Stack>
        ) : null}

        {callouts.length > 0 ? (
          <Stack gap={2}>
            <Heading level={3}>{t('calloutsHere')}</Heading>
            {callouts.map((callout) => (
              <div
                key={callout.id}
                className={`${styles.callout} ${styles[`callout${callout.kind}`] ?? ''}`}
              >
                <Text type="supporting" weight="semibold">
                  {t(`callout.${callout.kind}`)}
                </Text>
                <Text type="supporting" color="secondary">
                  {callout.text}
                </Text>
              </div>
            ))}
          </Stack>
        ) : null}

        <HStack gap={2} hAlign="between">
          <Button
            size="sm"
            variant="secondary"
            label={t('previous')}
            isDisabled={!prevKey}
            onClick={() => prevKey && onSelect(prevKey)}
          />
          <Button
            size="sm"
            variant="secondary"
            label={t('next')}
            isDisabled={!nextKey}
            onClick={() => nextKey && onSelect(nextKey)}
          />
        </HStack>
      </Stack>
    </Card>
  );
}

function cycle(current: NodeStatusCode | undefined): NodeStatusCode | null {
  const at = CYCLE.indexOf(current ?? null);
  return CYCLE[(at + 1) % CYCLE.length] ?? null;
}
