'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import type {Socket} from 'socket.io-client';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Heading} from '@astryxdesign/core/Heading';
import {BackButton} from '@/components/shell/BackButton';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {formatClock} from '@/components/exam/layout';
import {ask, connectLive} from '@/lib/live/client';
import {
  EVENT,
  type AttendanceRow,
  type AttendanceUpdate,
  type IntegrityFeedItem,
} from '@/lib/live/protocol';
import styles from './Live.module.css';

/**
 * The live-exam control room (design/FacultyLiveExam.dc.html, spec §12.3).
 *
 * One screen a teacher watches for two and a half hours, so it answers the
 * questions they actually ask, in the order they ask them: who is here, can
 * I start, who is in trouble, and is anybody stuck.
 *
 * Every number comes from the server's own `attendance:update`, rebuilt from
 * the database on each broadcast. Nothing is counted in this component — a
 * teacher who reloads mid-exam must see the same figures as the one who did
 * not, and the two of them may be on different realtime instances.
 */

type Filter = 'all' | 'present' | 'absent' | 'attention';

export function ControlRoom({
  exam,
  realtimeUrl,
  initial,
  reservedQuestions,
}: {
  exam: {
    id: string;
    code: string;
    title: string;
    paperTitle: string;
    streamName: string;
    totalMarks: number;
    durationMin: number | null;
    batchNames: string[];
    scheduledAt: string;
  };
  realtimeUrl: string;
  initial: AttendanceUpdate | null;
  reservedQuestions: number;
}) {
  const t = useTranslations('control');
  const back = useTranslations('back');
  const router = useRouter();

  const [state, setState] = useState<AttendanceUpdate | null>(initial);
  const [feed, setFeed] = useState<IntegrityFeedItem[]>([]);
  const [filter, setFilter] = useState<Filter>('all');
  const [confirming, setConfirming] = useState<'start' | 'end' | 'message' | 'remove' | null>(null);
  const [removing, setRemoving] = useState<AttendanceRow | null>(null);
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const socketRef = useRef<Socket | null>(null);

  useEffect(() => {
    const socket = connectLive(realtimeUrl);
    socketRef.current = socket;

    socket.on('connect', () => {
      void (async () => {
        const result = await ask<{ok: boolean; attendance?: AttendanceUpdate}>(
          socket,
          EVENT.watch,
          {liveExamId: exam.id},
        );
        if (result.ok && result.attendance) setState(result.attendance);
      })();
    });

    socket.on(EVENT.attendance, (update: AttendanceUpdate) => setState(update));
    socket.on(EVENT.integrityEvent, (item: IntegrityFeedItem) => {
      // Newest first, and capped: an exam can produce hundreds and a teacher
      // only ever looks at the top of the list.
      setFeed((all) => [item, ...all].slice(0, 50));
    });

    return () => {
      socket.removeAllListeners();
      socket.close();
      socketRef.current = null;
    };
  }, [exam.id, realtimeUrl]);

  // The clock the teacher watches: offset from the server's own time.
  const offset = useRef(0);
  useEffect(() => {
    if (state?.serverNow) offset.current = Date.now() - new Date(state.serverNow).getTime();
  }, [state?.serverNow]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const send = useCallback(
    async (event: string, payload: Record<string, unknown>) => {
      const socket = socketRef.current;
      if (!socket) return {ok: false};
      setBusy(true);
      try {
        return await ask<{ok: boolean}>(socket, event, {liveExamId: exam.id, ...payload});
      } finally {
        setBusy(false);
      }
    },
    [exam.id],
  );

  if (!state) {
    return (
      <Stack gap={4} className={styles.page}>
        <Heading level={1}>{exam.title}</Heading>
        <Text color="secondary">{t('connecting')}</Text>
      </Stack>
    );
  }

  const isLobby = state.state === 'LOBBY' || state.state === 'SCHEDULED' || state.state === 'DRAFT';
  const isLive = state.state === 'LIVE' || state.state === 'PAUSED';
  const isEnded = state.state === 'ENDED';

  const secondsLeft = state.deadlineAt
    ? Math.max(
        0,
        Math.floor((new Date(state.deadlineAt).getTime() - (now - offset.current)) / 1000),
      )
    : null;
  const startsIn = Math.floor(
    (new Date(exam.scheduledAt).getTime() - (now - offset.current)) / 1000,
  );

  const kpis = isLobby
    ? [
        {label: t('kpi.allowed'), value: state.allowed},
        {label: t('kpi.present'), value: state.present, tone: 'success' as const},
        {label: t('kpi.absent'), value: state.absent},
        {label: t('kpi.notFullscreen'), value: state.notFullscreen, tone: 'warning' as const},
        {label: t('kpi.flags'), value: state.flags, tone: 'error' as const},
      ]
    : [
        {label: t('kpi.writing'), value: state.writing},
        {label: t('kpi.submitted'), value: state.submitted},
        {label: t('kpi.disconnected'), value: state.disconnected, tone: 'warning' as const},
        {label: t('kpi.autoSubmitted'), value: state.autoSubmitted, tone: 'error' as const},
        {label: t('kpi.flags'), value: state.flags, tone: 'error' as const},
      ];

  const rows = state.rows.filter((row) => {
    if (filter === 'present') return row.status !== 'ABSENT';
    if (filter === 'absent') return row.status === 'ABSENT';
    if (filter === 'attention') {
      return row.warnings > 0 || row.status === 'DISCONNECTED' || row.status === 'AUTO_SUBMITTED';
    }
    return true;
  });

  return (
    <Stack gap={4} className={styles.page}>
      <Stack gap={3} className={styles.controlHeader}>
        <HStack gap={4} vAlign="center" hAlign="between" wrap="wrap">
          <Stack gap={1}>
            <HStack gap={3} vAlign="center" wrap="wrap">
              <BackButton href="/f/live" label={back('liveExams')} />
              <Heading level={1}>{exam.title}</Heading>
              <Badge variant={stateVariant(state.state)} label={t(`state.${state.state}`)} />
            </HStack>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Text type="code" weight="semibold">
                {exam.code}
              </Text>
              <CopyButton label={t('copyCode')} text={exam.code} />
              <CopyButton label={t('copyLink')} text={joinUrl(exam.code)} />
            </HStack>
            <Text type="supporting" color="secondary">
              {t('meta', {
                batches: exam.batchNames.join(', ') || '—',
                marks: exam.totalMarks,
                minutes: exam.durationMin ?? 0,
                code: exam.code,
              })}
            </Text>
          </Stack>

          <HStack gap={2} vAlign="center" wrap="wrap">
            {secondsLeft !== null || isLobby ? (
              <Stack gap={0} className={styles.controlClock}>
                <Text type="supporting" color="secondary" weight="semibold">
                  {isLive ? t('timeLeft') : t('startsIn')}
                </Text>
                {/*
                 * The server renders this a second before the browser
                 * hydrates it, so the two never agree — which is exactly what
                 * suppressHydrationWarning is for. The alternative, rendering
                 * nothing until mount, leaves the one number a teacher is
                 * watching blank every time the page loads.
                 */}
                <span className={styles.controlClockValue} suppressHydrationWarning>
                  {formatClock(isLive ? (secondsLeft ?? 0) : Math.max(0, startsIn))}
                </span>
              </Stack>
            ) : null}

            {!isEnded ? (
              <Button
                variant="secondary"
                label={t('messageAll')}
                isDisabled={busy}
                onClick={() => setConfirming('message')}
              />
            ) : null}

            {isLive ? (
              <>
                <Button
                  variant="secondary"
                  label={t('extendAll')}
                  isDisabled={busy}
                  onClick={() => void send(EVENT.extend, {minutes: 5})}
                />
                {/* The power-cut button (spec §12.3): every clock in the
                    hall stops together and the time comes back on resume. */}
                <Button
                  variant="secondary"
                  label={state.state === 'PAUSED' ? t('resume') : t('pause')}
                  isDisabled={busy}
                  onClick={() =>
                    void send(state.state === 'PAUSED' ? EVENT.resume : EVENT.pause, {})
                  }
                />
                <Button
                  variant="destructive"
                  label={t('endExam')}
                  isDisabled={busy}
                  onClick={() => setConfirming('end')}
                />
              </>
            ) : null}

            {isLobby ? (
              <Button
                variant="primary"
                label={t('startFor', {count: state.present})}
                isDisabled={busy || state.present === 0}
                onClick={() => setConfirming('start')}
              />
            ) : null}
          </HStack>
        </HStack>
      </Stack>

      {isLobby ? (
        <Banner
          status="info"
          collapsible={false}
          title={t('lobbyNotice', {present: state.present, absent: state.absent})}
        />
      ) : null}

      {isEnded && reservedQuestions > 0 ? (
        <Card padding={5}>
          <Stack gap={3}>
            <Heading level={2}>{t('reservedTitle', {count: reservedQuestions})}</Heading>
            <Text color="secondary">{t('reservedBody')}</Text>
            <HStack gap={2} wrap="wrap">
              <Button
                variant="secondary"
                label={t('releaseQuestions')}
                isDisabled={busy}
                onClick={() => {
                  setBusy(true);
                  void fetch(`/api/live/${exam.id}/release`, {method: 'POST'})
                    .then(() => router.refresh())
                    .finally(() => setBusy(false));
                }}
              />
              <Text type="supporting" color="secondary">
                {t('keepReservedHint')}
              </Text>
            </HStack>
          </Stack>
        </Card>
      ) : null}

      <div className={styles.kpiGrid}>
        {kpis.map((kpi) => (
          <Card key={kpi.label} padding={4}>
            <Stack gap={0}>
              <Text type="supporting" color="secondary" weight="semibold">
                {kpi.label}
              </Text>
              <span
                className={styles.kpiValue}
                style={{color: kpi.value > 0 ? toneColour(kpi.tone) : undefined}}
              >
                {kpi.value}
              </span>
            </Stack>
          </Card>
        ))}
      </div>

      <div className={styles.controlBody}>
        <Card padding={0} className={styles.controlTable}>
          <Stack gap={0}>
            <HStack gap={2} vAlign="center" hAlign="between" wrap="wrap" padding={4}>
              <Heading level={2}>{isLobby ? t('attendance') : t('liveProgress')}</Heading>
              <HStack gap={1}>
                {(isLobby
                  ? (['all', 'present', 'absent'] as Filter[])
                  : (['all', 'attention'] as Filter[])
                ).map((value) => (
                  <Button
                    key={value}
                    size="sm"
                    variant={filter === value ? 'primary' : 'secondary'}
                    label={t(`filter.${value}`)}
                    onClick={() => setFilter(value)}
                  />
                ))}
              </HStack>
            </HStack>

            <div className={styles.tableScroll}>
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th>{t('col.student')}</th>
                    <th>{t('col.prn')}</th>
                    <th>{isLobby ? t('col.division') : t('col.progress')}</th>
                    <th>{isLobby ? t('col.joined') : t('col.lastSeen')}</th>
                    <th>{isLobby ? t('col.device') : t('col.warnings')}</th>
                    <th>{t('col.status')}</th>
                    {!isLobby ? <th /> : null}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <Row
                      key={row.userId}
                      row={row}
                      isLobby={isLobby}
                      busy={busy}
                      onExtend={() => void send(EVENT.extend, {minutes: 5, userId: row.userId})}
                      onForceSubmit={() => void send(EVENT.forceSubmit, {userId: row.userId})}
                      onRemove={() => {
                        setRemoving(row);
                        setMessage('');
                        setConfirming('remove');
                      }}
                    />
                  ))}
                </tbody>
              </table>
            </div>
          </Stack>
        </Card>

        <Stack gap={4} className={styles.controlAside}>
          <Card padding={4}>
            <Stack gap={2}>
              <Heading level={2}>{t('settingsTitle')}</Heading>
              <Detail label={t('paper')} value={exam.paperTitle} />
              <Detail label={t('stream')} value={exam.streamName} />
              <Detail label={t('link')} value={`/join/${exam.code}`} />
              <Detail
                label={t('duration')}
                value={exam.durationMin ? t('minutes', {minutes: exam.durationMin}) : '—'}
              />
            </Stack>
          </Card>

          <Card padding={4}>
            <Stack gap={2}>
              <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                <Heading level={2}>{t('integrityFeed')}</Heading>
                {/* Integrity flags left the sidebar (D-129); this exam's are here. */}
                <Button
                  as={Link}
                  href={`/f/flags?exam=${exam.id}`}
                  variant="ghost"
                  size="sm"
                  label={t('allFlags')}
                />
              </HStack>
              {feed.length === 0 ? (
                <Text color="secondary" type="supporting">
                  {t('noFlags')}
                </Text>
              ) : (
                feed.map((item, index) => (
                  <HStack key={`${item.userId}-${item.at}-${index}`} gap={2} vAlign="start">
                    <span
                      className={styles.feedDot}
                      style={{
                        background: item.countsAsWarning
                          ? 'var(--color-warning)'
                          : 'var(--color-border-emphasized)',
                      }}
                      aria-hidden="true"
                    />
                    <Stack gap={0}>
                      <Text type="supporting">
                        <b>{item.name}</b> {t(`event.${item.type}`)}
                      </Text>
                      <Text type="supporting" color="secondary">
                        {new Date(item.at).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                        {item.countsAsWarning ? ` · ${t('warningCount', {n: item.warnings})}` : ''}
                      </Text>
                    </Stack>
                  </HStack>
                ))
              )}
            </Stack>
          </Card>

          {isEnded ? (
            <Card padding={4}>
              <Stack gap={2}>
                <Heading level={2}>{t('exportTitle')}</Heading>
                <HStack gap={2} wrap="wrap">
                  <Button
                    as={Link}
                    href={`/api/live/${exam.id}/export.xlsx`}
                    variant="secondary"
                    size="sm"
                    label={t('exportExcel')}
                  />
                  <Button
                    as={Link}
                    href={`/api/live/${exam.id}/export.pdf`}
                    variant="secondary"
                    size="sm"
                    label={t('exportPdf')}
                  />
                </HStack>
              </Stack>
            </Card>
          ) : null}
        </Stack>
      </div>

      {confirming ? (
        <Dialog
          isOpen
          onOpenChange={(open: boolean) => {
            if (!open) setConfirming(null);
          }}
          width={520}
          purpose="form"
        >
          <DialogHeader
            title={t(
              confirming === 'start'
                ? 'confirmStartTitle'
                : confirming === 'end'
                  ? 'confirmEndTitle'
                  : confirming === 'remove'
                    ? 'removeTitle'
                    : 'messageTitle',
            )}
            onOpenChange={() => setConfirming(null)}
          />
          <Stack gap={4} padding={5}>
            {confirming === 'message' || confirming === 'remove' ? (
              <>
                <Text color="secondary">
                  {confirming === 'remove'
                    ? t('removeBody', {name: removing?.name ?? '', prn: removing?.prn ?? ''})
                    : t('messageBody')}
                </Text>
                <TextInput
                  label={t(confirming === 'remove' ? 'removeLabel' : 'messageLabel')}
                  value={message}
                  onChange={(value: string) => setMessage(value)}
                  placeholder={t(
                    confirming === 'remove' ? 'removePlaceholder' : 'messagePlaceholder',
                  )}
                  width="100%"
                />
              </>
            ) : (
              <Text color="secondary">
                {confirming === 'start'
                  ? t('confirmStartBody', {present: state.present, absent: state.absent})
                  : t('confirmEndBody', {writing: state.writing})}
              </Text>
            )}

            <HStack gap={2} hAlign="end" wrap="wrap">
              <Button variant="secondary" label={t('cancel')} onClick={() => setConfirming(null)} />
              <Button
                variant={
                  confirming === 'end' || confirming === 'remove' ? 'destructive' : 'primary'
                }
                label={t(
                  confirming === 'start'
                    ? 'confirmStart'
                    : confirming === 'end'
                      ? 'confirmEnd'
                      : confirming === 'remove'
                        ? 'confirmRemove'
                        : 'sendMessage',
                )}
                // A reason is required for both: one is the message itself,
                // the other goes on the audit record and is the only account
                // of why a student's paper was taken away (spec §15).
                isDisabled={
                  busy ||
                  ((confirming === 'message' || confirming === 'remove') &&
                    message.trim().length === 0)
                }
                onClick={() => {
                  if (confirming === 'message') {
                    void send(EVENT.message, {text: message.trim()});
                  } else if (confirming === 'remove' && removing) {
                    void send(EVENT.remove, {userId: removing.userId, reason: message.trim()});
                  } else {
                    void send(confirming === 'start' ? EVENT.start : EVENT.end, {});
                  }
                  setMessage('');
                  setRemoving(null);
                  setConfirming(null);
                }}
              />
            </HStack>
          </Stack>
        </Dialog>
      ) : null}
    </Stack>
  );
}

