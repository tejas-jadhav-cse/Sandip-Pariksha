'use client';

import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Text} from '@astryxdesign/core/Text';
import {STATUS_MARK} from './MapView';
import styles from './StudentRoadmap.module.css';
import type {MapNodeView, NodeStatusCode} from './types';

/**
 * The same tree as text (M10A §7.1).
 *
 * This is not a lesser view. It is the one a screen reader reads, the one
 * Ctrl+F searches, the one that works on a phone, and the one that prints —
 * so every node is here, in the poster's own order, with its status said in
 * words as well as shown in colour.
 */

export interface ListViewProps {
  nodes: readonly MapNodeView[];
  statuses: Record<string, NodeStatusCode>;
  selected: string | null;
  onSelect: (key: string) => void;
}

export function ListView({nodes, statuses, selected, onSelect}: ListViewProps) {
  const t = useTranslations('roadmap');

  return (
    <div className={styles.outline} role="tree" aria-label={t('outline')}>
      {nodes.map((node, index) => {
        const status = statuses[node.key];
        return (
          <button
            key={node.key}
            type="button"
            role="treeitem"
            aria-level={node.depth + 1}
            aria-posinset={index + 1}
            aria-setsize={nodes.length}
            aria-selected={selected === node.key}
            className={styles.outlineRow}
            style={{paddingLeft: `calc(var(--spacing-3) + ${node.depth * 20}px)`}}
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
              <Text weight={node.depth <= 1 ? 'semibold' : 'normal'} color="inherit">
                {status ? `${STATUS_MARK[status]} ` : ''}
                {node.sectionCode && !node.label.startsWith(node.sectionCode)
                  ? `${node.sectionCode} `
                  : ''}
                {node.label}
              </Text>
            </span>

            {node.totals.leaves > 1 ? (
              <Text type="supporting" color="secondary">
                {t('doneOf', {done: node.totals.done, total: node.totals.leaves})}
              </Text>
            ) : null}

            {status ? <Badge variant={badgeOf(status)} label={t(`status.${status}`)} /> : null}
          </button>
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
