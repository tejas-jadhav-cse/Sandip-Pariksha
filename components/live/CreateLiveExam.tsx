'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {CheckboxList, CheckboxListItem} from '@astryxdesign/core/CheckboxList';
import {DateTimeInput, type ISODateTimeString} from '@astryxdesign/core/DateTimeInput';
import {Divider} from '@astryxdesign/core/Divider';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {createLiveExamAction, updateLiveExamAction} from '@/app/f/live/actions';
import {BackLink} from '@/components/layout/BackLink';
import {FormSection} from '@/components/layout/FormSection';
import {PageFrame} from '@/components/layout/PageFrame';
import {DifficultyResult, PaperGenerator} from '@/components/papers/PaperGenerator';
import type {GeneratedPaperView, GeneratorCourse} from '@/lib/papers/generate';
import type {LiveRuleDefaults} from '@/lib/settings';
import type {BatchOption, PaperOption} from './types';

/**
 * Scheduling a live exam (spec §12.3), on the Astryx settings template
 * (D-137): one scrolling form, each section a heading beside its fields.
 * The same form edits or reschedules one that has not started.
 *
 * The paper is generated here from the question bank (D-171), to the chapters,
 * question types and difficulty percentages the teacher sets — or one
 * generated earlier is picked. Either way it is drawn ONCE: every student in
 * the hall sits the same questions or it is not an exam. "Generate again"
 * takes the place of the draw it follows, so trying three does not hold back
 * three papers' worth of questions.
 *
 * Nothing is chosen for the teacher: the paper starts empty, the batches on
 * offer are the paper's own course's, and a disabled Create says what it is
 * still waiting for.
 */

/** Limits the server enforces too (app/f/live/actions.ts). */
const WARNING_LIMIT = {min: 1, max: 10};
const DURATION = {min: 5, max: 600};

/** Kinds with a read-only preview page (D-126). */
const PREVIEWABLE = new Set(['MODEL', 'PYQ', 'LIVE']);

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
  papers: saved,
  courses,
  batches,
  defaults,
  initial,
  editing,
}: {
  papers: PaperOption[];
  /** Courses a paper can be generated for. */
  courses: GeneratorCourse[];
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

  const [source, setSource] = useState<'generate' | 'saved'>(
    initial?.paperId || courses.length === 0 ? 'saved' : 'generate',
  );
  const [courseId, setCourseId] = useState(courses[0]?.id ?? '');
  const course = courses.find((entry) => entry.id === courseId) ?? null;
  // The paper generated on this visit; it is in `saved` only after a reload.
  const [made, setMade] = useState<GeneratedPaperView | null>(null);
  const papers: PaperOption[] =
    made && !saved.some((entry) => entry.id === made.id)
      ? [{...made, alreadyPublic: 0}, ...saved]
      : saved;
  const paper = papers.find((entry) => entry.id === paperId) ?? null;

  // A batch belongs to one course: a Commerce batch cannot sit a Science paper.
  const offered = paper ? batches.filter((batch) => batch.streamId === paper.streamId) : batches;
  const durationMin = duration ?? paper?.durationMin ?? null;
  const blocked = editing?.refusal ?? null;

  /** Batches of another course and a duration typed for another paper do not carry over. */
  const takePaper = (id: string, streamId: string | null) => {
    setPaperId(id);
    if (streamId) {
      setChosenBatches((all) =>
        all.filter((entry) => batches.find((batch) => batch.id === entry)?.streamId === streamId),
      );
    }
    setDuration(null);
  };

  const choosePaper = (value: string | null) =>
    takePaper(value ?? '', papers.find((entry) => entry.id === value)?.streamId ?? null);

  // Switching how the paper is chosen keeps the other way's choice out of it.
  const chooseSource = (next: 'generate' | 'saved') => {
    setSource(next);
    if (next === 'generate') {
      takePaper(made?.id ?? '', made?.streamId ?? null);
      if (made) setCourseId(made.streamId);
    }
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
        {courses.length > 0 ? (
          <SegmentedControl
            label={t('paperSource')}
            value={source}
            onChange={(value) => chooseSource(value === 'saved' ? 'saved' : 'generate')}
          >
            <SegmentedControlItem value="generate" label={t('sourceGenerate')} />
            <SegmentedControlItem value="saved" label={t('sourceSaved')} />
          </SegmentedControl>
        ) : null}

        {source === 'saved' ? (
          papers.length > 0 ? (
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
          )
        ) : (
          <>
            {courses.length > 1 ? (
              <Selector
                label={t('courseLabel')}
                value={courseId}
                onChange={(value) => {
                  setCourseId(value);
                  // A paper of the other course is not this one's to replace.
                  setMade(null);
                  takePaper('', value);
                }}
                options={courses.map((entry) => ({value: entry.id, label: entry.label}))}
                width="100%"
              />
            ) : null}
            {course ? (
              <PaperGenerator
                key={course.id}
                course={course}
                kind="LIVE"
                title={title}
                replaces={made?.id}
                isDisabled={pending || Boolean(blocked)}
                onGenerated={(next) => {
                  setMade(next);
                  takePaper(next.id, next.streamId);
                  showToast({body: t('paperCreated', {count: next.questions})});
                  router.refresh();
                }}
              />
            ) : null}
            {made ? <DifficultyResult mix={made.mix} difficulty={made.difficulty} /> : null}
            {made && made.alsoInPractice > 0 ? (
              <Banner
                status="warning"
                collapsible={false}
                title={t('alsoInPractice', {count: made.alsoInPractice})}
                description={t('alsoInPracticeHelp')}
              />
            ) : null}
          </>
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