function Row({
  row,
  isLobby,
  busy,
  onExtend,
  onForceSubmit,
  onRemove,
}: {
  row: AttendanceRow;
  isLobby: boolean;
  busy: boolean;
  onExtend: () => void;
  onForceSubmit: () => void;
  onRemove: () => void;
}) {
  const t = useTranslations('control');
  // A student who never joined has no progress, no last-seen time and no
  // warnings. Zeroes in those cells read like someone sitting there having
  // answered nothing, which is a different problem from an empty chair.
  const absent = row.status === 'ABSENT';

  return (
    <tr>
      <td className={styles.strong}>{row.name}</td>
      <td className={styles.mono}>{row.prn}</td>
      <td>
        {isLobby
          ? row.division
          : absent
            ? '—'
            : t('answeredOf', {answered: row.answered, total: row.total})}
      </td>
      <td className={styles.muted}>
        {isLobby
          ? row.joinedAt
            ? new Date(row.joinedAt).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})
            : '—'
          : row.lastSeenAt && !absent
            ? new Date(row.lastSeenAt).toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'})
            : '—'}
      </td>
      <td>
        {isLobby
          ? (row.device ?? '—')
          : absent
            ? '—'
            : row.warnings > 0
              ? t('warnings', {count: row.warnings})
              : '0'}
      </td>
      <td>
        <Badge
          variant={rowVariant(row)}
          label={
            row.status === 'ABSENT'
              ? t('status.ABSENT')
              : !row.fullscreen && isLobby
                ? t('status.NOT_FULLSCREEN')
                : t(`status.${row.status}`)
          }
        />
      </td>
      {!isLobby ? (
        <td>
          <HStack gap={1}>
            <Button
              variant="ghost"
              size="sm"
              label={t('extend')}
              isDisabled={busy || row.status !== 'WRITING'}
              onClick={onExtend}
            />
            <Button
              variant="ghost"
              size="sm"
              label={t('submitNow')}
              isDisabled={busy || row.status !== 'WRITING'}
              onClick={onForceSubmit}
            />
            <Button
              variant="ghost"
              size="sm"
              label={t('remove')}
              isDisabled={busy || absent}
              onClick={onRemove}
            />
          </HStack>
        </td>
      ) : null}
    </tr>
  );
}

