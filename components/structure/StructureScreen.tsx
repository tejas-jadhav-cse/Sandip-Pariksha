'use client';

import {useEffect, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Heading} from '@astryxdesign/core/Heading';
import {IconButton} from '@astryxdesign/core/IconButton';
import {Link as AstryxLink} from '@astryxdesign/core/Link';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {HStack, Stack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import type {DropdownMenuOption} from '@astryxdesign/core/DropdownMenu';
import {ChevronDown, ChevronRight} from 'lucide-react';
import {useIsPhone} from '@/components/useIsPhone';
import type {StructureOutcome} from '@/lib/structure/service';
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
 * Each row shows at most one action — the "add" its level makes — and keeps
 * the rest (rename, publish or archive, delete; for a chapter, its roadmap
 * and its questions) behind an Astryx MoreMenu. Renaming is a dialog;
 * publishing or archiving a class or subject, which changes what every
 * student in it sees, asks first and says so. Classes and courses fold, and
 * the fold is remembered on this computer.
 *
 * Delete opens a dialog that counts what would go with it, refuses while
 * students or results hang off it, and wants the name typed (D-124, D-130).
 */

type Act = (action: StructureAction) => Promise<StructureOutcome>;

type Toggle = {level: 'class' | 'subject'; id: string; name: string; archived: boolean};

const COLLAPSED_KEY = 'structure.collapsed';

export function StructureScreen({view, act}: {view: StructureView; act: Act}) {
  const t = useTranslations('structure');
  const router = useRouter();
  const showToast = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<{
    level: StructureLevelCode;
    id: string;
    name: string;
  } | null>(null);
  const [toggling, setToggling] = useState<Toggle | null>(null);
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);
  const [collapsed, setCollapsed] = useCollapsed();

  const errorOf = (result: StructureOutcome): string =>
    result.ok ? '' : t(`error.${result.code}`, result.values ?? {});

  /** Runs one change and reports it: a toast on success, `onError` otherwise. */
  const run = (
    action: StructureAction,
    success: string,
    onError: (text: string) => void,
    onDone?: () => void,
  ) =>
    startTransition(async () => {
      let result: StructureOutcome;
      try {
        result = await act(action);
      } catch {
        onError(t('failed'));
        return;
      }
      if (!result.ok) {
        onError(errorOf(result));
        return;
      }
      showToast({body: success});
      onDone?.();
      router.refresh();
    });

  const openForm = (key: string) => {
    setFormError(null);
    setOpen(key);
  };

  /** Adds from an inline form: its error stays beside the form. */
  const add = (action: StructureAction, name: string) =>
    run(action, t('toast.added', {name}), setFormError, () => setOpen(null));

  const menu = (name: string, items: DropdownMenuOption[]) => (
    <MoreMenu
      label={t('moreFor', {name})}
      size="sm"
      alignment="end"
      isDisabled={pending}
      items={items}
    />
  );
  const renameItem = (level: StructureLevelCode, id: string, name: string) => ({
    label: t('rename'),
    onClick: () => setRenaming({level, id, name}),
  });
  const deleteItem = (target: DeleteTarget) => ({
    label: t('delete'),
    variant: 'destructive' as const,
    onClick: () => setDeleting(target),
  });

  const toggleFold = (id: string) =>
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const fold = (id: string, name: string) => (
    <IconButton
      variant="ghost"
      size="sm"
      label={collapsed.has(id) ? t('expand', {name}) : t('collapse', {name})}
      icon={
        collapsed.has(id) ? (
          <ChevronRight size={16} aria-hidden="true" />
        ) : (
          <ChevronDown size={16} aria-hidden="true" />
        )
      }
      onClick={() => toggleFold(id)}
    />
  );

  const everyFoldable = view.schools.flatMap((school) =>
    school.classes.flatMap((klass) => [klass.id, ...klass.courses.map((course) => course.id)]),
  );

  return (
    <PageFrame
      title={t('title')}
      subtitle={t('help')}
      actions={
        collapsed.size > 0 ? (
          <Button
            variant="secondary"
            label={t('expandAll')}
            onClick={() => setCollapsed(new Set<string>())}
          />
        ) : (
          <Button
            variant="secondary"
            label={t('collapseAll')}
            onClick={() => setCollapsed(new Set(everyFoldable))}
          />
        )
      }
    >
      {view.schools.map((school) => (
        <PageSection key={school.id} title={school.name}>
          <Card padding={2}>
            <VStack gap={0}>
              {school.classes.map((klass) => (
                <VStack key={klass.id} gap={0}>
                  <Row
                    depth={0}
                    fold={fold(klass.id, klass.name)}
                    label={
                      <>
                        <Text weight="semibold">{klass.name}</Text>
                        <Badge variant="neutral" label={t('class')} />
                        {klass.comingSoon ? (
                          <Badge variant="yellow" label={t('comingSoon')} />
                        ) : null}
                      </>
                    }
                    actions={menu(klass.name, [
                      renameItem('class', klass.id, klass.name),
                      {
                        label: klass.comingSoon ? t('publish') : t('archiveClass'),
                        onClick: () =>
                          setToggling({
                            level: 'class',
                            id: klass.id,
                            name: klass.name,
                            archived: !klass.comingSoon,
                          }),
                      },
                      ...(klass.canDelete
                        ? [
                            {type: 'divider' as const},
                            deleteItem({level: 'class', id: klass.id, label: klass.name}),
                          ]
                        : []),
                    ])}
                  />

                  {collapsed.has(klass.id) ? null : (
                    <>
                      {klass.courses.map((course) => (
                        <VStack key={course.id} gap={0}>
                          <Row
                            depth={1}
                            fold={fold(course.id, course.name)}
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
                                  variant="secondary"
                                  label={t('addSubject')}
                                  isDisabled={pending}
                                  onClick={() => openForm(`subject:${course.id}`)}
                                />
                                {menu(course.name, [
                                  renameItem('course', course.id, course.name),
                                  ...(course.canDelete
                                    ? [
                                        {type: 'divider' as const},
                                        deleteItem({
                                          level: 'course',
                                          id: course.id,
                                          label: `${klass.name} ${course.name}`,
                                        }),
                                      ]
                                    : []),
                                ])}
                              </>
                            }
                          />

                          {open === `subject:${course.id}` ? (
                            <AddForm
                              fields={[
                                {key: 'name', label: t('subjectName'), wide: true, required: true},
                                {key: 'code', label: t('codeOptional')},
                              ]}
                              submitLabel={t('addSubject')}
                              pending={pending}
                              error={formError}
                              onCancel={() => setOpen(null)}
                              onSubmit={(values) =>
                                add(
                                  {
                                    kind: 'addSubject',
                                    courseId: course.id,
                                    name: values.name ?? '',
                                    code: values.code,
                                  },
                                  values.name ?? '',
                                )
                              }
                            />
                          ) : null}

                          {collapsed.has(course.id)
                            ? null
                            : course.subjects.map((subject) => (
                                <VStack key={subject.id} gap={0}>
                                  <Row
                                    depth={2}
                                    label={
                                      <>
                                        <Text>{subject.name}</Text>
                                        <Badge variant="neutral" label={t('subject')} />
                                        {subject.archived ? (
                                          <Badge variant="neutral" label={t('archived')} />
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
                                          variant="secondary"
                                          label={t('addChapter')}
                                          isDisabled={pending}
                                          onClick={() => openForm(`chapter:${subject.id}`)}
                                        />
                                        {menu(subject.name, [
                                          renameItem('subject', subject.id, subject.name),
                                          {
                                            label: subject.archived ? t('restore') : t('archive'),
                                            onClick: () =>
                                              setToggling({
                                                level: 'subject',
                                                id: subject.id,
                                                name: subject.name,
                                                archived: !subject.archived,
                                              }),
                                          },
                                          ...(subject.canDelete
                                            ? [
                                                {type: 'divider' as const},
                                                deleteItem({
                                                  level: 'subject',
                                                  id: subject.id,
                                                  label: subject.name,
                                                }),
                                              ]
                                            : []),
                                        ])}
                                      </>
                                    }
                                  />

                                  {open === `chapter:${subject.id}` ? (
                                    <AddForm
                                      fields={[
                                        {
                                          key: 'number',
                                          label: t('chapterNumber'),
                                          narrow: true,
                                          required: true,
                                          range: [1, 99],
                                        },
                                        {
                                          key: 'name',
                                          label: t('chapterName'),
                                          wide: true,
                                          required: true,
                                        },
                                      ]}
                                      submitLabel={t('addChapter')}
                                      pending={pending}
                                      error={formError}
                                      onCancel={() => setOpen(null)}
                                      onSubmit={(values) =>
                                        add(
                                          {
                                            kind: 'addChapter',
                                            subjectId: subject.id,
                                            number: Number(values.number),
                                            name: values.name ?? '',
                                          },
                                          values.name ?? '',
                                        )
                                      }
                                    />
                                  ) : null}

                                  {subject.chapters.map((chapter) => {
                                    const bank = `/f/questions?course=${course.id}&chapter=${chapter.id}`;
                                    return (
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
                                              <AstryxLink href={bank} type="supporting">
                                                {t('questions', {count: chapter.counts.questions})}
                                              </AstryxLink>
                                            ) : null}
                                          </>
                                        }
                                        actions={menu(chapter.name, [
                                          {
                                            label: t('openRoadmap'),
                                            href: `/f/roadmaps?course=${course.id}`,
                                          },
                                          {label: t('openQuestions'), href: bank},
                                          {type: 'divider' as const},
                                          renameItem('chapter', chapter.id, chapter.name),
                                          ...(chapter.canDelete
                                            ? [
                                                deleteItem({
                                                  level: 'chapter',
                                                  id: chapter.id,
                                                  label: chapter.name,
                                                }),
                                              ]
                                            : []),
                                        ])}
                                      />
                                    );
                                  })}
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
                            onClick={() => openForm(`course:${klass.id}`)}
                          />
                        }
                      />

                      {open === `course:${klass.id}` ? (
                        <AddForm
                          fields={[
                            {key: 'name', label: t('courseName'), wide: true, required: true},
                            {key: 'code', label: t('courseCode'), required: true},
                          ]}
                          submitLabel={t('addCourse')}
                          pending={pending}
                          error={formError}
                          onCancel={() => setOpen(null)}
                          onSubmit={(values) =>
                            add(
                              {
                                kind: 'addCourse',
                                classId: klass.id,
                                name: values.name ?? '',
                                code: values.code ?? '',
                              },
                              values.name ?? '',
                            )
                          }
                        />
                      ) : null}
                    </>
                  )}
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
                    onClick={() => openForm(`class:${school.id}`)}
                  />
                }
              />

              {open === `class:${school.id}` ? (
                <AddForm
                  fields={[
                    {
                      key: 'number',
                      label: t('classNumber'),
                      narrow: true,
                      required: true,
                      range: [1, 20],
                    },
                    {key: 'name', label: t('className'), wide: true, required: true},
                  ]}
                  submitLabel={t('addClass')}
                  pending={pending}
                  error={formError}
                  onCancel={() => setOpen(null)}
                  onSubmit={(values) =>
                    add(
                      {
                        kind: 'addClass',
                        schoolId: school.id,
                        number: Number(values.number),
                        name: values.name ?? '',
                      },
                      values.name ?? '',
                    )
                  }
                />
              ) : null}
            </VStack>
          </Card>
        </PageSection>
      ))}

      {/* Mounted only while open: a closed Astryx Dialog keeps its content in
          the page, and a hidden form there would be the e2e specs' "last
          form" instead of the add form a teacher just opened. */}
      {renaming ? (
        <RenameDialog
          target={renaming}
          pending={pending}
          onClose={() => setRenaming(null)}
          onSave={(name, onError) =>
            run(
              {kind: 'rename', level: renaming.level, id: renaming.id, name},
              t('toast.renamed', {name}),
              onError,
              () => setRenaming(null),
            )
          }
        />
      ) : null}

      {/* Publishing or archiving changes what every student in it sees. */}
      <AlertDialog
        isOpen={toggling !== null}
        onOpenChange={(next) => (next ? undefined : setToggling(null))}
        title={toggling ? t(`confirm.${toggleKey(toggling)}.title`, {name: toggling.name}) : ''}
        description={
          toggling ? t(`confirm.${toggleKey(toggling)}.body`, {name: toggling.name}) : ''
        }
        actionLabel={toggling ? t(`confirm.${toggleKey(toggling)}.action`) : ''}
        actionVariant={toggling?.archived ? 'destructive' : 'primary'}
        cancelLabel={t('cancel')}
        isActionLoading={pending}
        onAction={() => {
          const target = toggling;
          if (!target) return;
          run(
            {kind: 'archive', level: target.level, id: target.id, archived: target.archived},
            t(`confirm.${toggleKey(target)}.done`, {name: target.name}),
            (text) => showToast({body: text, type: 'error'}),
            () => setToggling(null),
          );
        }}
      />

      <DeleteDialog
        target={deleting}
        onClose={() => setDeleting(null)}
        onDeleted={() => {
          showToast({body: t('toast.deleted', {name: deleting?.label ?? ''})});
          setDeleting(null);
          router.refresh();
        }}
      />
    </PageFrame>
  );
}

/** Which confirmation a publish/archive asks with. */
function toggleKey(
  toggle: Toggle,
): 'publishClass' | 'hideClass' | 'archiveSubject' | 'restoreSubject' {
  if (toggle.level === 'class') return toggle.archived ? 'hideClass' : 'publishClass';
  return toggle.archived ? 'archiveSubject' : 'restoreSubject';
}

/** Which classes and courses are folded, remembered on this computer. */
type CollapsedUpdate = Set<string> | ((current: Set<string>) => Set<string>);

function useCollapsed(): [Set<string>, (update: CollapsedUpdate) => void] {
  const [collapsed, setCollapsedState] = useState<Set<string>>(new Set());

  useEffect(() => {
    try {
      const saved = JSON.parse(window.localStorage.getItem(COLLAPSED_KEY) ?? '[]') as unknown;
      if (Array.isArray(saved)) setCollapsedState(new Set(saved.map(String)));
    } catch {
      // A broken entry means nothing is folded.
    }
  }, []);

  const setCollapsed = (update: CollapsedUpdate) =>
    setCollapsedState((current) => {
      const next = typeof update === 'function' ? update(current) : update;
      try {
        window.localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
      } catch {
        // Private browsing: the fold lasts until the page reloads.
      }
      return next;
    });

  return [collapsed, setCollapsed];
}

/** How far in each level of the tree sits: class, course, subject, chapter. */
const INDENT = [2, 5, 8, 10] as const;
/** The same on a phone, where every pixel of indent comes out of the label. */
const PHONE_INDENT = [1, 2, 3, 4] as const;

/**
 * One line of the tree: an optional fold toggle, what it is, then what can be
 * done to it on the right. The label and the actions are spans, so the row
 * stays the nearest block that holds both — the e2e specs find a row's
 * buttons that way. On a phone there is no room for both side by side, so the
 * actions go under the label and wrap.
 */
function Row({
  depth,
  fold,
  label,
  actions,
}: {
  depth: 0 | 1 | 2 | 3;
  fold?: React.ReactNode;
  label?: React.ReactNode;
  actions: React.ReactNode;
}) {
  const isPhone = useIsPhone();
  const labelSpan = label ? (
    <HStack as="span" gap={2} vAlign="center" wrap="wrap">
      {fold}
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
  required?: boolean;
  /** A whole number in this range, checked as it is typed. */
  range?: [number, number];
}

/**
 * The inline add form under the row it adds to. The first field takes focus;
 * a number field says at once when it is not a whole number in range (it
 * used to become 0 on the server); and a refusal shows here, beside the
 * fields, not in a banner at the top of the page.
 */
function AddForm({
  fields,
  submitLabel,
  pending,
  error,
  onSubmit,
  onCancel,
}: {
  fields: Field[];
  submitLabel: string;
  pending: boolean;
  error: string | null;
  onSubmit: (values: Record<string, string>) => void;
  onCancel: () => void;
}) {
  const t = useTranslations('structure');
  const [values, setValues] = useState<Record<string, string>>({});

  const problemOf = (field: Field): string | null => {
    const value = (values[field.key] ?? '').trim();
    if (!field.range || value === '') return null;
    const number = Number(value);
    return Number.isInteger(number) && number >= field.range[0] && number <= field.range[1]
      ? null
      : t('numberRange', {min: field.range[0], max: field.range[1]});
  };
  const isValid = fields.every(
    (field) =>
      problemOf(field) === null && (!field.required || (values[field.key] ?? '').trim() !== ''),
  );

  return (
    <Card variant="muted" padding={3}>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (isValid && !pending) onSubmit(values);
        }}
      >
        <Stack gap={3}>
          <HStack gap={2} vAlign="start" wrap="wrap">
            {fields.map((field, index) => {
              const problem = problemOf(field);
              return (
                <TextInput
                  key={field.key}
                  label={field.label}
                  size="sm"
                  width={field.narrow ? 110 : field.wide ? 280 : 180}
                  value={values[field.key] ?? ''}
                  inputMode={field.range ? 'numeric' : undefined}
                  hasAutoFocus={index === 0}
                  isRequired={field.required}
                  status={problem ? {type: 'error', message: problem} : undefined}
                  onChange={(value: string) => setValues((all) => ({...all, [field.key]: value}))}
                />
              );
            })}
          </HStack>
          {error ? <Banner status="error" collapsible={false} title={error} /> : null}
          <HStack gap={2}>
            <Button
              size="sm"
              variant="primary"
              type="submit"
              label={submitLabel}
              isLoading={pending}
              isDisabled={!isValid || pending}
            />
            <Button size="sm" variant="ghost" label={t('cancel')} onClick={onCancel} />
          </HStack>
        </Stack>
      </form>
    </Card>
  );
}

/** Rename, in a dialog instead of the browser's prompt box. */
function RenameDialog({
  target,
  pending,
  onClose,
  onSave,
}: {
  target: {level: StructureLevelCode; id: string; name: string} | null;
  pending: boolean;
  onClose: () => void;
  onSave: (name: string, onError: (text: string) => void) => void;
}) {
  const t = useTranslations('structure');
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(target?.name ?? '');
    setError(null);
  }, [target]);

  const trimmed = name.trim();
  const isValid = trimmed !== '' && trimmed !== target?.name;

  return (
    <Dialog
      isOpen={target !== null}
      onOpenChange={(next) => (next ? undefined : onClose())}
      purpose="form"
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (isValid && !pending) onSave(trimmed, setError);
        }}
      >
        <Stack gap={4} padding={1}>
          <Heading level={3}>
            {target ? t('renameTitle', {level: t(`level.${target.level}`), name: target.name}) : ''}
          </Heading>
          <TextInput
            label={t('renamePrompt')}
            value={name}
            onChange={setName}
            width="100%"
            hasAutoFocus
            isRequired
          />
          {error ? <Banner status="error" collapsible={false} title={error} /> : null}
          <HStack gap={2} hAlign="end">
            <Button variant="secondary" label={t('cancel')} onClick={onClose} />
            <Button
              variant="primary"
              type="submit"
              label={t('save')}
              isLoading={pending}
              isDisabled={!isValid || pending}
            />
          </HStack>
        </Stack>
      </form>
    </Dialog>
  );
}
