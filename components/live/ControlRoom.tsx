'use client';

import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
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
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {StatusDot} from '@astryxdesign/core/StatusDot';
import {
  Table,
  type TableColumn,
  type TableSortState,
  useTableSortable,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {Check, CircleDot, Copy, TriangleAlert} from 'lucide-react';
import {useClipboard} from '@astryxdesign/core/hooks';
import {liveStateChangedAction, releaseQuestionsAction} from '@/app/f/live/actions';
import {formatClock} from '@/components/exam/layout';
import {BackLink} from '@/components/layout/BackLink';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import {StatTile} from '@/components/layout/StatTile';
import {ask, connectLive} from '@/lib/live/client';
import {type RoomFilter, type RoomSortKey, clockView, visibleRows} from '@/lib/live/control-room';
import {
  EVENT,
  type AttendanceRow,
  type AttendanceUpdate,
  type FacultyAck,
  type FacultyRefusal,
  type IntegrityFeedItem,
  type WatchAck,
} from '@/lib/live/protocol';
import {LIVE_STATE_TONE, PARTICIPANT_TONE} from '@/lib/ui/status-tone';
import {type ControlRoomReport, IntegritySummary, ResultsTable} from './ControlRoomResults';
import {QuestionAnalysisReport} from './QuestionAnalysis';
import roomStyles from './ControlRoom.module.css';
import type {ReportState} from '@/lib/live/exam-report';
import styles from './Live.module.css';

export type {ControlRoomReport} from './ControlRoomResults';

/**
 * The live-exam control room (design/FacultyLiveExam.dc.html, spec §12.3),
 * on the Astryx dashboard template (D-137): the clock and the actions in the
 * frame's header, five numbers, then the table beside this exam's details and
 * its integrity feed.
 *
 * One screen a teacher watches for two and a half hours with a hall waiting,
 * so it answers the questions they actually ask, in the order they ask them:
 * who is here, can I start, who is in trouble, and is anybody stuck — and it
 * never leaves them guessing whether a button did anything. Every action is
 * confirmed first, shows that it is working, and ends in a toast or in the
 * reason it failed; the connection to the exam server is always on show, and
 * a warning says so when the numbers have stopped moving.
 *
 * Every number comes from the server's own `attendance:update`, rebuilt from
 * the database on each broadcast. Nothing is counted in this component — a
 * teacher who reloads mid-exam must see the same figures as the one who did
 * not, and the two of them may be on different realtime instances.
 */

type DialogState =
  | {kind: 'start' | 'end' | 'message' | 'pause' | 'resume' | 'release'}
  | {kind: 'extend'; row: AttendanceRow | null}
  | {kind: 'forceSubmit' | 'remove'; row: AttendanceRow};

type Connection = 'connecting' | 'connected' | 'reconnecting';

/** Start and End open or close a whole hall's papers before they answer. */
const LONG_ACTION_MS = 45_000;
/** A connection gap shorter than this is a blip, not worth a banner. */
const QUIET_GAP_MS = 3_000;

const MINUTE_CHOICES = ['5', '10', '15', 'custom'] as const;

/** The table's row: the attendance row, as a type the Table accepts. */
type RoomRow = {[K in keyof AttendanceRow]: AttendanceRow[K]};

export function ControlRoom({
  exam,
  realtimeUrl,
  initial,
  initialFeed,
  reservedQuestions,
  report,
  reportState = 'notEnded',
}: {
  /** Whether the exam's PDF report can be made yet (D-173). */
  reportState?: ReportState;
  exam: {
    id: string;
    code: string;
    title: string;
    paperTitle: string;
    streamName: string;
    totalMarks: number;
    /** What Q1–Q6 are worth on this paper. */
    autoMarks: number;
    durationMin: number | null;
    batchNames: string[];
    scheduledAt: string;
    warningLimit: number;
  };
  realtimeUrl: string;
  initial: AttendanceUpdate | null;
  initialFeed: IntegrityFeedItem[];
  reservedQuestions: number;
  /** Read by the page once the exam has ended. */
  report: ControlRoomReport | null;
}) {
  const t = useTranslations('control');
  const back = useTranslations('back');
  const format = useFormatter();
  const router = useRouter();
  const showToast = useToast();

  const [state, setState] = useState<AttendanceUpdate | null>(initial);
  const [feed, setFeed] = useState<IntegrityFeedItem[]>(initialFeed);
  const [connection, setConnection] = useState<Connection>('connecting');
  const [offlineSince, setOfflineSince] = useState<number>(() => Date.now());
  const [refused, setRefused] = useState<FacultyRefusal | 'unauthenticated' | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(initial?.serverNow ?? null);

  const [filter, setFilter] = useState<RoomFilter>('all');
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<TableSortState>([]);

  const [dialog, setDialog] = useState<DialogState | null>(null);
  const [text, setText] = useState('');
  const [minutesChoice, setMinutesChoice] = useState<(typeof MINUTE_CHOICES)[number]>('5');
  const [customMinutes, setCustomMinutes] = useState<number>(20);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);

  const [now, setNow] = useState(() => Date.now());
  const socketRef = useRef<Socket | null>(null);
  // The clock the teacher watches: offset from the server's own time.
  const offset = useRef(0);

  const takeUpdate = useCallback((update: AttendanceUpdate) => {
    offset.current = Date.now() - new Date(update.serverNow).getTime();
    setState(update);
    setUpdatedAt(update.serverNow);
  }, []);

  useEffect(() => {
    const socket = connectLive(realtimeUrl);
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnection('connected');
      void (async () => {
        const result = await ask<WatchAck>(socket, EVENT.watch, {liveExamId: exam.id});
        if (result.ok) {
          setRefused(null);
          if (result.attendance) takeUpdate(result.attendance);
          // The feed from the record, so a reconnect has no gap (D-64).
          if (result.feed) setFeed(result.feed);
        } else if (result.reason !== 'timeout') {
          setRefused(result.reason ?? 'server-error');
        }
      })();
    });
    socket.on('disconnect', () => {
      setConnection('reconnecting');
      setOfflineSince(Date.now());
    });
    socket.on('connect_error', (error: Error) => {
      if (error.message === 'unauthenticated') setRefused('unauthenticated');
    });

    socket.on(EVENT.attendance, takeUpdate);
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
  }, [exam.id, realtimeUrl, takeUpdate]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const phase = state?.state ?? 'SCHEDULED';
  const isLobby = phase === 'LOBBY' || phase === 'SCHEDULED' || phase === 'DRAFT';
  const isLive = phase === 'LIVE' || phase === 'PAUSED';
  const isPaused = phase === 'PAUSED';
  const isEnded = phase === 'ENDED';

  // Somebody else started it, or our Start timed out but happened: the
  // confirmation has nothing left to confirm.
  useEffect(() => {
    if (isLive && dialog?.kind === 'start' && !busy) {
      setDialog(null);
      showToast({body: t('toast.startedElsewhere')});
    }
  }, [isLive, dialog, busy, showToast, t]);

  // Ended while this page was open: fetch the results to show them here.
  useEffect(() => {
    if (isEnded && !report) router.refresh();
  }, [isEnded, report, router]);

  const connected = connection === 'connected';
  const showOffline = !connected && now - offlineSince > QUIET_GAP_MS;

  /** Sends a request and reports the outcome: a toast, or the reason in the dialog. */
  const act = async (
    event: string,
    payload: Record<string, unknown>,
    onOk: (ack: FacultyAck) => void,
    timeoutMs?: number,
  ) => {
    const socket = socketRef.current;
    if (!socket || !socket.connected) {
      setDialogError(t('error.disconnected'));
      return;
    }
    setBusy(true);
    setDialogError(null);
    try {
      const ack = await ask<FacultyAck>(
        socket,
        event,
        {liveExamId: exam.id, ...payload},
        timeoutMs,
      );
      if (ack.ok) {
        setDialog(null);
        setText('');
        onOk(ack);
      } else {
        const reason = ack.reason ?? 'server-error';
        setDialogError(t.has(`error.${reason}`) ? t(`error.${reason}`) : t('error.server-error'));
      }
    } finally {
      setBusy(false);
    }
  };

  /** The sidebar's live/lobby badge lives in the web process: tell it. */
  const stateChanged = () => {
    void liveStateChangedAction(exam.id).then(() => router.refresh());
  };

  const open = (next: DialogState) => {
    setText('');
    setDialogError(null);
    setMinutesChoice('5');
    setDialog(next);
  };

  const clockTime = (iso: string) =>
    format.dateTime(new Date(iso), {hour: '2-digit', minute: '2-digit'});

  const extendMinutes = minutesChoice === 'custom' ? customMinutes : Number(minutesChoice);

  const confirm = () => {
    if (!dialog) return;
    switch (dialog.kind) {
      case 'start':
        return void act(
          EVENT.start,
          {},
          (ack) => {
            showToast({body: t('toast.started', {count: ack.started ?? 0})});
            stateChanged();
          },
          LONG_ACTION_MS,
        );
      case 'end':
        return void act(
          EVENT.end,
          {},
          (ack) => {
            showToast({body: t('toast.ended', {count: ack.submitted ?? 0})});
            stateChanged();
          },
          LONG_ACTION_MS,
        );
      case 'message':
        return void act(EVENT.message, {text: text.trim()}, () =>
          showToast({body: t('toast.messageSent')}),
        );
      case 'pause':
        return void act(EVENT.pause, {}, () => {
          showToast({body: t('toast.paused')});
          stateChanged();
        });
      case 'resume':
        return void act(EVENT.resume, {}, () => {
          showToast({body: t('toast.resumed')});
          stateChanged();
        });
      case 'extend': {
        const row = dialog.row;
        return void act(
          EVENT.extend,
          {minutes: extendMinutes, ...(row ? {userId: row.userId} : {})},
          (ack) =>
            showToast({
              body: row
                ? t('toast.extendedOne', {minutes: extendMinutes, name: row.name})
                : t('toast.extendedAll', {
                    minutes: extendMinutes,
                    time: ack.deadlineAt ? clockTime(ack.deadlineAt) : '—',
                  }),
            }),
        );
      }
      case 'forceSubmit':
        return void act(EVENT.forceSubmit, {userId: dialog.row.userId, reason: text.trim()}, () =>
          showToast({body: t('toast.forceSubmitted', {name: dialog.row.name})}),
        );
      case 'remove':
        return void act(EVENT.remove, {userId: dialog.row.userId, reason: text.trim()}, () =>
          showToast({body: t('toast.removed', {name: dialog.row.name})}),
        );
      case 'release':
        setBusy(true);
        setDialogError(null);
        void releaseQuestionsAction(exam.id)
          .then((result) => {
            if (!result.ok) {
              setDialogError(t(`error.release-${result.reason}`));
              return;
            }
            setDialog(null);
            showToast({body: t('toast.released', {count: result.released})});
            router.refresh();
          })
          .catch(() => setDialogError(t('error.server-error')))
          .finally(() => setBusy(false));
        return;
    }
  };

  // --- The table -------------------------------------------------------------
  const sortPlugin = useTableSortable<RoomRow>({sort, onSortChange: setSort});
  const filters: RoomFilter[] = isLobby ? ['all', 'present', 'absent'] : ['all', 'attention'];
  // A filter from the other phase (Absent, once the exam is live) reads as All.
  const shownFilter = filters.includes(filter) ? filter : 'all';

  const rows = useMemo(
    () =>
      visibleRows(state?.rows ?? [], {
        filter: shownFilter,
        query,
        sort: sort[0] ? {key: sort[0].sortKey as RoomSortKey, direction: sort[0].direction} : null,
      }) as RoomRow[],
    [state?.rows, shownFilter, query, sort],
  );

  const columns = useRoomColumns({
    isLobby,
    examId: exam.id,
    disabled: busy || !connected || isEnded,
    onExtend: (row) => open({kind: 'extend', row}),
    onForceSubmit: (row) => open({kind: 'forceSubmit', row}),
    onRemove: (row) => open({kind: 'remove', row}),
  });

  const backLink = <BackLink href="/f/live" label={back('liveExams')} />;

  if (!state) {
    return (
      <PageFrame width="wide" before={backLink} title={exam.title}>
        <Text color="secondary">{t('connecting')}</Text>
      </PageFrame>
    );
  }

  const clock = clockView({
    state: state.state,
    deadlineAt: state.deadlineAt,
    scheduledAt: exam.scheduledAt,
    now: now - offset.current,
  });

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

  const needsText =
    dialog?.kind === 'message' || dialog?.kind === 'remove' || dialog?.kind === 'forceSubmit';
  const minutesValid =
    Number.isInteger(extendMinutes) && extendMinutes >= 1 && extendMinutes <= 120;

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
      meta={
        <HStack gap={3} vAlign="center" wrap="wrap">
          <Badge variant={LIVE_STATE_TONE[state.state]} label={t(`state.${state.state}`)} />
          {isEnded ? null : (
            <HStack gap={1} vAlign="center">
              <StatusDot
                variant={connected ? 'success' : 'warning'}
                isPulsing={!connected}
                label={t(`connection.${connection}`)}
              />
              <Text type="supporting" color="secondary">
                {t(`connection.${connection}`)}
              </Text>
            </HStack>
          )}
        </HStack>
      }
      actions={
        <>
          {clock ? (
            <VStack gap={0} hAlign="end">
              <Text type="supporting" color="secondary" weight="semibold">
                {clock.kind === 'timeLeft' || clock.kind === 'paused'
                  ? t('timeLeft')
                  : clock.kind === 'startsIn'
                    ? t('startsIn')
                    : t('scheduledPassed')}
              </Text>
              {clock.kind === 'scheduledPassed' ? (
                <Text type="large" weight="semibold">
                  {t('startWhenReady')}
                </Text>
              ) : clock.kind === 'paused' ? (
                <Text type="large" weight="semibold">
                  {t('clockStopped')}
                </Text>
              ) : (
                <Text type="display-3" hasTabularNumbers>
                  {/*
                   * The server renders this a second before the browser
                   * hydrates it, so the two never agree — which is exactly
                   * what suppressHydrationWarning is for. The alternative,
                   * rendering nothing until mount, leaves the one number a
                   * teacher is watching blank every time the page loads.
                   */}
                  <span
                    suppressHydrationWarning
                    className={
                      clock.kind === 'timeLeft' && clock.urgent ? roomStyles.clockUrgent : undefined
                    }
                  >
                    {formatClock(clock.seconds)}
                  </span>
                </Text>
              )}
            </VStack>
          ) : null}

          {!isEnded ? (
            <Button
              variant="secondary"
              label={t('messageAll')}
              isDisabled={busy || !connected}
              onClick={() => open({kind: 'message'})}
            />
          ) : null}

          {isLive ? (
            <>
              <Button
                variant="secondary"
                label={t('extendAll')}
                isDisabled={busy || !connected}
                onClick={() => open({kind: 'extend', row: null})}
              />
              {/* The power-cut button (spec §12.3): every clock in the
                  hall stops together and the time comes back on resume.
                  While paused, Resume is in the banner below. */}
              {!isPaused ? (
                <Button
                  variant="secondary"
                  label={t('pause')}
                  isDisabled={busy || !connected}
                  onClick={() => open({kind: 'pause'})}
                />
              ) : null}
              <Button
                variant="destructive"
                label={t('endExam')}
                isDisabled={busy || !connected}
                onClick={() => open({kind: 'end'})}
              />
            </>
          ) : null}

          {isLobby ? (
            <Button
              variant="primary"
              label={t('startFor', {count: state.present})}
              isDisabled={busy || !connected || state.present === 0}
              onClick={() => open({kind: 'start'})}
            />
          ) : null}
        </>
      }
    >
      {refused ? (
        <Banner
          status="error"
          collapsible={false}
          title={t.has(`refused.${refused}`) ? t(`refused.${refused}`) : t('refused.server-error')}
          endContent={
            <Button
              variant="secondary"
              size="sm"
              label={t('reload')}
              onClick={() => window.location.reload()}
            />
          }
        />
      ) : null}

      {showOffline && !isEnded ? (
        <Banner
          status="warning"
          collapsible={false}
          title={
            updatedAt ? t('offlineTitle', {time: clockTime(updatedAt)}) : t('offlineTitleNever')
          }
          description={t('offlineBody')}
        />
      ) : null}

      {isPaused ? (
        <Banner
          status="warning"
          collapsible={false}
          title={t('pausedTitle')}
          description={t('pausedBody')}
          endContent={
            <Button
              variant="primary"
              size="sm"
              label={t('resume')}
              isDisabled={busy || !connected}
              onClick={() => open({kind: 'resume'})}
            />
          }
        />
      ) : null}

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
              onClick={() => open({kind: 'release'})}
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
          {isEnded && report ? (
            <ResultsTable
              examId={exam.id}
              totalMarks={exam.totalMarks}
              autoMarks={exam.autoMarks}
              report={report}
            />
          ) : (
            <PageSection
              title={isLobby ? t('attendance') : t('liveProgress')}
              actions={
                <SegmentedControl
                  label={t('filterLabel')}
                  size="sm"
                  value={shownFilter}
                  onChange={(value: string) => setFilter(value as RoomFilter)}
                >
                  {filters.map((value) => (
                    <SegmentedControlItem key={value} value={value} label={t(`filter.${value}`)} />
                  ))}
                </SegmentedControl>
              }
            >
              <TextInput
                label={t('searchLabel')}
                isLabelHidden
                type="search"
                startIcon="search"
                placeholder={t('searchPlaceholder')}
                value={query}
                onChange={(value: string) => setQuery(value)}
                hasClear
                width="100%"
              />
              <Card padding={2}>
                {/* Seven columns do not fit a narrow screen: they keep their
                    width and the table scrolls sideways inside the card. */}
                <VStack className={styles.tableScroll}>
                  <Table<RoomRow>
                    data={rows}
                    columns={columns}
                    idKey="userId"
                    density="compact"
                    dividers="rows"
                    hasHover
                    plugins={{sort: sortPlugin}}
                    emptyState={
                      <Text color="secondary">
                        {query.trim() ? t('noMatch', {query: query.trim()}) : t('noRows')}
                      </Text>
                    }
                  />
                </VStack>
              </Card>
            </PageSection>
          )}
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
                  <MetadataListItem label={t('warningLimit')}>
                    {t('warningLimitValue', {count: exam.warningLimit})}
                  </MetadataListItem>
                </MetadataList>
              </VStack>
            </Card>

            {isEnded && report ? (
              <IntegritySummary examId={exam.id} integrity={report.integrity} />
            ) : null}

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
                    {reportState === 'ready' ? (
                      <Button
                        href={`/api/live/${exam.id}/export.pdf`}
                        variant="primary"
                        size="sm"
                        label={t('exportPdf')}
                      />
                    ) : null}
                  </HStack>
                  {reportState === 'checking' ? (
                    <Text type="supporting" color="secondary">
                      {t('reportWaiting')}
                    </Text>
                  ) : null}
                </VStack>
              </Card>
            ) : null}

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
                            {clockTime(item.at)}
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
          </VStack>
        </StackItem>
      </HStack>

      {/* --- After the end: how each question went, at full width -------- */}
      {isEnded && report ? <QuestionAnalysisReport analysis={report.analysis} /> : null}

      {dialog ? (
        <Dialog
          isOpen
          onOpenChange={(isOpen: boolean) => {
            if (!isOpen && !busy) setDialog(null);
          }}
          width={520}
          purpose="form"
        >
          <DialogHeader
            title={dialogTitle(dialog, t, extendMinutes)}
            onOpenChange={() => {
              if (!busy) setDialog(null);
            }}
          />
          <VStack gap={4} padding={5}>
            <Text color="secondary">{dialogBody(dialog, t, state)}</Text>

            {dialog.kind === 'extend' ? (
              <VStack gap={3}>
                <SegmentedControl
                  label={t('extendMinutesLabel')}
                  value={minutesChoice}
                  onChange={(value: string) =>
                    setMinutesChoice(value as (typeof MINUTE_CHOICES)[number])
                  }
                >
                  {MINUTE_CHOICES.map((value) => (
                    <SegmentedControlItem
                      key={value}
                      value={value}
                      label={
                        value === 'custom' ? t('extendCustom') : t('minutes', {minutes: value})
                      }
                    />
                  ))}
                </SegmentedControl>
                {minutesChoice === 'custom' ? (
                  <NumberInput
                    label={t('extendCustomLabel')}
                    value={customMinutes}
                    onChange={(value: number) => setCustomMinutes(value)}
                    min={1}
                    max={120}
                    isIntegerOnly
                    units={t('minutesUnit')}
                    width={200}
                  />
                ) : null}
              </VStack>
            ) : null}

            {needsText ? (
              <TextInput
                label={t(
                  dialog.kind === 'message'
                    ? 'messageLabel'
                    : dialog.kind === 'forceSubmit'
                      ? 'forceSubmitLabel'
                      : 'removeLabel',
                )}
                value={text}
                onChange={(value: string) => setText(value)}
                placeholder={t(
                  dialog.kind === 'message'
                    ? 'messagePlaceholder'
                    : dialog.kind === 'forceSubmit'
                      ? 'forceSubmitPlaceholder'
                      : 'removePlaceholder',
                )}
                isRequired
                width="100%"
              />
            ) : null}

            {dialogError ? <Banner status="error" collapsible={false} title={dialogError} /> : null}

            <HStack gap={2} hAlign="end" wrap="wrap">
              <Button
                variant="secondary"
                label={t('cancel')}
                isDisabled={busy}
                onClick={() => setDialog(null)}
              />
              <Button
                variant={
                  dialog.kind === 'end' ||
                  dialog.kind === 'remove' ||
                  dialog.kind === 'forceSubmit' ||
                  dialog.kind === 'release'
                    ? 'destructive'
                    : 'primary'
                }
                label={confirmLabel(dialog, t, extendMinutes)}
                isLoading={busy}
                // A reason is required where it goes on the record (force
                // submit, remove — spec §15) and the message is the message.
                isDisabled={
                  (needsText && text.trim().length === 0) ||
                  (dialog.kind === 'extend' && !minutesValid)
                }
                onClick={confirm}
              />
            </HStack>
          </VStack>
        </Dialog>
      ) : null}
    </PageFrame>
  );
}

