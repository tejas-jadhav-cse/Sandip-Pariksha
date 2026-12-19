'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {CheckboxList, CheckboxListItem} from '@astryxdesign/core/CheckboxList';
import {DateTimeInput, type ISODateTimeString} from '@astryxdesign/core/DateTimeInput';
import {Divider} from '@astryxdesign/core/Divider';
import {FileInput} from '@astryxdesign/core/FileInput';
import {Heading} from '@astryxdesign/core/Heading';
import {List, ListItem} from '@astryxdesign/core/List';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {
  commitPaperAction,
  createLiveExamAction,
  updateLiveExamAction,
} from '@/app/f/live/actions';
import {BackLink} from '@/components/layout/BackLink';
import {FormSection} from '@/components/layout/FormSection';
import {PageFrame} from '@/components/layout/PageFrame';
import type {LiveRuleDefaults} from '@/lib/settings';
import type {BatchOption, PaperOption, UploadPreview} from './types';

/**
 * Scheduling a live exam (spec §12.3), on the Astryx settings template
 * (D-137): one scrolling form, each section a heading beside its fields.
 * The same form edits or reschedules one that has not started.
 *
 * The paper is a FIXED one, picked or uploaded — never a generated draw.
 * Every student in the hall sits the same questions or it is not an exam,
 * and the §13.3 workbook is checked against the stream's blueprint before
 * anything is created, so "Q4 has nine questions, the board wants ten" is
 * caught here rather than in the hall.
 *
 * Nothing is chosen for the teacher: the paper starts empty, the batches on
 * offer are the paper's own course's, and a disabled Create says what it is
 * still waiting for.
 */

/** Limits the server enforces too (app/f/live/actions.ts). */
const WARNING_LIMIT = {min: 1, max: 10};
const DURATION = {min: 5, max: 600};

/** Only these kinds have a read-only preview page (D-126). */
const PREVIEWABLE = new Set(['MODEL', 'PYQ']);

export interface LiveExamInitial {
  title?: string;
  paperId?: string;
  batchIds?: string[];
  /** ISO time. Absent for a new exam or a copy: tomorrow morning. */
  scheduledAt?: string;
  durationMin?: number | null;
  rules?: LiveRuleDefaults;
}

