'use client';

import {useMemo, useState, useTransition} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {BottomSheet} from '@astryxdesign/core/BottomSheet';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {ClickableCard} from '@astryxdesign/core/ClickableCard';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Drawer} from '@astryxdesign/core/Drawer';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {Selector} from '@astryxdesign/core/Selector';
import {Skeleton} from '@astryxdesign/core/Skeleton';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Table, pixel, proportional, useTableRowExpansion} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {Token} from '@astryxdesign/core/Token';
import {Tooltip} from '@astryxdesign/core/Tooltip';
import {ShieldCheck, SlidersHorizontal} from 'lucide-react';
import {BackLink} from '@/components/layout/BackLink';
import {PageFrame} from '@/components/layout/PageFrame';
import styles from './Flags.module.css';

/**
 * Integrity flags (spec §12.3), on every screen size (D-128).
 *
 * One row per student per paper — "who, in which exam, how often" — with
 * every event in that row's timeline, where each is reviewed with a note as
 * before. Three layouts from the same rows, switched by CSS so the first
 * paint is already the right one:
 *
 *  - 1024 px and up: a table with a sticky header — student, exam, counts by
 *    type, first and last flag, status, actions;
 *  - 768–1023 px: the same table with the times and the per-type breakdown
 *    folded into an expandable row, so the main columns never scroll;
 *  - below 768 px: a card per row, with full-width 44 px actions; tapping a
 *    card opens its timeline in a bottom sheet. Filters move into a sheet of
 *    their own, and the active ones show as removable chips.
 *
 * The title, back link and unreviewed count sit in the page frame's header
 * (D-137); the filters and the table scroll under it.
 *
 * The list opens on the flags still to review. Each row can be marked
 * reviewed in one go, with one note, from its menu (or its timeline); single
 * events are still reviewed one by one in the timeline. Every review says how
 * it went in a toast, and the sidebar's badge follows at once.
 */

export type FlagEventView = {
  id: string;
  day: string;
  time: string;
  typeKey: string;
  duration: string | null;
  countsAsWarning: boolean;
  reviewed: boolean;
  note: string | null;
};

export type FlagGroupView = {
  key: string;
  studentName: string;
  studentPrn: string;
  userId: string | null;
  exam: string;
  total: number;
  warnings: number;
  unreviewed: number;
  counts: {typeKey: string; count: number}[];
  first: string;
  last: string;
  events: FlagEventView[];
};

export interface FlagsView {
  groups: FlagGroupView[];
  total: number;
  shown: number;
  unreviewed: number;
  liveExams: {id: string; title: string}[];
  types: string[];
  filters: {
    /** "no" (the default: to review), "yes" or "all". */
    reviewed: 'yes' | 'no' | 'all';
    type: string;
    liveExamId: string;
    /** One student, from the control room's per-row link. */
    studentId: string;
    studentName: string;
    /** One student's one paper, from the student profile. */
    attemptId: string;
    attemptTitle: string;
  };
}

type Review = (id: string, note: string) => Promise<{ok: boolean}>;
type ReviewAll = (ids: string[], note: string) => Promise<{ok: boolean; count: number}>;

/** The warning limit's default (spec §11): at it, a paper is auto-submitted. */
const DANGER_WARNINGS = 3;

