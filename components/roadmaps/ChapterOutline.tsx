'use client';

import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Text} from '@astryxdesign/core/Text';
import {STATUS_MARK} from './MapView';
import styles from './StudentRoadmap.module.css';
import type {CalloutView, ChapterNodeItem, NodeStatusCode} from './types';

/**
 * The chapter poster as text (M10A §7.3).
 *
 * Everything printed on the poster, in order: the branches, the topics, what
 * each one says, and the exam tips and memory tricks attached to them. This
 * is the reading mode — a screen reader's, a phone's, and Ctrl+F's — so
 * nothing is left out of it to save room.
 */

export interface ChapterOutlineProps {
  nodes: readonly ChapterNodeItem[];
  callouts: readonly CalloutView[];
  statuses: Record<string, NodeStatusCode>;
  selected: string | null;
  onSelect: (key: string) => void;
}

const INDENT: Record<ChapterNodeItem['level'], number> = {SECTION: 0, TOPIC: 1, SUBNODE: 2};

export function ChapterOutline({
  nodes,
  callouts,
  statuses,
  selected,
  onSelect,
}: ChapterOutlineProps) {
  const t = useTranslations('roadmap');

  return (
    <div className={styles.outline} role="tree" aria-label={t('outline')}>
      {nodes.map((node, index) => {
        const status = statuses[node.key];
        const attached = callouts.filter((callout) => callout.nodeKey === node.key);

        return (
          <div key={node.key}>
            <button
              type="button"
              role="treeitem"
              aria-level={INDENT[node.level] + 1}
              aria-posinset={index + 1}
              aria-setsize={nodes.length}
              aria-selected={selected === node.key}
              className={styles.outlineRow}
              style={{paddingLeft: `calc(var(--spacing-3) + ${INDENT[node.level] * 20}px)`}}
              onClick={() => onSelect(node.key)}
            >
              <span
                className={[
                  styles.outlineLabel,
                  status === 'DONE' || status === 'SKIPPED' ? styles.struck : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                <Text weight={node.level === 'SECTION' ? 'semibold' : 'normal'} color="inherit">
                  {status ? `${STATUS_MARK[status]} ` : ''}
                  {node.sectionCode && !node.label.startsWith(node.sectionCode)
                    ? `${node.sectionCode} `
                    : ''}
                  {node.label}
                </Text>
                {node.summary ? (
                  <Text type="supporting" color="secondary" as="div">
                    {node.summary}
                  </Text>
                ) : null}
              </span>

              {node.totals.leaves > 1 ? (
                <Text type="supporting" color="secondary">
                  {t('doneOf', {done: node.totals.done, total: node.totals.leaves})}
                </Text>
              ) : null}
              {status ? <Badge variant={badgeOf(status)} label={t(`status.${status}`)} /> : null}
            </button>

            {attached.map((callout) => (
              <div
                key={callout.id}
                className={`${styles.callout} ${styles[`callout${callout.kind}`] ?? ''}`}
                style={{marginLeft: `calc(var(--spacing-3) + ${(INDENT[node.level] + 1) * 20}px)`}}
              >
                <Text type="supporting" weight="semibold">
                  {t(`callout.${callout.kind}`)}
                </Text>
                <Text type="supporting" color="secondary">
                  {callout.text}
                </Text>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}

function badgeOf(status: NodeStatusCode) {
  if (status === 'DONE') return 'success' as const;
  if (status === 'LEARNING') return 'warning' as const;
  return 'neutral' as const;
}