export function CreateLiveExam({
  papers,
  batches,
  defaults,
  initial,
  editing,
}: {
  papers: PaperOption[];
  batches: BatchOption[];
  /** The super admin's starting values (`/sa/integrity`). */
  defaults: LiveRuleDefaults;
  /** A copy's or an edit's starting values. */
  initial?: LiveExamInitial;
  /** Set when changing an existing exam rather than creating one. */
  editing?: {id: string; state: string; refusal: 'running' | 'ended' | 'lobby-busy' | null};
}) {
  const t = useTranslations('live');
  const back = useTranslations('back');
  const kinds = useTranslations('checking');
  const router = useRouter();
  const showToast = useToast();
  const [pending, startTransition] = useTransition();

  const [title, setTitle] = useState(initial?.title ?? '');
  const [paperId, setPaperId] = useState(initial?.paperId ?? '');
  const [chosenBatches, setChosenBatches] = useState<string[]>(initial?.batchIds ?? []);
  const [scheduledAt, setScheduledAt] = useState<ISODateTimeString | undefined>(() =>
    initial?.scheduledAt ? toLocalInput(new Date(initial.scheduledAt)) : defaultSchedule(),
  );
  // Null until the teacher types one: the paper's own time is the default.
  const [duration, setDuration] = useState<number | null>(initial?.durationMin ?? null);
  const [problem, setProblem] = useState<string | null>(null);

  const [rules, setRules] = useState<LiveRuleDefaults>({...defaults, ...initial?.rules});

  const [file, setFile] = useState<File | null>(null);
  const [upload, setUpload] = useState<UploadPreview | null>(null);
  const [uploading, setUploading] = useState(false);
  const paper = papers.find((entry) => entry.id === paperId) ?? null;

  // A batch belongs to one course: a Commerce batch cannot sit a Science paper.
  const offered = paper ? batches.filter((batch) => batch.streamId === paper.streamId) : batches;
  const durationMin = duration ?? paper?.durationMin ?? null;
  const blocked = editing?.refusal ?? null;

  const choosePaper = (value: string | null) => {
    const next = papers.find((entry) => entry.id === value) ?? null;
    setPaperId(value ?? '');
    // Batches of another course and a duration typed for another paper do
    // not carry over.
    if (next) {
      setChosenBatches((all) =>
        all.filter((id) => batches.find((batch) => batch.id === id)?.streamId === next.streamId),
      );
    }
    setDuration(null);
  };

  const uploadPaper = async (chosen: File) => {
    setProblem(null);
    setUploading(true);
    try {
      const body = new FormData();
      body.append('file', chosen);
      const response = await fetch('/api/papers/upload', {method: 'POST', body});
      const result = (await response.json()) as UploadPreview & {ok: boolean; code?: string};

      if (!result.ok) {
        setProblem(
          result.code && t.has(`uploadFailedCode.${result.code}`)
            ? t(`uploadFailedCode.${result.code}`)
            : t('uploadFailed'),
        );
        return;
      }
      setUpload(result);
    } catch {
      setProblem(t('uploadFailed'));
    } finally {
      setUploading(false);
    }
  };

  const discardUpload = () => {
    setUpload(null);
    setFile(null);
  };

  const createFromUpload = () => {
    if (!upload) return;
    setProblem(null);
    startTransition(async () => {
      const result = await commitPaperAction(upload.id);
      if (!result.ok) {
        setProblem(t(`commitFailed.${result.reason}`));
        return;
      }
      discardUpload();
      // The new paper is now pickable; reloading brings it into the list.
      router.refresh();
      setPaperId(result.paperId);
      showToast({body: t('paperCreated', {count: result.items})});
    });
  };

  // What Create is still waiting for, said rather than left to a grey button.
  const missing = [
    !paperId ? t('missing.paper') : null,
    chosenBatches.length === 0 ? t('missing.batches') : null,
    !scheduledAt ? t('missing.time') : null,
    durationMin === null || durationMin < DURATION.min || durationMin > DURATION.max
      ? t('missing.duration', DURATION)
      : null,
    rules.warningLimit < WARNING_LIMIT.min || rules.warningLimit > WARNING_LIMIT.max
      ? t('missing.warningLimit', WARNING_LIMIT)
      : null,
  ].filter((entry): entry is string => entry !== null);

  const inPast = scheduledAt ? new Date(scheduledAt).getTime() < Date.now() : false;

  const submit = () => {
    if (missing.length > 0 || blocked) return;
    setProblem(null);
    startTransition(async () => {
      const input = {
        title: title.trim() || paper?.title || t('untitled'),
        paperId,
        batchIds: chosenBatches,
        scheduledAt: new Date(scheduledAt ?? defaultSchedule()).toISOString(),
        // Sent only when it differs from the paper's: the exam keeps its own.
        ...(durationMin !== null && durationMin !== paper?.durationMin ? {durationMin} : {}),
        rules,
      };

      if (editing) {
        const outcome = await updateLiveExamAction(editing.id, input);
        if (!outcome.ok) {
          setProblem(t(`createFailed.${outcome.reason}`));
          return;
        }
        showToast({body: t('saved')});
        router.push('/f/live');
        return;
      }

      const outcome = await createLiveExamAction(input);
      if (!outcome.ok) {
        setProblem(t(`createFailed.${outcome.reason}`));
        return;
      }
      showToast({body: t('created', {code: outcome.code})});
      router.push(`/f/live/${outcome.id}`);
    });
  };

  return (
    <PageFrame
      width="wide"
      before={<BackLink href="/f/live" label={back('liveExams')} />}
      title={editing ? t('editTitle') : t('createTitle')}
      subtitle={editing ? t('editSubtitle') : t('createSubtitle')}
    >
      {blocked ? (
        <Banner
          status="warning"
          collapsible={false}
          title={t(`cannotEdit.${blocked}`)}
          endContent={
            editing ? (
              <Button
                href={`/f/live/new?from=${editing.id}`}
                variant="secondary"
                size="sm"
                label={t('duplicateInstead')}
              />
            ) : null
          }
        />
      ) : editing?.state === 'LOBBY' ? (
        <Banner status="info" collapsible={false} title={t('editLobbyNote')} />
      ) : null}

      {/* --- The paper ------------------------------------------------- */}
      <FormSection title={t('paperSection')} description={t('paperHelp')}>
        {papers.length > 0 ? (
          <Selector
            label={t('paperLabel')}
            placeholder={t('choosePaper')}
            value={paperId || undefined}
            onChange={choosePaper}
            hasSearch={papers.length > 8}
            searchPlaceholder={t('searchPapers')}
            options={papers.map((entry) => ({
              value: entry.id,
              label: t('paperOption', {
                title: entry.title,
                stream: entry.streamName,
                marks: entry.totalMarks,
              }),
            }))}
            width="100%"
            isRequired
          />
        ) : (
          <Text color="secondary">{t('noPapers')}</Text>
        )}

        {paper ? (
          <HStack gap={3} vAlign="center" wrap="wrap">
            <Text type="supporting" color="secondary">
              {t('paperSummary', {
                kind: kinds(`kind.${paper.kind}`),
                stream: paper.streamName,
                marks: paper.totalMarks,
                questions: paper.questions,
                minutes: paper.durationMin ?? 0,
              })}
            </Text>
            {PREVIEWABLE.has(paper.kind) ? (
              <Button
                href={`/f/papers/${paper.id}`}
                target="_blank"
                variant="ghost"
                size="sm"
                label={t('previewPaper')}
              />
            ) : null}
          </HStack>
        ) : null}

        {paper && paper.alreadyPublic > 0 ? (
          <Banner
            status="warning"
            collapsible={false}
            title={t('alreadyPublic', {count: paper.alreadyPublic})}
            description={t('alreadyPublicHelp')}
          />
        ) : null}

        <FileInput
          label={t('orUpload')}
          accept=".xlsx,.xls"
          value={file}
          isDisabled={pending}
          isLoading={uploading}
          onChange={(files) => {
            const chosen = Array.isArray(files) ? (files[0] ?? null) : files;
            setFile(chosen);
            setUpload(null);
            if (chosen) void uploadPaper(chosen);
          }}
          width="100%"
        />

        {upload ? (
          <Card padding={4}>
            <VStack gap={3}>
              <HStack gap={2} vAlign="center" wrap="wrap">
                <Heading level={4} accessibilityLevel={3}>
                  {upload.title || t('untitled')}
                </Heading>
                <Badge
                  variant={upload.valid ? 'green' : 'red'}
                  label={
                    upload.valid
                      ? t('uploadValid', {items: upload.items})
                      : t('uploadInvalid', {errors: upload.errors})
                  }
                />
              </HStack>

              {upload.coverProblems.length > 0 ? (
                <Banner
                  status="error"
                  collapsible={false}
                  title={t('coverProblems')}
                  description={upload.coverProblems.join(' · ')}
                />
              ) : null}

              <List hasDividers density="compact">
                {upload.sections.map((section) => (
                  <ListItem
                    key={section.section}
                    label={section.section}
                    endContent={
                      <Badge
                        variant={section.ok ? 'green' : 'red'}
                        label={t('sectionCheck', {
                          found: section.found,
                          expected: section.expected,
                        })}
                      />
                    }
                  />
                ))}
              </List>

              <HStack gap={2} wrap="wrap">
                <Button
                  variant="secondary"
                  label={t('createPaper')}
                  isDisabled={!upload.valid || pending}
                  onClick={createFromUpload}
                />
                <Button
                  variant="ghost"
                  label={t('discardUpload')}
                  isDisabled={pending}
                  onClick={discardUpload}
                />
              </HStack>
            </VStack>
          </Card>
        ) : null}
      </FormSection>

      <Divider />

      {/* --- When and who ---------------------------------------------- */}
      <FormSection title={t('whenSection')} description={t('whenHelp')}>
        <TextInput
          label={t('titleLabel')}
          value={title}
          onChange={(value: string) => setTitle(value)}
          placeholder={paper?.title ?? ''}
          width="100%"
        />
        <DateTimeInput
          label={t('scheduledLabel')}
          value={scheduledAt}
          onChange={setScheduledAt}
          timeIncrement={5}
          width="100%"
          isRequired
        />
        {inPast ? <Banner status="warning" collapsible={false} title={t('timeInPast')} /> : null}
        <NumberInput
          label={t('durationLabel')}
          description={
            paper?.durationMin
              ? t('durationHelp', {minutes: paper.durationMin})
              : t('durationHelpNoPaper')
          }
          value={durationMin}
          onChange={(value: number) => setDuration(value)}
          min={DURATION.min}
          max={DURATION.max}
          step={5}
          units={t('minutesUnit')}
          isIntegerOnly
          isRequired
          width={200}
        />
        {batches.length === 0 ? (
          <VStack gap={1}>
            <Text type="label">{t('batchesLabel')}</Text>
            <Text color="secondary">{t('noBatches')}</Text>
          </VStack>
        ) : offered.length === 0 ? (
          <VStack gap={1}>
            <Text type="label">{t('batchesLabel')}</Text>
            <Text color="secondary">
              {t('noBatchesForStream', {stream: paper?.streamName ?? ''})}
            </Text>
          </VStack>
        ) : (
          <CheckboxList
            label={t('batchesLabel')}
            description={
              paper ? t('batchesForStream', {stream: paper.streamName}) : t('batchesChoosePaper')
            }
            value={chosenBatches}
            onChange={setChosenBatches}
            isRequired
          >
            {offered.map((batch) => (
              <CheckboxListItem
                key={batch.id}
                value={batch.id}
                label={batch.name}
                description={t('studentCount', {count: batch.students})}
              />
            ))}
          </CheckboxList>
        )}
      </FormSection>

      <Divider />

      {/* --- Rules, and the one submit ---------------------------------- */}
      <FormSection title={t('rulesSection')} description={t('rulesHelp')}>
        <CheckboxInput
          label={t('ruleShuffle')}
          description={t('ruleShuffleHelp')}
          value={rules.shuffle}
          onChange={(value: boolean) => setRules((all) => ({...all, shuffle: value}))}
        />
        <NumberInput
          label={t('warningLimitLabel')}
          description={t('warningLimitHelp')}
          value={rules.warningLimit}
          onChange={(value: number) => setRules((all) => ({...all, warningLimit: value}))}
          min={WARNING_LIMIT.min}
          max={WARNING_LIMIT.max}
          isIntegerOnly
          hasNumberSteppers
          width={200}
        />
        <CheckboxInput
          label={t('ruleAutoSubmit', {limit: rules.warningLimit})}
          description={t('ruleAutoSubmitHelp')}
          value={rules.autoSubmitOnLimit}
          onChange={(value: boolean) => setRules((all) => ({...all, autoSubmitOnLimit: value}))}
        />
        <CheckboxInput
          label={t('ruleReleaseAnswers')}
          description={t('ruleReleaseAnswersHelp')}
          value={rules.releaseAnswers}
          onChange={(value: boolean) => setRules((all) => ({...all, releaseAnswers: value}))}
        />
        <CheckboxInput
          label={t('ruleReleaseQ7Q8')}
          description={t('ruleReleaseQ7Q8Help')}
          value={rules.releaseQ7Q8}
          onChange={(value: boolean) => setRules((all) => ({...all, releaseQ7Q8: value}))}
        />

        {problem ? <Banner status="error" collapsible={false} title={problem} /> : null}

        <VStack gap={2} hAlign="start">
          <Button
            variant="primary"
            size="lg"
            label={editing ? t('saveChanges') : t('createExam')}
            isLoading={pending}
            isDisabled={missing.length > 0 || Boolean(blocked)}
            onClick={submit}
          />
          {missing.length > 0 && !blocked ? (
            <Text type="supporting" color="secondary">
              {t('stillNeeded', {list: missing.join(' · ')})}
            </Text>
          ) : null}
        </VStack>
      </FormSection>
    </PageFrame>
  );
}

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

/** A date as the DateTimeInput's local `YYYY-MM-DDTHH:mm`. */
function toLocalInput(when: Date): ISODateTimeString {
  return `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}T${pad(when.getHours())}:${pad(when.getMinutes())}` as ISODateTimeString;
}

/** Tomorrow morning, which is when a mock usually runs. */
function defaultSchedule(): ISODateTimeString {
  const when = new Date();
  when.setDate(when.getDate() + 1);
  when.setHours(10, 15, 0, 0);
  return toLocalInput(when);
}
