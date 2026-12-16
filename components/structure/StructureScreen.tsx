'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {DeleteDialog, type DeleteTarget} from './DeleteDialog';
import styles from './StructureScreen.module.css';
import type {StructureAction, StructureLevelCode, StructureView} from './types';

/**
 * School › Class › Course › Subject › Chapter (M10A §7.0).
 *
 * Structure comes first, so this is the screen a teacher opens before
 * anything else exists: a roadmap, a question and a paper all hang off a
 * subject, and a subject has to be made before any of them can be.
 *
 * Delete is offered on what this person added (D-124) and opens a dialog
 * that counts what would go with it, refuses while students or results hang
 * off it, and wants the name typed. Archive is still the gentler answer: it
 * hides a thing from students and leaves everything where it was.
 */

export function StructureScreen({
  view,
  act,
}: {
  view: StructureView;
  act: (action: StructureAction) => Promise<{ok: boolean; message?: string}>;
}) {
  const t = useTranslations('structure');
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);

  const deleteButton = (target: DeleteTarget) => (
    <Button
      size="sm"
      variant="ghost"
      label={t('delete')}
      isDisabled={pending}
      onClick={() => setDeleting(target)}
    />
  );

  const run = (action: StructureAction) => {
    setError(null);
    startTransition(async () => {
      const result = await act(action);
      if (!result.ok) setError(result.message ?? t('failed'));
      else setOpen(null);
      router.refresh();
    });
  };

  const rename = (level: StructureLevelCode, id: string, current: string) => {
    const next = window.prompt(t('renamePrompt'), current);
    if (next && next.trim() && next !== current) {
      run({kind: 'rename', level, id, name: next.trim()});
    }
  };

  return (
    <Stack gap={4} className={styles.page}>
      <Stack gap={1}>
        <Heading level={1}>{t('title')}</Heading>
        <Text color="secondary">{t('help')}</Text>
      </Stack>

      {error ? <Banner status="error" collapsible={false} title={error} /> : null}

      {view.schools.map((school) => (
        <Card key={school.id} padding={4}>
          <Stack gap={3}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Heading level={2}>{school.name}</Heading>
              <Badge variant="neutral" label={t('school')} />
            </HStack>

            <div className={styles.tree}>
              {school.classes.map((klass) => (
                <div key={klass.id}>
                  <div className={styles.row}>
                    <span className={styles.label}>
                      <Text weight="semibold">{klass.name}</Text>
                      <Badge variant="neutral" label={t('class')} />
                      {klass.comingSoon ? (
                        <Badge variant="warning" label={t('comingSoon')} />
                      ) : null}
                    </span>
                    <span className={styles.actions}>
                      <Button
                        size="sm"
                        variant="ghost"
                        label={t('rename')}
                        isDisabled={pending}
                        onClick={() => rename('class', klass.id, klass.name)}
                      />
                      <Button
                        size="sm"
                        variant="ghost"
                        label={klass.comingSoon ? t('publish') : t('archive')}
                        isDisabled={pending}
                        onClick={() =>
                          run({
                            kind: 'archive',
                            level: 'class',
                            id: klass.id,
                            archived: !klass.comingSoon,
                          })
                        }
                      />
                      {klass.canDelete
                        ? deleteButton({level: 'class', id: klass.id, label: klass.name})
                        : null}
                    </span>
                  </div>

                  {klass.courses.map((course) => (
                    <div key={course.id}>
                      <div className={styles.row} style={{paddingLeft: 'var(--spacing-6)'}}>
                        <span className={styles.label}>
                          <Text>{course.name}</Text>
                          <span className={styles.mono}>{course.code}</span>
                          <Badge variant="neutral" label={t('course')} />
                          {course.students > 0 ? (
                            <Text type="supporting" color="secondary">
                              {t('students', {count: course.students})}
                            </Text>
                          ) : null}
                        </span>
                        <span className={styles.actions}>
                          <Button
                            size="sm"
                            variant="ghost"
                            label={t('rename')}
                            isDisabled={pending}
                            onClick={() => rename('course', course.id, course.name)}
                          />
                          <Button
                            size="sm"
                            variant="ghost"
                            label={t('addSubject')}
                            isDisabled={pending}
                            onClick={() => setOpen(`subject:${course.id}`)}
                          />
                          {course.canDelete
                            ? deleteButton({
                                level: 'course',
                                id: course.id,
                                label: `${klass.name} ${course.name}`,
                              })
                            : null}
                        </span>
                      </div>

                      {open === `subject:${course.id}` ? (
                        <AddForm
                          fields={[
                            {key: 'name', label: t('subjectName'), wide: true},
                            {key: 'code', label: t('codeOptional')},
                          ]}
                          submitLabel={t('addSubject')}
                          pending={pending}
                          onCancel={() => setOpen(null)}
                          onSubmit={(values) =>
                            run({
                              kind: 'addSubject',
                              courseId: course.id,
                              name: values.name ?? '',
                              code: values.code,
                            })
                          }
                        />
                      ) : null}

                      {course.subjects.map((subject) => (
                        <div key={subject.id}>
                          <div className={styles.row} style={{paddingLeft: 'var(--spacing-10)'}}>
                            <span className={styles.label}>
                              <Text>{subject.name}</Text>
                              <Badge variant="neutral" label={t('subject')} />
                              {subject.archived ? (
                                <Badge variant="warning" label={t('archived')} />
                              ) : null}
                              {!subject.hasBlueprint ? (
                                <Text type="supporting" color="secondary">
                                  {t('noBlueprint')}
                                </Text>
                              ) : null}
                            </span>
                            <span className={styles.actions}>
                              <Button
                                size="sm"
                                variant="ghost"
                                label={t('rename')}
                                isDisabled={pending}
                                onClick={() => rename('subject', subject.id, subject.name)}
                              />
                              <Button
                                size="sm"
                                variant="ghost"
                                label={t('addChapter')}
                                isDisabled={pending}
                                onClick={() => setOpen(`chapter:${subject.id}`)}
                              />
                              <Button
                                size="sm"
                                variant="ghost"
                                label={subject.archived ? t('restore') : t('archive')}
                                isDisabled={pending}
                                onClick={() =>
                                  run({
                                    kind: 'archive',
                                    level: 'subject',
                                    id: subject.id,
                                    archived: !subject.archived,
                                  })
                                }
                              />
                              {subject.canDelete
                                ? deleteButton({
                                    level: 'subject',
                                    id: subject.id,
                                    label: subject.name,
                                  })
                                : null}
                            </span>
                          </div>

                          {open === `chapter:${subject.id}` ? (
                            <AddForm
                              fields={[
                                {key: 'number', label: t('chapterNumber'), narrow: true},
                                {key: 'name', label: t('chapterName'), wide: true},
                              ]}
                              submitLabel={t('addChapter')}
                              pending={pending}
                              onCancel={() => setOpen(null)}
                              onSubmit={(values) =>
                                run({
                                  kind: 'addChapter',
                                  subjectId: subject.id,
                                  number: Number(values.number ?? 0),
                                  name: values.name ?? '',
                                })
                              }
                            />
                          ) : null}

                          {subject.chapters.map((chapter) => (
                            <div
                              key={chapter.id}
                              className={styles.row}
                              style={{paddingLeft: 'var(--spacing-12)'}}
                            >
                              <span className={styles.label}>
                                <Text type="supporting">
                                  {chapter.number}. {chapter.name}
                                </Text>
                                <span className={styles.mono}>{chapter.code}</span>
                                {chapter.counts.questions > 0 ? (
                                  <Text type="supporting" color="secondary">
                                    {t('questions', {count: chapter.counts.questions})}
                                  </Text>
                                ) : null}
                              </span>
                              <span className={styles.actions}>
                                <Button
                                  size="sm"
                                  variant="ghost"
                                  label={t('rename')}
                                  isDisabled={pending}
                                  onClick={() => rename('chapter', chapter.id, chapter.name)}
                                />
                                {chapter.canDelete
                                  ? deleteButton({
                                      level: 'chapter',
                                      id: chapter.id,
                                      label: chapter.name,
                                    })
                                  : null}
                              </span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                  ))}

                  <div className={styles.row} style={{paddingLeft: 'var(--spacing-6)'}}>
                    <Button
                      size="sm"
                      variant="secondary"
                      label={t('addCourse')}
                      isDisabled={pending}
                      onClick={() => setOpen(`course:${klass.id}`)}
                    />
                  </div>

                  {open === `course:${klass.id}` ? (
                    <AddForm
                      fields={[
                        {key: 'name', label: t('courseName'), wide: true},
                        {key: 'code', label: t('courseCode')},
                      ]}
                      submitLabel={t('addCourse')}
                      pending={pending}
                      onCancel={() => setOpen(null)}
                      onSubmit={(values) =>
                        run({
                          kind: 'addCourse',
                          classId: klass.id,
                          name: values.name ?? '',
                          code: values.code ?? '',
                        })
                      }
                    />
                  ) : null}
                </div>
              ))}

              <div className={styles.row}>
                <Button
                  size="sm"
                  variant="secondary"
                  label={t('addClass')}
                  isDisabled={pending}
                  onClick={() => setOpen(`class:${school.id}`)}
                />
              </div>

              {open === `class:${school.id}` ? (
                <AddForm
                  fields={[
                    {key: 'number', label: t('classNumber'), narrow: true},
                    {key: 'name', label: t('className'), wide: true},
                  ]}
                  submitLabel={t('addClass')}
                  pending={pending}
                  onCancel={() => setOpen(null)}
                  onSubmit={(values) =>
                    run({
                      kind: 'addClass',
                      schoolId: school.id,
                      number: Number(values.number ?? 0),
                      name: values.name ?? '',
                    })
                  }
                />
              ) : null}
            </div>
          </Stack>
        </Card>
      ))}

      <DeleteDialog
        target={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => {
          setDeleting(null);
          router.refresh();
        }}
      />
    </Stack>
  );
}

interface Field {
  key: string;
  label: string;
  narrow?: boolean;
  wide?: boolean;
}

function AddForm({
  fields,
  submitLabel,
  pending,
  onSubmit,
  onCancel,
}: {
  fields: Field[];
  submitLabel: string;
  pending: boolean;
  onSubmit: (values: Record<string, string>) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('structure');
  const [values, setValues] = useState<Record<string, string>>({});

  return (
    <form
      className={styles.addRow}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit(values);
      }}
    >
      {fields.map((field) => (
        <span
          key={field.key}
          className={field.narrow ? styles.narrow : field.wide ? styles.wide : undefined}
        >
          <TextInput
            label={field.label}
            size="sm"
            value={values[field.key] ?? ''}
            inputMode={field.narrow ? 'numeric' : undefined}
            onChange={(value: string) => setValues((all) => ({...all, [field.key]: value}))}
          />
        </span>
      ))}
      <Button size="sm" variant="primary" type="submit" label={submitLabel} isDisabled={pending} />
      <Button size="sm" variant="ghost" label={t('cancel')} onClick={onCancel} />
    </form>
  );
}
