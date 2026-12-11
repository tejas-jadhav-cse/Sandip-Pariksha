'use client';

import {useRef, useState, useTransition} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import styles from './Roadmaps.module.css';
import type {RoadmapsScreenView, SlotView} from './types';

/**
 * Faculty roadmaps — the seven slots of a stream (M10A §7.4).
 *
 * A table of places to fill rather than a list of documents. Six empty rows
 * say what is missing; an empty list says nothing.
 *
 * Posters are uploaded one request at a time even when fourteen files are
 * dropped, so the table can show which file is on its way and which failed,
 * rather than one bar for all of them that tells a teacher nothing when it
 * stops.
 */

interface Pending {
  key: string;
  title: string;
  state: 'waiting' | 'sending' | 'done' | 'failed';
  message?: string;
}

export function RoadmapsScreen({view}: {view: RoadmapsScreenView}) {
  const t = useTranslations('roadmaps');
  const router = useRouter();
  const inputRef = useRef<HTMLInputElement>(null);

  const [pending, setPending] = useState<Pending[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [, startTransition] = useTransition();

  /**
   * Pairs the dropped files up by name and sends them.
   *
   * Each poster is a PDF and an HTML export of the same name, so they are
   * matched on the stem; a file whose partner is missing is reported rather
   * than sent, because a PDF alone cannot become a roadmap (D-75).
   */
  const send = async (files: FileList) => {
    setError(null);

    const byStem = new Map<string, {pdf?: File; html?: File}>();
    for (const file of [...files]) {
      const stem = file.name.replace(/\.(pdf|html?)$/i, '');
      const entry = byStem.get(stem) ?? {};
      if (/\.pdf$/i.test(file.name)) entry.pdf = file;
      if (/\.html?$/i.test(file.name)) entry.html = file;
      byStem.set(stem, entry);
    }

    const queued: Pending[] = [];
    for (const [stem, pair] of byStem) {
      const slot = matchSlot(stem, view.slots);
      if (!slot) {
        queued.push({key: stem, title: stem, state: 'failed', message: t('noSlot')});
        continue;
      }
      if (!pair.pdf || !pair.html) {
        queued.push({key: stem, title: stem, state: 'failed', message: t('needsBoth')});
        continue;
      }
      queued.push({key: stem, title: slot.title, state: 'waiting'});
    }

    setPending(queued);

    for (const [stem, pair] of byStem) {
      const slot = matchSlot(stem, view.slots);
      if (!slot || !pair.pdf || !pair.html) continue;

      setPending((all) =>
        all.map((entry) => (entry.key === stem ? {...entry, state: 'sending'} : entry)),
      );

      const body = new FormData();
      body.set('streamId', view.streamId);
      body.set('kind', slot.kind);
      if (slot.chapterId) body.set('chapterId', slot.chapterId);
      body.set('title', slot.title);
      body.set('pdf', pair.pdf);
      body.set('html', pair.html);

      try {
        const response = await fetch('/api/roadmaps/upload', {method: 'POST', body});
        const result = (await response.json()) as {ok: boolean; message?: string};
        setPending((all) =>
          all.map((entry) =>
            entry.key === stem
              ? {
                  ...entry,
                  state: result.ok ? 'done' : 'failed',
                  message: result.ok ? undefined : result.message,
                }
              : entry,
          ),
        );
      } catch {
        setPending((all) =>
          all.map((entry) =>
            entry.key === stem ? {...entry, state: 'failed', message: t('uploadFailed')} : entry,
          ),
        );
      }
    }

    startTransition(() => router.refresh());
  };

  return (
    <Stack gap={5} className={styles.page}>
      <HStack gap={3} hAlign="between" vAlign="end" wrap="wrap">
        <Stack gap={1}>
          <Heading level={1}>{t('title')}</Heading>
          <Text color="secondary">{t('subtitle')}</Text>
        </Stack>
        <HStack gap={2} vAlign="end" wrap="wrap">
          <Selector
            label={t('stream')}
            value={view.streamId}
            onChange={(value: string) => router.push(`/f/roadmaps?stream=${value}`)}
            options={view.streams.map((stream) => ({value: stream.id, label: stream.name}))}
          />
          <Button variant="primary" label={t('upload')} onClick={() => inputRef.current?.click()} />
        </HStack>
      </HStack>

      <input
        ref={inputRef}
        type="file"
        multiple
        accept=".pdf,.html,.htm"
        className={styles.hiddenInput}
        onChange={(event) => {
          if (event.target.files?.length) void send(event.target.files);
          event.target.value = '';
        }}
      />

      <Banner status="info" collapsible={false} title={t('howTitle')} description={t('howBody')} />

      {error ? <Banner status="error" collapsible={false} title={error} /> : null}

      {pending.length > 0 ? (
        <Card padding={4}>
          <Stack gap={2}>
            <Heading level={2}>{t('uploading')}</Heading>
            {pending.map((entry) => (
              <div key={entry.key} className={styles.listRow}>
                <Text>{entry.title}</Text>
                <HStack gap={2} vAlign="center">
                  {entry.message ? (
                    <Text type="supporting" color="secondary">
                      {entry.message}
                    </Text>
                  ) : null}
                  <Badge
                    variant={
                      entry.state === 'done'
                        ? 'success'
                        : entry.state === 'failed'
                          ? 'error'
                          : 'warning'
                    }
                    label={t(`state.${entry.state}`)}
                  />
                </HStack>
              </div>
            ))}
          </Stack>
        </Card>
      ) : null}

      <Card padding={0}>
        <div className={styles.tableScroll}>
          <table className={styles.table}>
            <thead>
              <tr>
                <th>{t('col.slot')}</th>
                <th>{t('col.structure')}</th>
                <th>{t('col.check')}</th>
                <th>{t('col.status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {view.slots.map((slot) => (
                <tr key={slot.key}>
                  <td className={styles.strong}>{slot.title}</td>
                  <td className={styles.mono}>{slot.structure ?? '—'}</td>
                  <td className={checkClass(slot.check.tone)}>{slot.check.text}</td>
                  <td>
                    <Badge
                      variant={statusVariant(slot.status)}
                      label={t(`status.${slot.status}`)}
                    />
                  </td>
                  <td>
                    {slot.documentId ? (
                      <Button
                        as={Link}
                        href={`/f/roadmaps/${slot.documentId}/review`}
                        size="sm"
                        variant="secondary"
                        label={slot.status === 'LIVE' ? t('open') : t('review')}
                      />
                    ) : (
                      <Text type="supporting" color="secondary">
                        {t('notUploaded')}
                      </Text>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </Stack>
  );

  function checkClass(tone: SlotView['check']['tone']): string | undefined {
    if (tone === 'ok') return styles.good;
    if (tone === 'warn') return styles.warn;
    return styles.muted;
  }
}

/** The slot a file stem names, matched the same way the server does. */
function matchSlot(stem: string, slots: readonly SlotView[]): SlotView | null {
  const chapter = stem.match(/ch(?:apter)?\s*0?([1-9]\d?)/i);
  if (chapter) {
    const number = Number(chapter[1]);
    return slots.find((slot) => slot.chapterNumber === number) ?? null;
  }
  if (/complete|full[\s-]*syllabus|whole/i.test(stem)) {
    return slots.find((slot) => slot.kind === 'COMPLETE') ?? null;
  }
  return null;
}

function statusVariant(status: SlotView['status']) {
  if (status === 'LIVE') return 'success' as const;
  if (status === 'NEEDS_REVIEW') return 'warning' as const;
  if (status === 'FAILED') return 'error' as const;
  if (status === 'PROCESSING') return 'info' as const;
  return 'neutral' as const;
}