type Translate = (key: string, values?: Record<string, string | number>) => string;

function dialogTitle(dialog: DialogState, t: Translate, minutes: number): string {
  switch (dialog.kind) {
    case 'start':
      return t('confirmStartTitle');
    case 'end':
      return t('confirmEndTitle');
    case 'message':
      return t('messageTitle');
    case 'pause':
      return t('pauseTitle');
    case 'resume':
      return t('resumeTitle');
    case 'release':
      return t('releaseTitle');
    case 'extend':
      return dialog.row
        ? t('extendOneTitle', {name: dialog.row.name})
        : t('extendAllTitle', {minutes});
    case 'forceSubmit':
      return t('forceSubmitTitle', {name: dialog.row.name});
    case 'remove':
      return t('removeTitle');
  }
}

function dialogBody(dialog: DialogState, t: Translate, state: AttendanceUpdate): string {
  switch (dialog.kind) {
    case 'start':
      return t('confirmStartBody', {present: state.present, absent: state.absent});
    case 'end':
      return t('confirmEndBody', {writing: state.writing + state.disconnected});
    case 'message':
      return t('messageBody');
    case 'pause':
      return t('pauseBody');
    case 'resume':
      return t('resumeBody');
    case 'release':
      return t('releaseBody');
    case 'extend':
      return dialog.row
        ? t('extendOneBody', {prn: dialog.row.prn})
        : t('extendAllBody', {writing: state.writing + state.disconnected});
    case 'forceSubmit':
      return t('forceSubmitBody', {prn: dialog.row.prn});
    case 'remove':
      return t('removeBody', {name: dialog.row.name, prn: dialog.row.prn});
  }
}