function Detail({label, value}: {label: string; value: string}) {
  return (
    <HStack gap={3} hAlign="between" className={styles.detailRow}>
      <Text type="supporting" color="secondary">
        {label}
      </Text>
      <Text type="supporting" weight="semibold">
        {value}
      </Text>
    </HStack>
  );
}

function stateVariant(state: AttendanceUpdate['state']) {
  if (state === 'LIVE') return 'error' as const;
  if (state === 'ENDED') return 'success' as const;
  if (state === 'PAUSED') return 'warning' as const;
  if (state === 'LOBBY') return 'warning' as const;
  return 'info' as const;
}

function rowVariant(row: AttendanceRow) {
  if (row.status === 'ABSENT') return 'neutral' as const;
  if (row.status === 'AUTO_SUBMITTED' || row.status === 'REMOVED') return 'error' as const;
  if (row.status === 'DISCONNECTED' || row.warnings > 0) return 'warning' as const;
  if (row.status === 'SUBMITTED') return 'info' as const;
  return 'success' as const;
}

function toneColour(tone?: 'success' | 'warning' | 'error'): string | undefined {
  if (tone === 'success') return 'var(--color-text-success)';
  if (tone === 'warning') return 'var(--color-text-warning)';
  if (tone === 'error') return 'var(--color-text-error)';
  return undefined;
}

/** The shareable link (v2 §5): `https://<app>/join/abc-defg-hij`. */
function joinUrl(code: string): string {
  return typeof window === 'undefined' ? `/join/${code}` : `${window.location.origin}/join/${code}`;
}

function CopyButton({label, text}: {label: string; text: string}) {
  const t = useTranslations('control');
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant="secondary"
      size="sm"
      label={copied ? t('copied') : label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        } catch {
          // A browser without clipboard access still shows the code itself.
        }
      }}
    />
  );
}