export function FlagsScreen({
  view,
  review,
  reviewAll,
}: {
  view: FlagsView;
  review: Review;
  reviewAll: ReviewAll;
}) {
  const t = useTranslations('flags');
  const back = useTranslations('back');
  const router = useRouter();
  const [isFiltering, startFiltering] = useTransition();
  const [search, setSearch] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [opened, setOpened] = useState<{key: string; asSheet: boolean} | null>(null);
  const [markingAll, setMarkingAll] = useState<FlagGroupView | null>(null);

  const setFilter = (key: string, value: string) => {
    const params = new URLSearchParams({
      // "To review" is the default, so it is not written out.
      reviewed: view.filters.reviewed === 'no' ? '' : view.filters.reviewed,
      type: view.filters.type,
      exam: view.filters.liveExamId,
      student: view.filters.studentId,
      attempt: view.filters.attemptId,
      [key]: key === 'reviewed' && value === 'no' ? '' : value,
    });
    for (const [name, entry] of [...params]) if (!entry) params.delete(name);
    startFiltering(() => {
      router.replace(`/f/flags${params.size > 0 ? `?${params}` : ''}`, {scroll: false});
    });
  };

  const groups = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return view.groups;
    return view.groups.filter((group) =>
      `${group.studentName} ${group.studentPrn} ${group.exam}`.toLowerCase().includes(term),
    );
  }, [view.groups, search]);

  const open = (key: string) =>
    setOpened({key, asSheet: window.matchMedia('(max-width: 767px)').matches});
  const openGroup = opened ? view.groups.find((group) => group.key === opened.key) : undefined;

  const examTitle = view.liveExams.find((exam) => exam.id === view.filters.liveExamId)?.title;
  // A filter with no selector of its own (student, one paper) shows as a chip
  // at every width, so it can be seen and removed.
  const scopeChips = [
    view.filters.studentId
      ? {key: 'student', label: t('studentChip', {name: view.filters.studentName || '—'})}
      : null,
    view.filters.attemptId
      ? {key: 'attempt', label: t('attemptChip', {title: view.filters.attemptTitle || '—'})}
      : null,
  ].filter((chip): chip is {key: string; label: string} => chip !== null);

  const active = [
    view.filters.reviewed !== 'no'
      ? {
          key: 'reviewed',
          label: view.filters.reviewed === 'all' ? t('allFlags') : t('onlyReviewed'),
        }
      : null,
    view.filters.liveExamId ? {key: 'exam', label: examTitle ?? t('filterExam')} : null,
    ...scopeChips,
    view.filters.type ? {key: 'type', label: t(`type.${view.filters.type}`)} : null,
    search.trim() ? {key: 'search', label: t('searchChip', {term: search.trim()})} : null,
  ].filter((chip): chip is {key: string; label: string} => chip !== null);

  const filterControls = (
    <>
      <Selector
        label={t('filterExam')}
        value={view.filters.liveExamId}
        onChange={(value: string) => setFilter('exam', value)}
        options={[
          {value: '', label: t('allExams')},
          ...view.liveExams.map((exam) => ({value: exam.id, label: exam.title})),
        ]}
      />
      <Selector
        label={t('filterType')}
        value={view.filters.type}
        onChange={(value: string) => setFilter('type', value)}
        options={[
          {value: '', label: t('allTypes')},
          ...view.types.map((type) => ({value: type, label: t(`type.${type}`)})),
        ]}
      />
      <Selector
        label={t('filterReviewed')}
        value={view.filters.reviewed}
        onChange={(value: string) => setFilter('reviewed', value)}
        options={[
          {value: 'no', label: t('onlyUnreviewed')},
          {value: 'yes', label: t('onlyReviewed')},
          {value: 'all', label: t('allFlags')},
        ]}
      />
      <TextInput
        label={t('search')}
        placeholder={t('searchPlaceholder')}
        value={search}
        onChange={setSearch}
      />
    </>
  );

  return (
    <PageFrame
      width="wide"
      before={
        view.filters.liveExamId ? (
          <BackLink href={`/f/live/${view.filters.liveExamId}`} label={back('liveExam')} />
        ) : (
          <BackLink href="/f" label={back('dashboard')} />
        )
      }
      title={t('title')}
      subtitle={t('subtitle')}
      meta={
        view.unreviewed > 0 ? (
          <Badge variant="red" label={t('unreviewed', {count: view.unreviewed})} />
        ) : undefined
      }
    >
      {/* Filters: a row from 768 px, a sheet below it. */}
      <div className={styles.filterRow} data-testid="flag-filters">
        {filterControls}
        {scopeChips.length > 0 ? (
          <HStack gap={1} wrap="wrap" vAlign="center" data-testid="scope-filters">
            {scopeChips.map((chip) => (
              <Token key={chip.key} label={chip.label} onRemove={() => setFilter(chip.key, '')} />
            ))}
          </HStack>
        ) : null}
      </div>
      <Stack gap={2} className={styles.filterSheetBar}>
        <Button
          variant="secondary"
          label={active.length > 0 ? t('filtersCount', {count: active.length}) : t('filters')}
          icon={<SlidersHorizontal size={16} aria-hidden="true" />}
          onClick={() => setFiltersOpen(true)}
        />
        {active.length > 0 ? (
          <HStack gap={1} wrap="wrap" data-testid="active-filters">
            {active.map((chip) => (
              <Token
                key={chip.key}
                label={chip.label}
                onRemove={() => (chip.key === 'search' ? setSearch('') : setFilter(chip.key, ''))}
              />
            ))}
          </HStack>
        ) : null}
      </Stack>
      <BottomSheet
        isOpen={filtersOpen}
        onOpenChange={setFiltersOpen}
        label={t('filters')}
        height="hug"
      >
        <Stack gap={3} className={styles.sheetBody}>
          <Heading level={2}>{t('filters')}</Heading>
          {filterControls}
          <Button variant="primary" label={t('done')} onClick={() => setFiltersOpen(false)} />
        </Stack>
      </BottomSheet>

      <section aria-busy={isFiltering || undefined} className={`${styles.results} motion-swap`}>
        {isFiltering ? (
          <Stack gap={2} data-testid="flags-loading" aria-busy="true">
            {[0, 1, 2, 3].map((index) => (
              <Skeleton key={index} height={56} index={index} />
            ))}
          </Stack>
        ) : groups.length === 0 ? (
          <EmptyState
            icon={<ShieldCheck size={32} aria-hidden="true" />}
            title={view.filters.liveExamId ? t('noneForExam') : t('noneTitle')}
            description={t('noneBody')}
          />
        ) : (
          <>
            <div className={styles.wide}>
              <WideTable groups={groups} onOpen={open} onMarkAll={setMarkingAll} />
            </div>
            <div className={styles.medium}>
              <MediumTable groups={groups} onOpen={open} onMarkAll={setMarkingAll} />
            </div>
            <Stack gap={3} className={styles.narrow} data-testid="flag-cards">
              {groups.map((group) => (
                <FlagCard
                  key={group.key}
                  group={group}
                  onOpen={() => open(group.key)}
                  onMarkAll={() => setMarkingAll(group)}
                />
              ))}
            </Stack>
          </>
        )}
      </section>

      <Text type="supporting" color="secondary">
        {t('showing', {shown: view.shown, total: view.total})}
      </Text>

      {openGroup && opened?.asSheet ? (
        <BottomSheet
          isOpen
          onOpenChange={(isOpen) => {
            if (!isOpen) setOpened(null);
          }}
          label={t('timelineFor', {name: openGroup.studentName})}
          height="tall"
        >
          <Timeline group={openGroup} review={review} onMarkAll={() => setMarkingAll(openGroup)} />
        </BottomSheet>
      ) : null}
      {openGroup && opened && !opened.asSheet ? (
        <Drawer
          isOpen
          onOpenChange={(isOpen) => {
            if (!isOpen) setOpened(null);
          }}
          label={t('timelineFor', {name: openGroup.studentName})}
          width={440}
        >
          <Timeline group={openGroup} review={review} onMarkAll={() => setMarkingAll(openGroup)} />
        </Drawer>
      ) : null}

      {markingAll ? (
        <MarkAllDialog
          group={markingAll}
          reviewAll={reviewAll}
          onClose={() => setMarkingAll(null)}
        />
      ) : null}
    </PageFrame>
  );
}

