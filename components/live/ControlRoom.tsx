'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import {useRouter} from 'next/navigation';
import {useFormatter, useTranslations} from 'next-intl';
import type {Socket} from 'socket.io-client';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {List, ListItem} from '@astryxdesign/core/List';
import {MetadataList, MetadataListItem} from '@astryxdesign/core/MetadataList';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {VisuallyHidden} from '@astryxdesign/core/VisuallyHidden';
import {CircleDot, TriangleAlert} from 'lucide-react';
import {formatClock} from '@/components/exam/layout';
import {BackLink} from '@/components/layout/BackLink';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {StatTile} from '@/components/layout/StatTile';
import {ask, connectLive} from '@/lib/live/client';
import {
  EVENT,
  type AttendanceRow,
  type AttendanceUpdate,
  type IntegrityFeedItem,
} from '@/lib/live/protocol';
import styles from './Live.module.css';

/**
 * The live-exam control room (design/FacultyLiveExam.dc.html, spec §12.3),
 * on the Astryx dashboard template (D-137): the clock and the actions in the
 * frame's header, five numbers, then the table beside this exam's details and
 * its integrity feed.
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
  const format = useFormatter();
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

  const backLink = <BackLink href="/f/live" label={back('liveExams')} />;

  if (!state) {
    return (
      <PageFrame width="wide" before={backLink} title={exam.title}>
        <Text color="secondary">{t('connecting')}</Text>
      </PageFrame>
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
        {label: t('kpi.present'), value: state.present},
        {label: t('kpi.absent'), value: state.absent},
        {label: t('kpi.notFullscreen'), value: state.notFullscreen},
        {label: t('kpi.flags'), value: state.flags},
      ]
    : [
        {label: t('kpi.writing'), value: state.writing},
        {label: t('kpi.submitted'), value: state.submitted},
        {label: t('kpi.disconnected'), value: state.disconnected},
        {label: t('kpi.autoSubmitted'), value: state.autoSubmitted},
        {label: t('kpi.flags'), value: state.flags},
      ];

  const filters: Filter[] = isLobby ? ['all', 'present', 'absent'] : ['all', 'attention'];
  // A filter from the other phase (Absent, once the exam is live) reads as All.
  const shownFilter = filters.includes(filter) ? filter : 'all';

  const rows = state.rows.filter((row) => {
    if (shownFilter === 'present') return row.status !== 'ABSENT';
    if (shownFilter === 'absent') return row.status === 'ABSENT';
    if (shownFilter === 'attention') {
      return row.warnings > 0 || row.status === 'DISCONNECTED' || row.status === 'AUTO_SUBMITTED';
    }
    return true;
  });

  return (
    <PageFrame
      width="wide"
      before={backLink}
      title={exam.title}
      subtitle={t('meta', {
        batches: exam.batchNames.join(', ') || '—',
        marks: exam.totalMarks,
        minutes: exam.durationMin ?? 0,
        code: exam.code,
      })}
      // The code and its copy buttons live in "This exam" below: a pinned
      // header this tall left a phone almost no room for the table.
      meta={<Badge variant={stateVariant(state.state)} label={t(`state.${state.state}`)} />}
      actions={
        <>
          {secondsLeft !== null || isLobby ? (
            <VStack gap={0} hAlign="end">
              <Text type="supporting" color="secondary" weight="semibold">
                {isLive ? t('timeLeft') : t('startsIn')}
              </Text>
              <Text type="display-3" hasTabularNumbers>
                {/*
                 * The server renders this a second before the browser
                 * hydrates it, so the two never agree — which is exactly what
                 * suppressHydrationWarning is for. The alternative, rendering
                 * nothing until mount, leaves the one number a teacher is
                 * watching blank every time the page loads.
                 */}
                <span suppressHydrationWarning>
                  {formatClock(isLive ? (secondsLeft ?? 0) : Math.max(0, startsIn))}
                </span>
              </Text>
            </VStack>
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
                onClick={() => void send(state.state === 'PAUSED' ? EVENT.resume : EVENT.pause, {})}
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
        </>
      }
    >
      {isLobby ? (
        <Banner
          status="info"
          collapsible={false}
          title={t('lobbyNotice', {present: state.present, absent: state.absent})}
        />
      ) : null}

      {isEnded && reservedQuestions > 0 ? (
        <Banner
          status="info"
          collapsible={false}
          title={t('reservedTitle', {count: reservedQuestions})}
          description={t('reservedBody')}
        >
          <HStack gap={3} vAlign="center" wrap="wrap" padding={4}>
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
        </Banner>
      ) : null}

      {/* --- The five numbers a teacher watches -------------------------- */}
      <Grid columns={{minWidth: 130, max: 5}} gap={4}>
        {kpis.map((kpi) => (
          <StatTile key={kpi.label} label={kpi.label} value={kpi.value} />
        ))}
      </Grid>

      {/* --- Who is here, then this exam's details and its flags --------- */}
      <HStack gap={6} wrap="wrap" vAlign="start">
        <StackItem className={styles.controlMain}>
          <PageSection
            title={isLobby ? t('attendance') : t('liveProgress')}
            actions={
              <SegmentedControl
                label={t('filterLabel')}
                size="sm"
                value={shownFilter}
                onChange={(value: string) => setFilter(value as Filter)}
              >
                {filters.map((value) => (
                  <SegmentedControlItem key={value} value={value} label={t(`filter.${value}`)} />
                ))}
              </SegmentedControl>
            }
          >
            <Card padding={2}>
              {/* Seven columns do not fit a narrow screen: they keep their
                  width and the table scrolls sideways inside the card. */}
              <VStack className={styles.tableScroll}>
                <Table density="compact" dividers="rows" hasHover>
                  <TableHeader>
                    <TableRow>
                      <TableHeaderCell>{t('col.student')}</TableHeaderCell>
                      <TableHeaderCell>{t('col.prn')}</TableHeaderCell>
                      <TableHeaderCell>
                        {isLobby ? t('col.division') : t('col.progress')}
                      </TableHeaderCell>
                      <TableHeaderCell>
                        {isLobby ? t('col.joined') : t('col.lastSeen')}
                      </TableHeaderCell>
                      <TableHeaderCell>
                        {isLobby ? t('col.device') : t('col.warnings')}
                      </TableHeaderCell>
                      <TableHeaderCell>{t('col.status')}</TableHeaderCell>
                      {!isLobby ? (
                        <TableHeaderCell>
                          <VisuallyHidden>{t('col.actions')}</VisuallyHidden>
                        </TableHeaderCell>
                      ) : null}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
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
                  </TableBody>
                </Table>
              </VStack>
            </Card>
          </PageSection>
        </StackItem>

        <StackItem className={styles.controlAside}>
          <VStack gap={4}>
            <Card padding={5}>
              <VStack gap={3}>
                <Heading level={3} accessibilityLevel={2}>
                  {t('settingsTitle')}
                </Heading>
                <MetadataList>
                  <MetadataListItem label={t('paper')}>{exam.paperTitle}</MetadataListItem>
                  <MetadataListItem label={t('stream')}>{exam.streamName}</MetadataListItem>
                  <MetadataListItem label={t('code')}>
                    <VStack gap={2} hAlign="start">
                      <Text type="code" weight="semibold">
                        {exam.code}
                      </Text>
                      <CopyButton label={t('copyCode')} text={exam.code} />
                    </VStack>
                  </MetadataListItem>
                  <MetadataListItem label={t('link')}>
                    <VStack gap={2} hAlign="start">
                      <Text type="code">{`/join/${exam.code}`}</Text>
                      <CopyButton label={t('copyLink')} text={joinUrl(exam.code)} />
                    </VStack>
                  </MetadataListItem>
                  <MetadataListItem label={t('duration')}>
                    {exam.durationMin ? t('minutes', {minutes: exam.durationMin}) : '—'}
                  </MetadataListItem>
                </MetadataList>
              </VStack>
            </Card>

            <Card padding={5}>
              <VStack gap={3}>
                <HStack gap={2} hAlign="between" vAlign="center" wrap="wrap">
                  <Heading level={3} accessibilityLevel={2}>
                    {t('integrityFeed')}
                  </Heading>
                  {/* Integrity flags left the sidebar (D-129); this exam's are here. */}
                  <Button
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
                  <List density="compact" hasDividers>
                    {feed.map((item, index) => (
                      <ListItem
                        key={`${item.userId}-${item.at}-${index}`}
                        align="first-line"
                        startContent={
                          item.countsAsWarning ? (
                            <TriangleAlert size={16} aria-hidden="true" />
                          ) : (
                            <CircleDot size={16} aria-hidden="true" />
                          )
                        }
                        label={
                          <Text type="supporting">
                            <Text type="supporting" weight="semibold">
                              {item.name}
                            </Text>{' '}
                            {t(`event.${item.type}`)}
                          </Text>
                        }
                        description={
                          <Text type="supporting" color="secondary">
                            {format.dateTime(new Date(item.at), {
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                            {item.countsAsWarning
                              ? ` · ${t('warningCount', {n: item.warnings})}`
                              : ''}
                          </Text>
                        }
                      />
                    ))}
                  </List>
                )}
              </VStack>
            </Card>

            {isEnded ? (
              <Card padding={5}>
                <VStack gap={3}>
                  <Heading level={3} accessibilityLevel={2}>
                    {t('exportTitle')}
                  </Heading>
                  <HStack gap={2} wrap="wrap">
                    <Button
                      href={`/api/live/${exam.id}/export.xlsx`}
                      variant="secondary"
                      size="sm"
                      label={t('exportExcel')}
                    />
                    <Button
                      href={`/api/live/${exam.id}/export.pdf`}
                      variant="secondary"
                      size="sm"
                      label={t('exportPdf')}
                    />
                  </HStack>
                </VStack>
              </Card>
            ) : null}
          </VStack>
        </StackItem>
      </HStack>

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
          <VStack gap={4} padding={5}>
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
          </VStack>
        </Dialog>
      ) : null}
    </PageFrame>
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
  const format = useFormatter();
  // A student who never joined has no progress, no last-seen time and no
  // warnings. Zeroes in those cells read like someone sitting there having
  // answered nothing, which is a different problem from an empty chair.
  const absent = row.status === 'ABSENT';
  // The app's locale and time zone, not the runtime's: the server and the
  // browser must print the same "10:31 am" or the row fails to hydrate.
  const clock = (iso: string) =>
    format.dateTime(new Date(iso), {hour: '2-digit', minute: '2-digit'});

  return (
    <TableRow>
      <TableCell>
        <Text weight="semibold">{row.name}</Text>
      </TableCell>
      <TableCell>
        <Text type="code">{row.prn}</Text>
      </TableCell>
      <TableCell>
        {isLobby
          ? row.division
          : absent
            ? '—'
            : t('answeredOf', {answered: row.answered, total: row.total})}
      </TableCell>
      <TableCell>
        <Text color="secondary">
          {isLobby
            ? row.joinedAt
              ? clock(row.joinedAt)
              : '—'
            : row.lastSeenAt && !absent
              ? clock(row.lastSeenAt)
              : '—'}
        </Text>
      </TableCell>
      <TableCell>
        {isLobby
          ? (row.device ?? '—')
          : absent
            ? '—'
            : row.warnings > 0
              ? t('warnings', {count: row.warnings})
              : '0'}
      </TableCell>
      <TableCell>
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
      </TableCell>
      {!isLobby ? (
        <TableCell>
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
        </TableCell>
      ) : null}
    </TableRow>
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
