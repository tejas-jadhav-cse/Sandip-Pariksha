'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {DeleteDialog, type DeleteTarget} from './DeleteDialog';
import {PageFrame, PageSection} from '@/components/layout/PageFrame';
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
    <PageFrame title={t('title')} subtitle={t('help')}>
      {error ? <Banner status="error" collapsible={false} title={error} /> : null}

      {view.schools.map((school) => (
        <PageSection key={school.id} title={school.name}>
          <Card padding={2}>
            <VStack gap={0}>
              {school.classes.map((klass) => (
                <VStack key={klass.id} gap={0}>
                  <Row
                    depth={0}
                    label={
                      <>
                        <Text weight="semibold">{klass.name}</Text>
                        <Badge variant="neutral" label={t('class')} />
                        {klass.comingSoon ? (
                          <Badge variant="warning" label={t('comingSoon')} />
                        ) : null}
                      </>
                    }
                    actions={
                      <>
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
                      </>
                    }
                  />

                  {klass.courses.map((course) => (
                    <VStack key={course.id} gap={0}>
                      <Row
                        depth={1}
                        label={
                          <>
                            <Text>{course.name}</Text>
                            <Text type="code" color="secondary">
                              {course.code}
                            </Text>
                            <Badge variant="neutral" label={t('course')} />
                            {course.students > 0 ? (
                              <Text type="supporting" color="secondary">
                                {t('students', {count: course.students})}
                              </Text>
                            ) : null}
                          </>
                        }
                        actions={
                          <>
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
                          </>
                        }
                      />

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
                        <VStack key={subject.id} gap={0}>
                          <Row
                            depth={2}
                            label={
                              <>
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
                              </>
                            }
                            actions={
                              <>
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
                              </>
                            }
                          />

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
                            <Row
                              key={chapter.id}
                              depth={3}
                              label={
                                <>
                                  <Text type="supporting">
                                    {chapter.number}. {chapter.name}
                                  </Text>
                                  <Text type="code" color="secondary">
                                    {chapter.code}
                                  </Text>
                                  {chapter.counts.questions > 0 ? (
                                    <Text type="supporting" color="secondary">
                                      {t('questions', {count: chapter.counts.questions})}
                                    </Text>
                                  ) : null}
                                </>
                              }
                              actions={
                                <>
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
                                </>
                              }
                            />
                          ))}
                        </VStack>
                      ))}
                    </VStack>
                  ))}

                  <Row
                    depth={1}
                    actions={
                      <Button
                        size="sm"
                        variant="secondary"
                        label={t('addCourse')}
                        isDisabled={pending}
                        onClick={() => setOpen(`course:${klass.id}`)}
                      />
                    }
                  />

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
                </VStack>
              ))}

              <Row
                depth={0}
                actions={
                  <Button
                    size="sm"
                    variant="secondary"
                    label={t('addClass')}
                    isDisabled={pending}
                    onClick={() => setOpen(`class:${school.id}`)}
                  />
                }
              />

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
            </VStack>
          </Card>
        </PageSection>
      ))}

      <DeleteDialog
        target={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => {
          setDeleting(null);
          router.refresh();
        }}
      />
    </PageFrame>
  );
}

/** How far in each level of the tree sits: class, course, subject, chapter. */
const INDENT = [2, 5, 8, 10] as const;
/** The same on a phone, where every pixel of indent comes out of the label. */
const PHONE_INDENT = [1, 2, 3, 4] as const;

/**
 * One line of the tree: what it is on the left, what can be done to it on the
 * right. The label and the actions are spans, so the row stays the nearest
 * block that holds both — the e2e specs find a row's buttons that way. On a
 * phone there is no room for both side by side, so the actions go under the
 * label and wrap.
 */
function Row({
  depth,
  label,
  actions,
}: {
  depth: 0 | 1 | 2 | 3;
  label?: React.ReactNode;
  actions: React.ReactNode;
}) {
  const isPhone = useMediaQuery('(max-width: 767px)');
  const labelSpan = label ? (
    <HStack as="span" gap={2} vAlign="center" wrap="wrap">
      {label}
    </HStack>
  ) : null;
  const actionSpan = (
    <HStack as="span" gap={2} vAlign="center" wrap="wrap">
      {actions}
    </HStack>
  );

  if (isPhone) {
    return (
      <VStack
        gap={1}
        paddingBlock={2}
        paddingInlineStart={PHONE_INDENT[depth]}
        paddingInlineEnd={1}
      >
        {labelSpan}
        {actionSpan}
      </VStack>
    );
  }

  return (
    <HStack
      gap={3}
      vAlign="center"
      minHeight={44}
      paddingBlock={1}
      paddingInlineStart={INDENT[depth]}
      paddingInlineEnd={2}
    >
      <StackItem as="span" size="fill">
        {labelSpan}
      </StackItem>
      {actionSpan}
    </HStack>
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
    <Card variant="muted" padding={3}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          onSubmit(values);
        }}
      >
        <HStack gap={2} vAlign="end" wrap="wrap">
          {fields.map((field) => (
            <TextInput
              key={field.key}
              label={field.label}
              size="sm"
              width={field.narrow ? 110 : field.wide ? 280 : 180}
              value={values[field.key] ?? ''}
              inputMode={field.narrow ? 'numeric' : undefined}
              onChange={(value: string) => setValues((all) => ({...all, [field.key]: value}))}
            />
          ))}
          <Button
            size="sm"
            variant="primary"
            type="submit"
            label={submitLabel}
            isDisabled={pending}
          />
          <Button size="sm" variant="ghost" label={t('cancel')} onClick={onCancel} />
        </HStack>
      </form>
    </Card>
  );
}
