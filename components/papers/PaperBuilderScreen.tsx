'use client';

import {useEffect, useMemo, useState, useTransition} from 'react';
import Link from 'next/link';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {HStack, Stack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
  pixel,
  proportional,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {FileText} from 'lucide-react';
import {
  type WorkPayload,
  autoFillAction,
  duplicateBuiltPaperAction,
  saveBuiltPaperAction,
} from '@/app/f/papers/build/actions';
import type {PaperActionError} from '@/app/f/papers/actions';
import {BackLink} from '@/components/layout/BackLink';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
import type {SectionCode} from '@/lib/engine/blueprint';
import type {BuilderView, QuestionSummary, SummarySlots} from '@/lib/papers/build';
import {type BuilderCell, type SlotIds, cellKey, completeness} from '@/lib/papers/builder';
import {PUB_STATUS_TONE} from '@/lib/ui/status-tone';
import {KindBadge, statusLabel} from './PapersScreen';
import {QuestionPickerDialog, questionLine} from './QuestionPickerDialog';
import styles from './Papers.module.css';

/**
 * The paper builder (spec §12.3 `/f/papers`, §8.1): a model paper or a live
 * exam paper placed from the question bank, cell by cell against the
 * blueprint. On the Astryx detail-page template (D-137): back link, title
 * and the paper's chips in the header, the actions on the right, then the
 * details, the blueprint grid and one section per board section.
 *
 * The grid and the counts are worked out here, live, by the same pure
 * functions the server runs before it saves (`lib/papers/builder.ts`). What
 * may go into a slot, auto-fill and the save itself are the server's.
 */

type Refusal = {error: PaperActionError; values?: Record<string, string | number>};

interface PickTarget {
  cell: BuilderCell;
  index: number;
  number: string;
  payload: WorkPayload;
}

interface SlotRow extends Record<string, unknown> {
  id: string;
  cell: BuilderCell;
  index: number;
  number: string;
  label: string;
  question: QuestionSummary | null;
}

function idsOf(slots: SummarySlots): SlotIds {
  return Object.fromEntries(
    Object.entries(slots).map(([key, row]) => [key, row.map((question) => question?.id ?? null)]),
  );
}

function withQuestion(
  slots: SummarySlots,
  key: string,
  index: number,
  question: QuestionSummary | null,
): SummarySlots {
  const row = [...(slots[key] ?? [])];
  row[index] = question;
  return {...slots, [key]: row};
}

export function PaperBuilderScreen({view, courseLabel}: {view: BuilderView; courseLabel: string}) {
  const t = useTranslations('paperBuilder');
  const p = useTranslations('papers');
  const back = useTranslations('back');
  const router = useRouter();
  const showToast = useToast();
  const [pending, startTransition] = useTransition();

  const [paperId, setPaperId] = useState(view.paperId);
  const [title, setTitle] = useState(view.title);
  const [duration, setDuration] = useState<number | null>(view.durationMin);
  const [slots, setSlots] = useState<SummarySlots>(view.slots);
  const [dirty, setDirty] = useState(false);
  const [picking, setPicking] = useState<PickTarget | null>(null);
  const [clearing, setClearing] = useState(false);

  const readOnly = view.lock !== null;
  const live = view.kind === 'LIVE';
  const ids = useMemo(() => idsOf(slots), [slots]);
  const state = useMemo(
    () => completeness(view.blueprint, view.cells, ids),
    [view.blueprint, view.cells, ids],
  );

  // Placed questions are lost on reload or close; ask first.
  useEffect(() => {
    if (!dirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const chapterName = useMemo(() => {
    const names = new Map(view.chapters.map((chapter) => [chapter.code, chapter]));
    return (code: string) => {
      const chapter = names.get(code);
      return chapter ? `${chapter.number}. ${chapter.name}` : code;
    };
  }, [view.chapters]);

  /** Chapters down the grid, in the blueprint's order, that the paper draws on. */
  const chapterRows = useMemo(() => {
    const codes = Object.keys({...view.blueprint.matrix, ...view.blueprint.optionalMatrix});
    return codes.filter((code) => view.cells.some((cell) => cell.chapterCode === code));
  }, [view.blueprint, view.cells]);

  const sections = useMemo(
    () =>
      view.blueprint.sections.filter((section) =>
        view.cells.some((cell) => cell.section.code === section.code),
      ),
    [view.blueprint.sections, view.cells],
  );
  const cellsByKey = useMemo(
    () => new Map(view.cells.map((cell) => [cell.key, cell])),
    [view.cells],
  );

  const refusal = (result: Refusal) => p(`error.${result.error}`, result.values ?? {});
  const work = (): WorkPayload => ({
    courseId: view.courseId,
    paperId,
    kind: view.kind,
    slots: ids,
  });

  const seenBefore = Object.values(slots)
    .flat()
    .filter((question) => question !== null && question.seen > 0).length;

  const autoFill = () =>
    startTransition(async () => {
      try {
        const result = await autoFillAction(work());
        if (!result.ok) {
          showToast({body: refusal(result), type: 'error'});
          return;
        }
        const before = state.filled;
        const after = completeness(view.blueprint, view.cells, idsOf(result.slots)).filled;
        setSlots(result.slots);
        setDirty(true);
        showToast({
          body: after > before ? t('autoFilled', {count: after - before}) : t('autoFilledNone'),
        });
      } catch {
        showToast({body: p('error.failed'), type: 'error'});
      }
    });

  const save = (publish: boolean) =>
    startTransition(async () => {
      try {
        const result = await saveBuiltPaperAction(
          {...work(), title, durationMin: duration ?? 0},
          publish,
        );
        if (!result.ok) {
          showToast({body: refusal(result), type: 'error'});
          return;
        }
        setDirty(false);
        setPaperId(result.paperId);

        if (publish && result.published) {
          showToast({
            body: live ? p('ready', {title: title.trim()}) : p('published', {title: title.trim()}),
          });
          router.push(`/f/papers?course=${view.courseId}`);
          return;
        }
        if (publish && result.publishError) {
          showToast({
            body: refusal({error: result.publishError, values: result.publishValues}),
            type: 'error',
          });
        } else {
          showToast({
            body: result.complete
              ? t('saved')
              : t('savedIncomplete', {count: result.shortCells.length}),
          });
        }
        // The first save made the paper: its address is now its own.
        if (result.created) router.replace(`/f/papers/${result.paperId}/build`);
      } catch {
        showToast({body: p('error.failed'), type: 'error'});
      }
    });

  const duplicate = () =>
    startTransition(async () => {
      if (!paperId) return;
      try {
        const result = await duplicateBuiltPaperAction(paperId, p('copyOf', {title: view.title}));
        if (!result.ok) {
          showToast({body: refusal(result), type: 'error'});
          return;
        }
        showToast({body: p('duplicated', {title: view.title})});
        router.push(`/f/papers/${result.paperId}/build`);
      } catch {
        showToast({body: p('error.failed'), type: 'error'});
      }
    });

  const place = (target: PickTarget, question: QuestionSummary | null) => {
    setSlots((current) => withQuestion(current, target.cell.key, target.index, question));
    setDirty(true);
  };

  const detailsOk = title.trim() !== '' && duration !== null;
  const heading = paperId
    ? title.trim() || view.title
    : title.trim() || (live ? t('newLiveTitle') : t('newModelTitle'));

  const actions = readOnly ? (
    <>
      {paperId ? (
        <Button as={Link} href={`/f/papers/${paperId}`} variant="secondary" label={p('preview')} />
      ) : null}
      <Button variant="primary" label={p('duplicate')} isLoading={pending} onClick={duplicate} />
    </>
  ) : (
    <>
      {state.filled > 0 ? (
        <Button
          variant="ghost"
          label={t('clearAll')}
          isDisabled={pending}
          onClick={() => setClearing(true)}
        />
      ) : null}
      <Button
        variant="secondary"
        label={t('autoFill')}
        tooltip={t('autoFillHint')}
        isDisabled={pending}
        onClick={autoFill}
      />
      <Button
        variant="secondary"
        label={t('save')}
        isDisabled={pending || !detailsOk}
        onClick={() => save(false)}
      />
      <Button
        variant="primary"
        label={live ? p('markReady') : p('publish')}
        tooltip={state.complete ? undefined : t('publishNeedsComplete')}
        isDisabled={pending || !detailsOk || !state.complete}
        onClick={() => save(true)}
      />
    </>
  );

  return (
    <PageFrame
      title={heading}
      before={<BackLink href={`/f/papers?course=${view.courseId}`} label={back('papers')} />}
      subtitle={courseLabel}
      width="wide"
      meta={
        <>
          <KindBadge paper={{kind: view.kind, pyqYear: null}} />
          <Badge
            variant={PUB_STATUS_TONE[view.status]}
            label={statusLabel({kind: view.kind, status: view.status}, p)}
          />
          <Badge
            variant={state.complete ? 'green' : 'red'}
            label={
              state.complete
                ? t('completeBadge', {marks: state.totalMarks})
                : t('shortBadge', {count: state.shortCells.length})
            }
          />
        </>
      }
      actions={actions}
    >
      {readOnly ? (
        <Banner
          status="info"
          collapsible={false}
          title={
            view.lock === 'used' ? t('lockedUsed') : live ? t('lockedReady') : t('lockedPublished')
          }
          description={t('lockedHelp')}
        />
      ) : null}

      {!view.blueprintOk ? (
        <Banner status="warning" collapsible={false} title={t('blueprintOff')} />
      ) : null}

      {view.dropped > 0 && !readOnly ? (
        <Banner
          status="warning"
          collapsible={false}
          title={t('droppedTitle', {count: view.dropped})}
          description={t('droppedBody')}
        />
      ) : null}

      {live && !readOnly ? (
        <Banner
          status="info"
          collapsible={false}
          title={t('liveNoteTitle')}
          description={t('liveNoteBody')}
        />
      ) : null}

      {live && seenBefore > 0 ? (
        <Banner
          status="warning"
          collapsible={false}
          title={t('seenWarning', {count: seenBefore})}
          description={t('seenWarningHelp')}
        />
      ) : null}

      {state.filled > 0 && state.shortCells.length > 0 && !readOnly ? (
        <Banner
          status="warning"
          title={t('shortTitle', {count: state.shortCells.length})}
          description={t('shortHelp')}
        >
          <VStack gap={1}>
            {state.shortCells.map((cell) => (
              <Text key={`${cell.section}:${cell.chapterCode}`}>
                {t('shortCell', {
                  chapter: chapterName(cell.chapterCode),
                  section: cell.section,
                  have: cell.have,
                  need: cell.need,
                })}
              </Text>
            ))}
          </VStack>
        </Banner>
      ) : null}

      {/* --- Details ---------------------------------------------------- */}
      <PageSection title={t('detailsSection')}>
        <Card padding={4}>
          <HStack gap={4} wrap="wrap" vAlign="start">
            <StackItem size="fill">
              <TextInput
                label={t('fieldTitle')}
                placeholder={t('fieldTitlePlaceholder')}
                value={title}
                onChange={(value) => {
                  setTitle(value);
                  setDirty(true);
                }}
                isReadOnly={readOnly}
                isRequired
                width="100%"
              />
            </StackItem>
            <NumberInput
              label={t('fieldDuration')}
              description={t('durationHint', {minutes: view.blueprint.durationMin})}
              value={duration}
              onChange={(value) => {
                setDuration(value);
                setDirty(true);
              }}
              min={10}
              max={300}
              step={5}
              isIntegerOnly
              isReadOnly={readOnly}
              isRequired
              width={220}
            />
          </HStack>
        </Card>
      </PageSection>

      {/* --- The blueprint grid ------------------------------------------ */}
      <PageSection
        title={t('gridSection')}
        description={t('gridHelp')}
        actions={
          <Text color="secondary" hasTabularNumbers>
            {t('progress', {
              filled: state.filled,
              needed: state.needed,
              marks: state.marks,
              total: state.totalMarks,
            })}
          </Text>
        }
      >
        <Card padding={0}>
          <Stack className={styles.tableScroll}>
            <Table density="compact" dividers="rows">
              <TableHeader>
                <TableRow>
                  <TableHeaderCell>{t('columnChapter')}</TableHeaderCell>
                  {sections.map((section) => (
                    <TableHeaderCell key={section.code}>{section.code}</TableHeaderCell>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {chapterRows.map((code) => (
                  <TableRow key={code}>
                    <TableCell>
                      <Text weight="medium">{chapterName(code)}</Text>
                    </TableCell>
                    {sections.map((section) => {
                      const cell = cellsByKey.get(cellKey(section.code, code));
                      if (!cell) {
                        return (
                          <TableCell key={section.code}>
                            <Text color="disabled">—</Text>
                          </TableCell>
                        );
                      }
                      const filled = (ids[cell.key] ?? []).filter(Boolean).length;
                      return (
                        <TableCell key={section.code}>
                          <CellCount filled={filled} need={cell.need} />
                        </TableCell>
                      );
                    })}
                  </TableRow>
                ))}
                <TableRow>
                  <TableCell>
                    <Text weight="semibold">{t('rowTotal')}</Text>
                  </TableCell>
                  {sections.map((section) => {
                    const counts = state.sections[section.code] ?? {filled: 0, needed: 0};
                    return (
                      <TableCell key={section.code}>
                        <CellCount filled={counts.filled} need={counts.needed} isTotal />
                      </TableCell>
                    );
                  })}
                </TableRow>
              </TableBody>
            </Table>
          </Stack>
        </Card>
      </PageSection>

      {/* --- One section per board section ------------------------------- */}
      {sections.map((section) => (
        <SectionSlots
          key={section.code}
          code={section.code}
          hint={sectionHint(section, t)}
          rows={slotRows(view.cells, section.code, slots, t)}
          counts={state.sections[section.code] ?? {filled: 0, needed: 0}}
          chapterName={chapterName}
          readOnly={readOnly}
          isDisabled={pending}
          onPick={(row) =>
            setPicking({cell: row.cell, index: row.index, number: row.number, payload: work()})
          }
          onRemove={(row) =>
            place({cell: row.cell, index: row.index, number: row.number, payload: work()}, null)
          }
        />
      ))}

      {picking ? (
        <QuestionPickerDialog
          payload={picking.payload}
          cellKey={picking.cell.key}
          title={t('pickerTitle', {
            section: picking.number,
            chapter: chapterName(picking.cell.chapterCode),
          })}
          onClose={() => setPicking(null)}
          onPick={(question) => {
            place(picking, question);
            setPicking(null);
          }}
        />
      ) : null}

      <AlertDialog
        isOpen={clearing}
        onOpenChange={(isOpen) => {
          if (!isOpen) setClearing(false);
        }}
        title={t('clearTitle')}
        description={t('clearBody')}
        actionLabel={t('clearAll')}
        cancelLabel={p('cancel')}
        onAction={() => {
          setSlots((current) =>
            Object.fromEntries(
              Object.entries(current).map(([key, row]) => [key, row.map(() => null)]),
            ),
          );
          setDirty(true);
          setClearing(false);
        }}
      />
    </PageFrame>
  );
}

/** "2/2", or "1/2" in the error colour: a short cell reads as one. */
function CellCount({filled, need, isTotal}: {filled: number; need: number; isTotal?: boolean}) {
  const t = useTranslations('paperBuilder');
  const text = t('cellCount', {filled, need});
  if (filled >= need) {
    return (
      <Text hasTabularNumbers weight={isTotal ? 'semibold' : undefined}>
        {text}
      </Text>
    );
  }
  return (
    <Stack as="span" className={styles.short}>
      <Text color="inherit" weight="semibold" hasTabularNumbers>
        {text}
      </Text>
    </Stack>
  );
}

type BuilderT = ReturnType<typeof useTranslations<'paperBuilder'>>;

function sectionHint(section: BuilderView['blueprint']['sections'][number], t: BuilderT) {
  if (section.code === 'Q6') return t('sectionHint.Q6');
  if (section.code === 'Q7') {
    return t('sectionHint.Q7', {shown: section.shown, attempt: section.attempt});
  }
  if (section.code === 'Q8A' || section.code === 'Q8B') {
    return t('sectionHint.Q8', {options: section.options});
  }
  return undefined;
}

/**
 * A section's slots as rows, cell by cell: "Q4.3" — or, for a Q8 part,
 * "Option 1" and "OR option 2", the alternatives a student chooses between.
 */
function slotRows(
  cells: readonly BuilderCell[],
  code: SectionCode,
  slots: SummarySlots,
  t: BuilderT,
): SlotRow[] {
  const rows: SlotRow[] = [];
  let n = 0;
  for (const cell of cells) {
    if (cell.section.code !== code) continue;
    for (let index = 0; index < cell.need; index += 1) {
      n += 1;
      const number = `${code}.${n}`;
      rows.push({
        id: `${cell.key}#${index}`,
        cell,
        index,
        number,
        label:
          cell.section.type === 'CODE' ? (n === 1 ? t('option', {n}) : t('orOption', {n})) : number,
        question: slots[cell.key]?.[index] ?? null,
      });
    }
  }
  return rows;
}

function SectionSlots({
  code,
  hint,
  rows,
  counts,
  chapterName,
  readOnly,
  isDisabled,
  onPick,
  onRemove,
}: {
  code: SectionCode;
  hint: string | undefined;
  rows: SlotRow[];
  counts: {filled: number; needed: number};
  chapterName: (code: string) => string;
  readOnly: boolean;
  isDisabled: boolean;
  onPick: (row: SlotRow) => void;
  onRemove: (row: SlotRow) => void;
}) {
  const t = useTranslations('paperBuilder');
  const p = useTranslations('papers');

  const columns = [
    {
      key: 'label',
      header: t('columnNumber'),
      width: pixel(120),
      renderCell: (row: SlotRow) => <Text weight="semibold">{row.label}</Text>,
    },
    {
      key: 'question',
      header: t('columnQuestion'),
      width: proportional(1, {minWidth: 260}),
      renderCell: (row: SlotRow) =>
        row.question ? (
          <VStack gap={0}>
            <Text maxLines={2}>{questionLine(row.question)}</Text>
            <Text type="supporting" color="secondary">
              {row.question.conceptCode} · {t('seen', {count: row.question.seen})}
              {row.question.status === 'OTHER' ? ` · ${t('notInBank')}` : ''}
            </Text>
          </VStack>
        ) : (
          <Stack as="span" className={styles.short}>
            <Text color="inherit">{t('emptySlot')}</Text>
          </Stack>
        ),
    },
    {
      key: 'chapter',
      header: t('columnChapter'),
      width: proportional(1, {minWidth: 180}),
      renderCell: (row: SlotRow) => <Text>{chapterName(row.cell.chapterCode)}</Text>,
    },
    ...(readOnly
      ? []
      : [
          {
            key: 'actions',
            header: t('columnActions'),
            width: pixel(180),
            renderCell: (row: SlotRow) =>
              row.question ? (
                <HStack gap={1}>
                  <Button
                    variant="secondary"
                    size="sm"
                    label={t('swapLabel', {number: row.label})}
                    isDisabled={isDisabled}
                    onClick={() => onPick(row)}
                  >
                    {t('swap')}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    label={t('removeLabel', {number: row.label})}
                    isDisabled={isDisabled}
                    onClick={() => onRemove(row)}
                  >
                    {t('remove')}
                  </Button>
                </HStack>
              ) : (
                <Button
                  variant="secondary"
                  size="sm"
                  label={t('chooseLabel', {number: row.label})}
                  isDisabled={isDisabled}
                  onClick={() => onPick(row)}
                >
                  {t('choose')}
                </Button>
              ),
          },
        ]),
  ];

  return (
    <PageSection
      title={p(`section.${code}`)}
      description={hint}
      actions={
        <Text color="secondary" hasTabularNumbers>
          {t('sectionFilled', {filled: counts.filled, needed: counts.needed})}
        </Text>
      }
    >
      <Card padding={0}>
        <Stack className={styles.tableScroll}>
          <Table
            data={rows}
            columns={columns}
            idKey="id"
            density="compact"
            textOverflow="wrap"
            verticalAlign="top"
          />
        </Stack>
      </Card>
    </PageSection>
  );
}

/** The builder cannot open: no course syllabus or blueprint, or the paper is gone. */
export function BuilderUnavailable({courseId, code}: {courseId: string; code: string}) {
  const t = useTranslations('paperBuilder');
  const p = useTranslations('papers');
  const back = useTranslations('back');
  return (
    <PageFrame
      title={t('unavailableTitle')}
      before={<BackLink href={`/f/papers?course=${courseId}`} label={back('papers')} />}
    >
      <EmptyState
        icon={<FileText size={32} aria-hidden="true" />}
        title={t('unavailableTitle')}
        description={p(`error.${code}` as 'error.failed')}
      />
    </PageFrame>
  );
}
