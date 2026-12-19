'use client';

import {useEffect, useMemo, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {
  type Blueprint,
  SECTION_CODES,
  type SectionCode,
  optionalSectionMarks,
  validateBlueprint,
} from '@/lib/engine/blueprint';
import {type SyllabusActionState, saveBlueprintAction} from '@/app/sa/(admin)/syllabus/actions';
import styles from './SyllabusAdminScreen.module.css';
import type {BlueprintEditorView} from './types';

/**
 * The blueprint editor — design/AdminDashboard.dc.html.
 *
 * Chapters down, sections across, marks in the cells. Every keystroke re-runs
 * `validateBlueprint` (spec §2.6), so the section totals and the "Total 80"
 * pill answer while you type rather than after a save. The same function runs
 * again on the server before anything is written: this is a courtesy, not the
 * check (spec §16).
 *
 * Two departures from the design, both deliberate:
 *  · Q8 is two columns, Q8A and Q8B (DECISIONS.md D-37), because they are two
 *    questions with two different languages in Science and a chapter may
 *    supply one without the other. A merged column could not express that.
 *  · A second segmented control switches the grid between the board marks and
 *    the OR options, so the +16 optional marks are editable rather than a note.
 */

const EMPTY: SyllabusActionState = {ok: true};

type Which = 'base' | 'optional';

export function BlueprintEditor({blueprints}: {blueprints: BlueprintEditorView[]}) {
  const t = useTranslations('syllabusAdmin');
  const router = useRouter();

  const [streamId, setStreamId] = useState(blueprints[0]?.streamId ?? '');
  const [which, setWhich] = useState<Which>('base');
  const [edits, setEdits] = useState<Record<string, Blueprint>>({});
  const [state, setState] = useState<SyllabusActionState>(EMPTY);
  const [pending, startTransition] = useTransition();

  const current = blueprints.find((row) => row.streamId === streamId) ?? blueprints[0];

  const working = useMemo(() => {
    if (!current) return null;
    return edits[current.streamId] ?? current.blueprint;
  }, [current, edits]);

  const report = useMemo(() => (working ? validateBlueprint(working) : null), [working]);

  // Edits to either course are lost on reload or close; ask first.
  const hasAnyEdits = Object.keys(edits).length > 0;
  useEffect(() => {
    if (!hasAnyEdits) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasAnyEdits]);

  if (!current || !working || !report) {
    return (
      <Card padding={5}>
        <Stack gap={2}>
          <Heading level={2}>{t('blueprintTitle')}</Heading>
          <Text color="secondary">{t('blueprintNone')}</Text>
        </Stack>
      </Card>
    );
  }

  const matrix = which === 'base' ? working.matrix : working.optionalMatrix;
  const isDirty = edits[current.streamId] !== undefined;

  const setCell = (chapterCode: string, section: SectionCode, value: number): void => {
    const next: Blueprint = {
      ...working,
      matrix: {...working.matrix},
      optionalMatrix: {...working.optionalMatrix},
    };
    const target = which === 'base' ? next.matrix : next.optionalMatrix;
    target[chapterCode] = {...(target[chapterCode] ?? {}), [section]: value};
    setEdits({...edits, [current.streamId]: next});
    setState(EMPTY);
  };

  const save = (): void => {
    const formData = new FormData();
    formData.append('streamId', current.streamId);
    formData.append('versionId', current.versionId);
    formData.append('blueprint', JSON.stringify(working));

    startTransition(async () => {
      const result = await saveBlueprintAction(EMPTY, formData);
      setState(result);
      if (result.ok) {
        setEdits((previous) => {
          const next = {...previous};
          delete next[current.streamId];
          return next;
        });
        router.refresh();
      }
    });
  };

  const rowTotal = (chapterCode: string): number =>
    SECTION_CODES.reduce((total, code) => total + (matrix[chapterCode]?.[code] ?? 0), 0);

  const columnTotal = (code: SectionCode): number =>
    current.chapters.reduce((total, chapter) => total + (matrix[chapter.code]?.[code] ?? 0), 0);

  const target = (code: SectionCode): number =>
    which === 'base' ? report.sectionTargets[code] : optionalTargetOf(working, code);

  const grandTotal = SECTION_CODES.reduce((total, code) => total + columnTotal(code), 0);
  const grandTarget =
    which === 'base'
      ? working.totalMarks
      : SECTION_CODES.reduce((total, code) => total + optionalTargetOf(working, code), 0);

  return (
    <Card padding={5}>
      <Stack gap={4}>
        <HStack justify="between" vAlign="start" wrap="wrap" gap={3}>
          <Stack gap={0}>
            <Heading level={2}>
              {t('blueprintHeading', {
                stream: current.streamName,
                version: current.versionLabel,
              })}
            </Heading>
            <Text color="secondary" type="supporting">
              {t('blueprintSubtitle')}
            </Text>
          </Stack>

          <HStack gap={2} vAlign="center" wrap="wrap">
            {blueprints.length > 1 ? (
              <SegmentedControl
                label={t('blueprintStreamPicker')}
                size="sm"
                value={current.streamId}
                onChange={(value) => {
                  setStreamId(value);
                  setState(EMPTY);
                }}
              >
                {blueprints.map((row) => (
                  <SegmentedControlItem
                    key={row.streamId}
                    value={row.streamId}
                    label={row.streamName}
                  />
                ))}
              </SegmentedControl>
            ) : null}

            <SegmentedControl
              label={t('blueprintWhichPicker')}
              size="sm"
              value={which}
              onChange={(value) => setWhich(value as Which)}
            >
              <SegmentedControlItem value="base" label={t('blueprintBase')} />
              <SegmentedControlItem value="optional" label={t('blueprintOptional')} />
            </SegmentedControl>

            <Badge
              variant={grandTotal === grandTarget ? 'green' : 'red'}
              label={
                grandTotal === grandTarget
                  ? t('blueprintTotalOk', {total: grandTarget})
                  : t('blueprintTotalOff', {total: grandTotal, target: grandTarget})
              }
            />
          </HStack>
        </HStack>

        <Stack className={styles.matrixScroll}>
          <table className={styles.matrix}>
            <caption className={styles.srOnly}>
              {t('blueprintCaption', {stream: current.streamName})}
            </caption>
            <thead>
              <tr>
                <th scope="col" className={styles.chapter}>
                  {t('columnChapter')}
                </th>
                {SECTION_CODES.map((code) => (
                  <th key={code} scope="col">
                    {code}
                  </th>
                ))}
                <th scope="col">{t('columnTotal')}</th>
              </tr>
            </thead>
            <tbody>
              {current.chapters.map((chapter) => (
                <tr key={chapter.code}>
                  <th scope="row" className={styles.chapter}>
                    {chapter.number} {chapter.name}
                  </th>
                  {SECTION_CODES.map((code) => {
                    const value = matrix[chapter.code]?.[code] ?? 0;
                    return (
                      <td key={code}>
                        <input
                          className={`${styles.cell} ${value === 0 ? styles.cellEmpty : ''}`}
                          type="number"
                          min={0}
                          max={80}
                          inputMode="numeric"
                          aria-label={t('cellLabel', {
                            chapter: chapter.name,
                            section: code,
                          })}
                          value={value === 0 ? '' : value}
                          onChange={(event) =>
                            setCell(chapter.code, code, toMarks(event.target.value))
                          }
                        />
                      </td>
                    );
                  })}
                  <td className={styles.total}>{rowTotal(chapter.code)}</td>
                </tr>
              ))}
              <tr className={styles.totals}>
                <th scope="row" className={styles.chapter}>
                  {t('rowSectionTotal')}
                </th>
                {SECTION_CODES.map((code) => {
                  const total = columnTotal(code);
                  const wanted = target(code);
                  return (
                    <td key={code}>
                      {/* A short column is an error, and must read as one:
                          near-black "accent" looked the same as a correct total. */}
                      <Stack as="span" className={total === wanted ? undefined : styles.errorText}>
                        <Text color={total === wanted ? 'primary' : 'inherit'} weight="semibold">
                          {total}
                        </Text>
                      </Stack>
                      {total === wanted ? null : (
                        <Text color="secondary" type="supporting" display="block">
                          {t('ofTarget', {target: wanted})}
                        </Text>
                      )}
                    </td>
                  );
                })}
                <td className={styles.total}>{grandTotal}</td>
              </tr>
            </tbody>
          </table>
        </Stack>

        {report.issues.length > 0 ? (
          <Stack gap={1}>
            {report.issues.slice(0, 4).map((issue) => (
              <Stack as="span" key={issue.message} className={styles.errorText}>
                <Text color="inherit" type="supporting">
                  {t(`issue.${issue.code}`, issue.values)}
                </Text>
              </Stack>
            ))}
          </Stack>
        ) : null}

        {state.ok === false && state.message ? (
          <Stack as="span" className={styles.errorText}>
            <Text color="inherit">{state.message}</Text>
          </Stack>
        ) : null}

        <HStack justify="between" vAlign="center" wrap="wrap" gap={2}>
          <Text color="secondary" type="supporting">
            {t('blueprintOrNote')}
          </Text>
          <HStack gap={2}>
            <Button
              variant="secondary"
              label={t('blueprintReset')}
              isDisabled={!isDirty || pending}
              onClick={() => {
                setEdits((previous) => {
                  const next = {...previous};
                  delete next[current.streamId];
                  return next;
                });
                setState(EMPTY);
              }}
            />
            <Button
              variant="primary"
              label={pending ? t('blueprintSaving') : t('blueprintSave')}
              isDisabled={pending || !report.ok || !isDirty}
              onClick={save}
            />
          </HStack>
        </HStack>
      </Stack>
    </Card>
  );
}

/** Zero rather than NaN for an emptied cell, and never a negative mark. */
function toMarks(raw: string): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.floor(value);
}

/**
 * How many OR marks a section is supposed to offer.
 *
 * Read off the section list the blueprint itself carries, through the engine's
 * own function, so an editor for a future paper pattern follows that pattern
 * rather than today's numbers.
 */
function optionalTargetOf(blueprint: Blueprint, code: SectionCode): number {
  const section = blueprint.sections.find((entry) => entry.code === code);
  return section ? optionalSectionMarks(section) : 0;
}
