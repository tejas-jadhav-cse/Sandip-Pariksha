'use client';

import {useState, useTransition} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import styles from './Roadmaps.module.css';
import type {ReviewScreenView} from './types';

/**
 * Checking what came out of a poster before students see it (M10A §7.4).
 *
 * The poster on the left with every extracted box drawn on it, the tree on
 * the right. A teacher is answering one question — does this match the
 * poster — so the screen puts the two side by side and says plainly where
 * the extractor was unsure.
 *
 * There is no "add a definition" here and never will be (R-3). The words are
 * the poster's.
 *
 * Publishing is always a click even when every count agrees (§4 step 9). The
 * point of this screen is that somebody has looked.
 */

export function ReviewScreen({
  view,
  publish,
  unpublish,
}: {
  view: ReviewScreenView;
  publish: (documentId: string) => Promise<{ok: boolean; message?: string}>;
  unpublish: (documentId: string) => Promise<{ok: boolean}>;
}) {
  const t = useTranslations('roadmaps');
  const router = useRouter();
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  // Percentages, so the boxes stay on their cards however wide the panel is.
  const percent = (value: number, total: number) => `${(value / total) * 100}%`;

  return (
    <Stack gap={4} className={styles.page}>
      <Stack gap={2}>
        <AstryxLink href="/f/roadmaps">{t('backToSlots')}</AstryxLink>
        <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
          <Stack gap={1}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Heading level={1}>{view.title}</Heading>
              <Badge
                variant={view.status === 'LIVE' ? 'success' : 'warning'}
                label={t(`status.${view.status}`)}
              />
            </HStack>
            <Text type="supporting" color="secondary">
              {t('reviewMeta', {revision: view.revision, nodes: view.nodes.length})}
            </Text>
            {/* R-1: the creators are named on the screen as well as on the
                poster, and never only in the image. */}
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
              variant="secondary"
              label={t('originalPoster')}
            />
            {view.status === 'LIVE' ? (
              <Button
                variant="secondary"
                label={t('unpublish')}
                isDisabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    await unpublish(view.documentId);
                    router.refresh();
                  })
                }
              />
            ) : (
              <Button
                variant="primary"
                label={t('publish')}
                isDisabled={pending}
                onClick={() =>
                  startTransition(async () => {
                    const result = await publish(view.documentId);
                    setMessage(result.ok ? t('published') : (result.message ?? t('publishFailed')));
                    router.refresh();
                  })
                }
              />
            )}
          </HStack>
        </HStack>
      </Stack>

      {message ? <Banner status="info" collapsible={false} title={message} /> : null}

      {view.countsAgree ? (
        <Banner
          status="success"
          collapsible={false}
          title={t('countsOk', {found: view.found ?? '—'})}
        />
      ) : (
        <Banner
          status="warning"
          collapsible={false}
          title={t('countsOff')}
          description={t('countsOffBody', {
            declared: view.declared ?? '—',
            found: view.found ?? '—',
          })}
        />
      )}

      {view.warnings.length > 0 ? (
        <Card padding={4}>
          <Stack gap={2}>
            <Heading level={2}>{t('warnings')}</Heading>
            {view.warnings.map((warning) => (
              <Text key={warning} color="secondary">
                {warning}
              </Text>
            ))}
          </Stack>
        </Card>
      ) : null}

      <div className={styles.reviewBody}>
        <Card padding={4}>
          <Stack gap={3}>
            <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
              <Heading level={2}>{t('poster')}</Heading>
              <div className={styles.legend}>
                <span className={styles.legendKey}>
                  <i
                    className={styles.swatch}
                    style={{background: 'var(--color-success)'}}
                    aria-hidden="true"
                  />
                  {t('fromConnector')}
                </span>
                <span className={styles.legendKey}>
                  <i
                    className={styles.swatch}
                    style={{background: 'var(--color-warning)'}}
                    aria-hidden="true"
                  />
                  {t('fromGeometry')}
                </span>
                <span className={styles.legendKey}>
                  <i
                    className={styles.swatch}
                    style={{border: '2px dashed var(--color-text-error)'}}
                    aria-hidden="true"
                  />
                  {t('creditsProtected')}
                </span>
              </div>
            </HStack>

            <div className={styles.poster}>
              {/* eslint-disable-next-line @next/next/no-img-element -- streamed
                  through the app behind an auth check (D-33), not a public URL */}
              <img
                className={styles.posterImage}
                src={`/api/roadmaps/${view.documentId}/minimap.webp`}
                alt={t('posterAlt', {title: view.title})}
              />
              <div className={styles.boxLayer}>
                {view.nodes.map((node) => (
                  <span
                    key={node.id}
                    className={`${styles.nodeBox} ${node.confidence >= 1 ? styles.boxSure : styles.boxGuess}`}
                    style={{
                      left: percent(node.box.x, view.width),
                      top: percent(node.box.y, view.height),
                      width: percent(node.box.w, view.width),
                      height: percent(node.box.h, view.height),
                    }}
                    title={`${node.label} · ${node.key}`}
                  />
                ))}
                <span
                  className={styles.creditsBox}
                  style={{
                    left: percent(view.creditsBox.x, view.width),
                    top: percent(view.creditsBox.y, view.height),
                    width: percent(view.creditsBox.w, view.width),
                    height: percent(view.creditsBox.h, view.height),
                  }}
                  title={t('creditsProtected')}
                />
              </div>
            </div>
          </Stack>
        </Card>

        <Card padding={4}>
          <Stack gap={2}>
            <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
              <Heading level={2}>{t('structure')}</Heading>
              {view.lowConfidence.length > 0 ? (
                <Badge variant="warning" label={t('toCheck', {count: view.lowConfidence.length})} />
              ) : null}
            </HStack>

            <div className={styles.tree}>
              {view.nodes.map((node) => (
                <div
                  key={node.id}
                  className={styles.treeRow}
                  style={{paddingLeft: `${node.depth * 14}px`}}
                >
                  <span className={styles.treeLabel}>
                    <Text weight={node.depth === 0 ? 'semibold' : 'normal'}>
                      {node.sectionCode ? `${node.sectionCode} ` : ''}
                      {node.label}
                    </Text>
                  </span>
                  {node.confidence < 1 ? <Badge variant="warning" label={t('guess')} /> : null}
                  {node.children > 0 ? (
                    <Text type="supporting" color="secondary">
                      {node.children}
                    </Text>
                  ) : null}
                </div>
              ))}
            </div>
          </Stack>
        </Card>
      </div>

      <div className={styles.reviewBody}>
        <Card padding={4}>
          <Stack gap={2}>
            <Heading level={2}>{t('callouts', {count: view.callouts.length})}</Heading>
            {view.callouts.length === 0 ? (
              <Text color="secondary">{t('noCallouts')}</Text>
            ) : (
              view.callouts.slice(0, 12).map((callout) => (
                <div key={callout.id} className={styles.listRow}>
                  <Text type="supporting">{callout.text.slice(0, 90)}</Text>
                  <Badge variant="neutral" label={t(`callout.${callout.kind}`)} />
                </div>
              ))
            )}
          </Stack>
        </Card>

        <Card padding={4}>
          <Stack gap={2}>
            <Heading level={2}>{t('regions', {count: view.regions.length})}</Heading>
            {view.regions.map((region) => (
              <div key={region.id} className={styles.listRow}>
                <Text type="supporting">{region.label || '—'}</Text>
                <Badge variant="neutral" label={t(`region.${region.kind}`)} />
              </div>
            ))}
          </Stack>
        </Card>
      </div>
    </Stack>
  );
}
