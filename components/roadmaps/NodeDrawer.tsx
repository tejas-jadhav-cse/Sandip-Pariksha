'use client';

import {useEffect, useRef} from 'react';
import Link from 'next/link';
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
import type {MapNodeView, NodeStatusCode} from './types';

/**
 * What one topic says (M10A §7.1).
 *
 * Every word in here is the poster's own — the label as printed and the line
 * printed under it. The drawer adds navigation and a status, and nothing
 * else, because the portal does not teach (R-3).
 */

export interface NodeDrawerProps {
  node: MapNodeView;
  breadcrumb: readonly MapNodeView[];
  childNodes: readonly MapNodeView[];
  statuses: Record<string, NodeStatusCode>;
  prevKey: string | null;
  nextKey: string | null;
  /** M4's published PDFs for this chapter, when the node is a chapter. */
  files: readonly {id: string; title: string}[];
  onSelect: (key: string) => void;
  onStatus: (key: string, status: NodeStatusCode | null) => void;
  onClose: () => void;
}

const NONE = 'NONE';

/** "1.2 Forms in HTML5" — the code only where the label does not carry it. */
function crumbLabel(step: MapNodeView): string {
  if (!step.sectionCode || step.label.startsWith(step.sectionCode)) return step.label;
  return `${step.sectionCode} ${step.label}`;
}

export function NodeDrawer({
  node,
  breadcrumb,
  childNodes,
  statuses,
  prevKey,
  nextKey,
  files,
  onSelect,
  onStatus,
  onClose,
}: NodeDrawerProps) {
  const t = useTranslations('roadmap');
  const heading = useRef<HTMLDivElement>(null);

  // Focus follows the selection, so a keyboard user who opened a node is
  // already inside it and `Esc` has something to close (§12).
  useEffect(() => {
    heading.current?.focus();
  }, [node.key]);

  const status = statuses[node.key];
  const counted = node.totals.leaves - node.totals.skipped;

  return (
    <Card padding={4}>
      <Stack gap={4}>
        <Stack gap={2}>
          <div className={styles.drawerHead}>
            <span className={styles.drawerCrumb}>
              <Text type="supporting" color="secondary">
                {breadcrumb.map(crumbLabel).join(' › ') || t('roadmapWord')}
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
          {node.body.map((line, index) => (
            <Text key={`${node.key}-body-${index}`} type="supporting" color="secondary">
              {line}
            </Text>
          ))}
        </Stack>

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

        {node.totals.leaves > 1 ? (
          <Text type="supporting" color="secondary">
            {t('subtreeProgress', {
              percent: node.totals.percent,
              done: node.totals.done,
              total: counted,
            })}
          </Text>
        ) : null}

        {childNodes.length > 0 ? (
          <Stack gap={1}>
            <Heading level={3}>{t('inside', {count: childNodes.length})}</Heading>
            {childNodes.map((child) => (
              <button
                key={child.key}
                type="button"
                className={styles.childRow}
                onClick={() => onSelect(child.key)}
              >
                <Text color="inherit">
                  {statuses[child.key] ? `${STATUS_MARK[statuses[child.key]!]} ` : ''}
                  {child.label}
                </Text>
                <Text type="supporting" color="secondary">
                  {child.totals.leaves > 1
                    ? t('doneOf', {done: child.totals.done, total: child.totals.leaves})
                    : t(`status.${statuses[child.key] ?? 'NONE'}`)}
                </Text>
              </button>
            ))}
          </Stack>
        ) : null}

        {files.length > 0 ? (
          <Stack gap={2}>
            <Heading level={3}>{t('fromTeacher')}</Heading>
            {files.map((file) => (
              <Button
                key={file.id}
                as={Link}
                href={`/api/content/${file.id}`}
                target="_blank"
                size="sm"
                variant="secondary"
                label={file.title}
              />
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