// ---------------------------------------------------------------------------
// The pieces every layout shares
// ---------------------------------------------------------------------------

function TotalBadge({group}: {group: FlagGroupView}) {
  const t = useTranslations('flags');
  return (
    <Badge
      variant={group.warnings >= DANGER_WARNINGS ? 'red' : 'yellow'}
      label={t('total', {count: group.total})}
    />
  );
}

function StatusBadge({group}: {group: FlagGroupView}) {
  const t = useTranslations('flags');
  return group.unreviewed === 0 ? (
    <Badge variant="green" label={t('reviewed')} />
  ) : (
    <Badge variant="yellow" label={t('toReview', {count: group.unreviewed})} />
  );
}

function TypeChips({group}: {group: FlagGroupView}) {
  const t = useTranslations('flags');
  return (
    <HStack gap={1} wrap="wrap">
      {group.counts.map((entry) => (
        <Token
          key={entry.typeKey}
          size="sm"
          label={t('typeCount', {type: t(`type.${entry.typeKey}`), count: entry.count})}
        />
      ))}
    </HStack>
  );
}

/** A long name clips to its column; the tooltip carries the whole of it. */
function Clipped({text}: {text: string}) {
  return (
    <Tooltip content={text}>
      <span className={styles.clip} tabIndex={0}>
        {text}
      </span>
    </Tooltip>
  );
}

