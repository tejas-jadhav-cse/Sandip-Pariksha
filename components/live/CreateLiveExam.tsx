'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {commitPaperAction, createLiveExamAction} from '@/app/f/live/actions';
import {BackButton} from '@/components/shell/BackButton';
import styles from './Live.module.css';
import type {LiveRuleDefaults} from '@/lib/settings';
import type {BatchOption, PaperOption, UploadPreview} from './types';

/**
 * Scheduling a live exam (spec §12.3).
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
  const [scheduledAt, setScheduledAt] = useState(defaultSchedule());
  const [problem, setProblem] = useState<string | null>(null);

  const [rules, setRules] = useState<LiveRuleDefaults>({...defaults});

  const [upload, setUpload] = useState<UploadPreview | null>(null);
  const [uploading, setUploading] = useState(false);
  const paper = papers.find((entry) => entry.id === paperId) ?? null;

  const uploadPaper = async (file: File) => {
    setProblem(null);
    setUploading(true);
    try {
      const body = new FormData();
      body.append('file', file);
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

  const createFromUpload = () => {
    if (!upload) return;
    setProblem(null);
    startTransition(async () => {
      const result = await commitPaperAction(upload.id);
      if (!result.ok) {
        setProblem(result.message);
        return;
      }
      setUpload(null);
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
        scheduledAt: new Date(scheduledAt).toISOString(),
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
    <Stack gap={5} className={styles.form}>
      <Stack gap={1}>
        <HStack gap={3} vAlign="center" wrap="wrap">
          <BackButton href="/f/live" label={back('liveExams')} />
          <Heading level={1}>{t('createTitle')}</Heading>
        </HStack>
        <Text color="secondary">{t('createSubtitle')}</Text>
      </Stack>

      <Card padding={5}>
        <Stack gap={4}>
          <Heading level={2}>{t('paperSection')}</Heading>

          {papers.length > 0 ? (
            <Selector
              label={t('paperLabel')}
              value={paperId}
              onChange={(value: string) => setPaperId(value)}
              options={papers.map((entry) => ({
                value: entry.id,
                label: `${entry.title} · ${entry.streamName} · ${entry.totalMarks} marks`,
              }))}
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

          <Stack gap={2}>
            <Text type="supporting" color="secondary">
              {t('orUpload')}
            </Text>
            <input
              type="file"
              aria-label={t('orUpload')}
              accept=".xlsx,.xls"
              disabled={uploading || pending}
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void uploadPaper(file);
              }}
            />
          </Stack>

          {upload ? (
            <Card padding={4}>
              <Stack gap={3}>
                <HStack gap={2} vAlign="center" wrap="wrap">
                  <Heading level={3}>{upload.title || t('untitled')}</Heading>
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

                <Stack gap={0}>
                  {upload.sections.map((section) => (
                    <div key={section.section} className={styles.sectionCheck}>
                      <Text type="supporting">{section.section}</Text>
                      <Text
                        type="supporting"
                        weight="semibold"
                        color={section.ok ? 'primary' : 'secondary'}
                      >
                        {t('sectionCheck', {found: section.found, expected: section.expected})}
                      </Text>
                    </div>
                  ))}
                </Stack>

                <HStack gap={2}>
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
                    onClick={() => setUpload(null)}
                  />
                </HStack>
              </Stack>
            </Card>
          ) : null}
        </Stack>
      </Card>

      <Card padding={5}>
        <Stack gap={4}>
          <Heading level={2}>{t('whenSection')}</Heading>

          <div className={styles.twoUp}>
            <TextInput
              label={t('titleLabel')}
              value={title}
              onChange={(value: string) => setTitle(value)}
              placeholder={paper?.title ?? ''}
            />
            {/* Astryx has no date-and-time input, and this is the one field
                where a native picker is worth more than a matching one. */}
            <Stack gap={1}>
              <Text type="label" as="label" id="live-scheduled-label">
                {t('scheduledLabel')}
              </Text>
              <input
                className={styles.dateInput}
                type="datetime-local"
                aria-labelledby="live-scheduled-label"
                value={scheduledAt}
                onChange={(event) => setScheduledAt(event.target.value)}
              />
            </Stack>
          </div>

          <Stack gap={2}>
            <Text weight="medium">{t('batchesLabel')}</Text>
            {batches.length === 0 ? (
              <Text color="secondary">{t('noBatches')}</Text>
            ) : (
              <Stack gap={1}>
                {batches.map((batch) => (
                  <CheckboxInput
                    key={batch.id}
                    label={`${batch.name} · ${t('studentCount', {count: batch.students})}`}
                    value={chosenBatches.includes(batch.id)}
                    onChange={() =>
                      setChosenBatches((all) =>
                        all.includes(batch.id)
                          ? all.filter((id) => id !== batch.id)
                          : [...all, batch.id],
                      )
                    }
                  />
                ))}
              </Stack>
            )}
          </Stack>
        </Stack>
      </Card>

      <Card padding={5}>
        <Stack gap={3}>
          <Heading level={2}>{t('rulesSection')}</Heading>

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
        </Stack>
      </Card>

      {problem ? <Banner status="error" collapsible={false} title={problem} /> : null}

      <HStack gap={2}>
        <Button
          variant="primary"
          size="lg"
          label={t('createExam')}
          isDisabled={pending || !paperId || chosenBatches.length === 0}
          onClick={create}
        />
      </HStack>
    </Stack>
  );
}

/** Tomorrow morning, which is when a mock usually runs. */
function defaultSchedule(): string {
  const when = new Date();
  when.setDate(when.getDate() + 1);
  when.setHours(10, 15, 0, 0);
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${when.getFullYear()}-${pad(when.getMonth() + 1)}-${pad(when.getDate())}T${pad(when.getHours())}:${pad(when.getMinutes())}`;
}
