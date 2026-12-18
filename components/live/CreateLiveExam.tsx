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
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {List, ListItem} from '@astryxdesign/core/List';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {commitPaperAction, createLiveExamAction} from '@/app/f/live/actions';
import {BackLink} from '@/components/layout/BackLink';
import {PageFrame} from '@/components/layout/PageFrame';
import type {LiveRuleDefaults} from '@/lib/settings';
import type {BatchOption, PaperOption, UploadPreview} from './types';

/**
 * Scheduling a live exam (spec §12.3), on the Astryx settings template
 * (D-137): one scrolling form, each section a heading beside its fields.
 *
 * The paper is a FIXED one, picked or uploaded — never a generated draw.
 * Every student in the hall sits the same questions or it is not an exam,
 * and the §13.3 workbook is checked against the stream's blueprint before
 * anything is created, so "Q4 has nine questions, the board wants ten" is
 * caught here rather than in the hall.
 */

export function CreateLiveExam({
  papers,
  batches,
  defaults,
}: {
  papers: PaperOption[];
  batches: BatchOption[];
  /** The super admin's starting values (`/sa/integrity`). */
  defaults: LiveRuleDefaults;
}) {
  const t = useTranslations('live');
  const back = useTranslations('back');
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const [title, setTitle] = useState('');
  const [paperId, setPaperId] = useState(papers[0]?.id ?? '');
  const [chosenBatches, setChosenBatches] = useState<string[]>([]);
  const [scheduledAt, setScheduledAt] = useState<ISODateTimeString | undefined>(defaultSchedule);
  const [problem, setProblem] = useState<string | null>(null);

  const [rules, setRules] = useState<LiveRuleDefaults>({...defaults});

  const [file, setFile] = useState<File | null>(null);
  const [upload, setUpload] = useState<UploadPreview | null>(null);
  const [uploading, setUploading] = useState(false);
  const paper = papers.find((entry) => entry.id === paperId) ?? null;

  const uploadPaper = async (chosen: File) => {
    setProblem(null);
    setUploading(true);
    try {
      const body = new FormData();
      body.append('file', chosen);
      const response = await fetch('/api/papers/upload', {method: 'POST', body});
      const result = (await response.json()) as UploadPreview & {ok: boolean; message?: string};

      if (!result.ok) {
        setProblem(result.message ?? t('uploadFailed'));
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
        setProblem(result.message);
        return;
      }
      discardUpload();
      // The new paper is now pickable; reloading brings it into the list.
      router.refresh();
      setPaperId(result.paperId);
    });
  };

  const create = () => {
    setProblem(null);
    startTransition(async () => {
      const outcome = await createLiveExamAction({
        title: title.trim() || paper?.title || t('untitled'),
        paperId,
        batchIds: chosenBatches,
        scheduledAt: new Date(scheduledAt ?? defaultSchedule()).toISOString(),
        rules,
      });

      if (!outcome.ok) {
        setProblem(t(`createFailed.${outcome.reason}`));
        return;
      }
      router.push(`/f/live/${outcome.id}`);
    });
  };

  return (
    <PageFrame
      width="wide"
      before={<BackLink href="/f/live" label={back('liveExams')} />}
      title={t('createTitle')}
      subtitle={t('createSubtitle')}
    >
      {/* --- The paper ------------------------------------------------- */}
      <FormSection title={t('paperSection')} description={t('paperHelp')}>
        {papers.length > 0 ? (
          <Selector
            label={t('paperLabel')}
            value={paperId}
            onChange={(value: string) => setPaperId(value)}
            options={papers.map((entry) => ({
              value: entry.id,
              label: `${entry.title} · ${entry.streamName} · ${entry.totalMarks} marks`,
            }))}
            width="100%"
          />
        ) : (
          <Text color="secondary">{t('noPapers')}</Text>
        )}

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
                  variant={upload.valid ? 'success' : 'error'}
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
                        variant={section.ok ? 'success' : 'error'}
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
                  variant="primary"
                  label={t('createPaper')}
                  isDisabled={!upload.valid || pending}
                  onClick={createFromUpload}
                />
                <Button
                  variant="secondary"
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
        />
        {batches.length === 0 ? (
          <VStack gap={1}>
            <Text type="label">{t('batchesLabel')}</Text>
            <Text color="secondary">{t('noBatches')}</Text>
          </VStack>
        ) : (
          <CheckboxList
            label={t('batchesLabel')}
            value={chosenBatches}
            onChange={setChosenBatches}
            isRequired
          >
            {batches.map((batch) => (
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

        <HStack>
          <Button
            variant="primary"
            size="lg"
            label={t('createExam')}
            isDisabled={pending || !paperId || chosenBatches.length === 0 || !scheduledAt}
            onClick={create}
          />
        </HStack>
      </FormSection>
    </PageFrame>
  );
}

/**
 * One section of the form, as the settings template lays it out: the heading
 * and what it is for in the first column, the fields in the second, and the
 * third left empty so the fields keep a readable width.
 */
function FormSection({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: React.ReactNode;
}) {
  return (
    <Grid columns={{minWidth: 320, max: 3}} gap={10}>
      <VStack gap={1}>
        <Heading level={3} accessibilityLevel={2}>
          {title}
        </Heading>
        <Text type="supporting" color="secondary">
          {description}
        </Text>
      </VStack>
      <VStack gap={4}>{children}</VStack>
    </Grid>
  );
}

/** Tomorrow morning, which is when a mock usually runs. */
function defaultSchedule(): ISODateTimeString {
  const when = new Date();
  when.setDate(when.getDate() + 1);
  when.setHours(10, 15, 0, 0);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}T${pad(when.getHours())}:${pad(when.getMinutes())}` as ISODateTimeString;
}