function StudentCell({group}: {group: FlagGroupView}) {
  return (
    <Stack gap={0} className={styles.minZero}>
      {group.userId ? (
        <Link href={`/f/students/${group.userId}`} className={styles.studentLink}>
          <Clipped text={group.studentName} />
        </Link>
      ) : (
        <Clipped text={group.studentName} />
      )}
      <Text type="code" color="secondary">
        {group.studentPrn}
      </Text>
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// 1024 px and up
// ---------------------------------------------------------------------------

type TableProps = {
  groups: FlagGroupView[];
  onOpen: (key: string) => void;
  onMarkAll: (group: FlagGroupView) => void;
};

/** A row's other actions: mark every flag reviewed, open the student. */
function RowMenu({
  group,
  onMarkAll,
}: {
  group: FlagGroupView;
  onMarkAll: (group: FlagGroupView) => void;
}) {
  const t = useTranslations('flags');
  return (
    <MoreMenu
      label={t('rowActions', {name: group.studentName})}
      size="sm"
      alignment="end"
      items={[
        {
          label: t('markAll'),
          isDisabled: group.unreviewed === 0,
          onClick: () => onMarkAll(group),
        },
        ...(group.userId ? [{label: t('openStudent'), href: `/f/students/${group.userId}`}] : []),
      ]}
    />
  );
}

function WideTable({groups, onOpen, onMarkAll}: TableProps) {
  const t = useTranslations('flags');
  const columns = [
    {
      key: 'studentName',
      header: t('col.student'),
      width: proportional(1.1, {minWidth: 140}),
      renderCell: (group: FlagGroupView) => <StudentCell group={group} />,
    },
    {
      key: 'exam',
      header: t('col.exam'),
      width: proportional(1, {minWidth: 110}),
      renderCell: (group: FlagGroupView) => <Clipped text={group.exam} />,
    },
    {
      key: 'counts',
      header: t('col.flags'),
      width: proportional(1.4, {minWidth: 150}),
      renderCell: (group: FlagGroupView) => <TypeChips group={group} />,
    },
    {
      key: 'first',
      header: t('col.first'),
      width: pixel(124),
      renderCell: (group: FlagGroupView) => <Text className={styles.number}>{group.first}</Text>,
    },
    {
      key: 'last',
      header: t('col.last'),
      width: pixel(124),
      renderCell: (group: FlagGroupView) => <Text className={styles.number}>{group.last}</Text>,
    },
    {
      key: 'unreviewed',
      header: t('col.status'),
      width: pixel(118),
      renderCell: (group: FlagGroupView) => <StatusBadge group={group} />,
    },
    {
      key: 'actions',
      header: t('col.actions'),
      width: pixel(150),
      renderCell: (group: FlagGroupView) => (
        <HStack gap={1} vAlign="center">
          <Button
            size="sm"
            variant="secondary"
            label={t('timeline')}
            onClick={() => onOpen(group.key)}
          />
          <RowMenu group={group} onMarkAll={onMarkAll} />
        </HStack>
      ),
    },
  ];

  return (
    <Card padding={0}>
      <div className={styles.stickyScroll} data-testid="flags-table">
        <Table data={groups} columns={columns} idKey="key" density="compact" hasHover />
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// 768–1023 px
// ---------------------------------------------------------------------------

function MediumTable({groups, onOpen, onMarkAll}: TableProps) {
  const t = useTranslations('flags');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const expansion = useTableRowExpansion<FlagGroupView>({
    expandedKeys: expanded,
    onToggle: (key) =>
      setExpanded((previous) => {
        const next = new Set(previous);
        if (next.has(key)) next.delete(key);
        else next.add(key);
        return next;
      }),
    getRowKey: (group) => group.key,
    getRowLabel: (group) => group.studentName,
    renderExpanded: (group) => (
      <Stack gap={2}>
        <TypeChips group={group} />
        <Text type="supporting" color="secondary" className={styles.number}>
          {t('firstLast', {first: group.first, last: group.last})}
        </Text>
      </Stack>
    ),
  });

  const columns = [
    {
      key: 'studentName',
      header: t('col.student'),
      width: proportional(1.2, {minWidth: 130}),
      renderCell: (group: FlagGroupView) => <StudentCell group={group} />,
    },
    {
      key: 'exam',
      header: t('col.exam'),
      width: proportional(1, {minWidth: 100}),
      renderCell: (group: FlagGroupView) => <Clipped text={group.exam} />,
    },
    {
      key: 'total',
      header: t('col.total'),
      width: pixel(96),
      renderCell: (group: FlagGroupView) => <TotalBadge group={group} />,
    },
    {
      key: 'unreviewed',
      header: t('col.status'),
      width: pixel(112),
      renderCell: (group: FlagGroupView) => <StatusBadge group={group} />,
    },
    {
      key: 'actions',
      header: t('col.actions'),
      width: pixel(144),
      renderCell: (group: FlagGroupView) => (
        <HStack gap={1} vAlign="center">
          <Button
            size="sm"
            variant="secondary"
            label={t('timeline')}
            onClick={() => onOpen(group.key)}
          />
          <RowMenu group={group} onMarkAll={onMarkAll} />
        </HStack>
      ),
    },
  ];

  return (
    <Card padding={0}>
      <div className={styles.stickyScroll} data-testid="flags-table-medium">
        <Table
          data={groups}
          columns={columns}
          idKey="key"
          density="compact"
          plugins={{expansion}}
        />
      </div>
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Below 768 px
// ---------------------------------------------------------------------------

function FlagCard({
  group,
  onOpen,
  onMarkAll,
}: {
  group: FlagGroupView;
  onOpen: () => void;
  onMarkAll: () => void;
}) {
  const t = useTranslations('flags');
  return (
    <ClickableCard label={t('timelineFor', {name: group.studentName})} onClick={onOpen} padding={4}>
      <Stack gap={3} data-testid="flag-card">
        <HStack gap={2} hAlign="between" vAlign="start">
          <Stack gap={0} className={styles.minZero}>
            <Text weight="semibold" className={styles.clip}>
              {group.studentName}
            </Text>
            <Text type="code" color="secondary">
              {group.studentPrn}
            </Text>
          </Stack>
          <TotalBadge group={group} />
        </HStack>
        <Text color="secondary" className={styles.clip}>
          {group.exam}
        </Text>
        <TypeChips group={group} />
        <HStack>
          <StatusBadge group={group} />
        </HStack>
        <Stack gap={2} className={styles.cardActions}>
          <Button variant="primary" label={t('openTimeline')} onClick={onOpen} />
          {group.unreviewed > 0 ? (
            <Button variant="secondary" label={t('markAll')} onClick={onMarkAll} />
          ) : null}
          {group.userId ? (
            <Button
              as={Link}
              href={`/f/students/${group.userId}`}
              variant="secondary"
              label={t('openStudent')}
            />
          ) : null}
        </Stack>
      </Stack>
    </ClickableCard>
  );
}

// ---------------------------------------------------------------------------
// The timeline: every event, each reviewed with a note
// ---------------------------------------------------------------------------

function Timeline({
  group,
  review,
  onMarkAll,
}: {
  group: FlagGroupView;
  review: Review;
  onMarkAll: () => void;
}) {
  const t = useTranslations('flags');
  const router = useRouter();
  const showToast = useToast();
  const [editing, setEditing] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [pending, startTransition] = useTransition();

  return (
    <Stack gap={4} className={styles.timeline} data-testid="flag-timeline">
      <Stack gap={0}>
        <Heading level={2}>{group.studentName}</Heading>
        <Text color="secondary">
          {group.studentPrn} · {group.exam}
        </Text>
        <Text type="supporting" color="secondary">
          {t('zoneNote')}
        </Text>
      </Stack>
      {group.unreviewed > 0 ? (
        <HStack className={styles.touchRow}>
          <Button
            variant="secondary"
            label={t('markAllCount', {count: group.unreviewed})}
            onClick={onMarkAll}
          />
        </HStack>
      ) : null}
      <ol className={styles.events}>
        {[...group.events].reverse().map((event) => (
          <li key={event.id} className={styles.event}>
            <Stack gap={1}>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Text weight="semibold" className={styles.number}>
                  {event.time}
                </Text>
                <Text type="supporting" color="secondary">
                  {event.day}
                </Text>
                {event.countsAsWarning ? <Badge variant="red" label={t('warning')} /> : null}
                {event.reviewed ? <Badge variant="green" label={t('reviewed')} /> : null}
              </HStack>
              <Text>
                {t(`type.${event.typeKey}`)}
                {event.duration ? ` · ${event.duration}` : ''}
              </Text>
              {event.note ? <Text color="secondary">{event.note}</Text> : null}
              {editing === event.id ? (
                <Stack gap={2}>
                  <TextInput
                    label={t('noteLabel')}
                    value={note}
                    onChange={setNote}
                    placeholder={t('notePlaceholder')}
                  />
                  <HStack gap={2} className={styles.touchRow}>
                    <Button
                      variant="primary"
                      label={t('save')}
                      isLoading={pending}
                      isDisabled={pending}
                      onClick={() =>
                        startTransition(async () => {
                          let ok = false;
                          try {
                            ok = (await review(event.id, note)).ok;
                          } catch {
                            ok = false;
                          }
                          if (!ok) {
                            showToast({body: t('reviewFailed'), type: 'error'});
                            return;
                          }
                          showToast({body: t('reviewSaved')});
                          setEditing(null);
                          setNote('');
                          router.refresh();
                        })
                      }
                    />
                    <Button
                      variant="secondary"
                      label={t('cancel')}
                      onClick={() => setEditing(null)}
                    />
                  </HStack>
                </Stack>
              ) : (
                <HStack className={styles.touchRow}>
                  <Button
                    variant="secondary"
                    label={event.reviewed ? t('editNote') : t('markReviewed')}
                    onClick={() => {
                      setEditing(event.id);
                      setNote(event.note ?? '');
                    }}
                  />
                </HStack>
              )}
            </Stack>
          </li>
        ))}
      </ol>
    </Stack>
  );
}

// ---------------------------------------------------------------------------
// Mark every flag of one row reviewed, with one note
// ---------------------------------------------------------------------------

function MarkAllDialog({
  group,
  reviewAll,
  onClose,
}: {
  group: FlagGroupView;
  reviewAll: ReviewAll;
  onClose: () => void;
}) {
  const t = useTranslations('flags');
  const router = useRouter();
  const showToast = useToast();
  const [note, setNote] = useState('');
  const [pending, startTransition] = useTransition();
  const waiting = group.events.filter((event) => !event.reviewed).map((event) => event.id);

  return (
    <Dialog isOpen onOpenChange={(isOpen) => (isOpen ? undefined : onClose())} purpose="form">
      <Stack gap={4} padding={1}>
        <Heading level={3}>
          {t('markAllTitle', {count: waiting.length, name: group.studentName})}
        </Heading>
        <Text color="secondary">{group.exam}</Text>
        <TextInput
          label={t('noteLabel')}
          description={t('markAllNoteHint')}
          value={note}
          onChange={setNote}
          placeholder={t('notePlaceholder')}
          isOptional
          hasAutoFocus
        />
        <HStack gap={2} hAlign="end" className={styles.touchRow}>
          <Button variant="secondary" label={t('cancel')} onClick={onClose} />
          <Button
            variant="primary"
            label={t('markAll')}
            isLoading={pending}
            isDisabled={pending || waiting.length === 0}
            onClick={() =>
              startTransition(async () => {
                let result: {ok: boolean; count: number};
                try {
                  result = await reviewAll(waiting, note);
                } catch {
                  result = {ok: false, count: 0};
                }
                if (!result.ok) {
                  showToast({body: t('reviewFailed'), type: 'error'});
                  return;
                }
                showToast({body: t('markAllDone', {count: result.count})});
                onClose();
                router.refresh();
              })
            }
          />
        </HStack>
      </Stack>
    </Dialog>
  );
}