function confirmLabel(dialog: DialogState, t: Translate, minutes: number): string {
  switch (dialog.kind) {
    case 'start':
      return t('confirmStart');
    case 'end':
      return t('confirmEnd');
    case 'message':
      return t('sendMessage');
    case 'pause':
      return t('confirmPause');
    case 'resume':
      return t('confirmResume');
    case 'release':
      return t('confirmRelease');
    case 'extend':
      return t('confirmExtend', {minutes});
    case 'forceSubmit':
      return t('confirmForceSubmit');
    case 'remove':
      return t('confirmRemove');
  }
}

/** A student with a paper still open: time can be added, it can be closed. */
function isWriting(row: AttendanceRow): boolean {
  return row.status === 'WRITING' || row.status === 'DISCONNECTED';
}

function useRoomColumns({
  isLobby,
  examId,
  disabled,
  onExtend,
  onForceSubmit,
  onRemove,
}: {
  isLobby: boolean;
  examId: string;
  disabled: boolean;
  onExtend: (row: AttendanceRow) => void;
  onForceSubmit: (row: AttendanceRow) => void;
  onRemove: (row: AttendanceRow) => void;
}): TableColumn<RoomRow>[] {
  const t = useTranslations('control');
  const format = useFormatter();
  // The app's locale and time zone, not the runtime's: the server and the
  // browser must print the same "10:31 am" or the row fails to hydrate.
  const clock = (iso: string) =>
    format.dateTime(new Date(iso), {hour: '2-digit', minute: '2-digit'});

  const status: TableColumn<RoomRow> = {
    key: 'status',
    header: t('col.status'),
    sortable: true,
    // Keyed by what it says, so a change of state fades the new badge in
    // (D-158); opacity only, no reflow with 350 rows.
    renderCell: (row) => (
      <span
        key={`${row.status}-${row.fullscreen}`}
        className="motion-fade"
        style={{display: 'inline-flex'}}
      >
        <Badge
          variant={
            row.status !== 'ABSENT' && !row.fullscreen && isLobby
              ? 'yellow'
              : PARTICIPANT_TONE[row.status]
          }
          label={
            row.status !== 'ABSENT' && !row.fullscreen && isLobby
              ? t('status.NOT_FULLSCREEN')
              : t(`status.${row.status}`)
          }
        />
      </span>
    ),
  };

  const student: TableColumn<RoomRow> = {
    key: 'name',
    header: t('col.student'),
    sortable: true,
    // A student who joins fades into the list (D-158).
    renderCell: (row) => (
      <span className="motion-fade">
        <Text weight="semibold">{row.name}</Text>
      </span>
    ),
  };
  const prn: TableColumn<RoomRow> = {
    key: 'prn',
    header: t('col.prn'),
    renderCell: (row) => <Text type="code">{row.prn}</Text>,
  };

  if (isLobby) {
    return [
      student,
      prn,
      {key: 'division', header: t('col.division')},
      {
        key: 'joinedAt',
        header: t('col.joined'),
        renderCell: (row) => (
          <Text color="secondary">{row.joinedAt ? clock(row.joinedAt) : '—'}</Text>
        ),
      },
      {key: 'device', header: t('col.device'), renderCell: (row) => row.device ?? '—'},
      status,
    ];
  }

  // A student who never joined has no progress, no last-seen time and no
  // warnings. Zeroes in those cells read like someone sitting there having
  // answered nothing, which is a different problem from an empty chair.
  return [
    student,
    prn,
    {
      key: 'progress',
      header: t('col.progress'),
      sortable: true,
      renderCell: (row) =>
        row.status === 'ABSENT' ? '—' : t('answeredOf', {answered: row.answered, total: row.total}),
    },
    {
      key: 'lastSeenAt',
      header: t('col.lastSeen'),
      renderCell: (row) => (
        <Text color="secondary">
          {row.lastSeenAt && row.status !== 'ABSENT' ? clock(row.lastSeenAt) : '—'}
        </Text>
      ),
    },
    {
      key: 'warnings',
      header: t('col.warnings'),
      sortable: true,
      // A new flag bumps the count and lights it once (D-158): keyed by the
      // count, so only a change replays it.
      renderCell: (row) =>
        row.status === 'ABSENT' ? (
          '—'
        ) : row.warnings > 0 ? (
          <span key={row.warnings} className="motion-flag">
            {t('warnings', {count: row.warnings})}
          </span>
        ) : (
          '0'
        ),
    },
    status,
    {
      key: 'actions',
      header: t('col.actions'),
      align: 'end',
      renderCell: (row) =>
        row.status === 'ABSENT' ? null : (
          <HStack gap={1} hAlign="end" vAlign="center">
            {/* One action in view — more time, the one a teacher reaches for
                when a PC hangs — and the rest in the menu. */}
            <Button
              variant="ghost"
              size="sm"
              label={t('extend')}
              isDisabled={disabled || !isWriting(row)}
              onClick={() => onExtend(row)}
            />
            <MoreMenu
              label={t('rowActions', {name: row.name})}
              size="sm"
              alignment="end"
              isDisabled={disabled}
              items={[
                ...(isWriting(row)
                  ? [{label: t('submitNow'), onClick: () => onForceSubmit(row)}]
                  : []),
                ...(row.status !== 'REMOVED'
                  ? [
                      {
                        label: t('remove'),
                        variant: 'destructive' as const,
                        onClick: () => onRemove(row),
                      },
                    ]
                  : []),
                {type: 'divider' as const},
                // New tabs: the control room keeps running behind them.
                {
                  label: t('viewFlags'),
                  // Scoped to this student (the flags page's ?student=, D-146).
                  href: `/f/flags?exam=${examId}&student=${row.userId}`,
                  target: '_blank',
                },
                {label: t('viewProfile'), href: `/f/students/${row.userId}`, target: '_blank'},
              ]}
            />
          </HStack>
        ),
    },
  ];
}

/** The shareable link (v2 §5): `https://<app>/join/abc-defg-hij`. */
function joinUrl(code: string): string {
  return typeof window === 'undefined' ? `/join/${code}` : `${window.location.origin}/join/${code}`;
}

/**
 * Copy on Astryx's useClipboard (D-155): the icon flips to a check and the
 * label to "Copied" for 1.5 s, and "Copied" is announced to screen readers.
 * A browser without clipboard access still shows the code itself.
 */
function CopyButton({label, text}: {label: string; text: string}) {
  const t = useTranslations('control');
  const {copy, isCopied} = useClipboard({announce: t('copied'), resetAfterMs: 1500});
  return (
    <Button
      variant="secondary"
      size="sm"
      icon={
        isCopied ? <Check size={16} aria-hidden="true" /> : <Copy size={16} aria-hidden="true" />
      }
      label={isCopied ? t('copied') : label}
      onClick={() => void copy(text)}
    />
  );
}
