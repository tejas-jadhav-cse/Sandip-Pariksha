'use client';

import {useEffect, useState, useTransition} from 'react';
import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Heading} from '@astryxdesign/core/Heading';
import {Link} from '@astryxdesign/core/Link';
import {List, ListItem} from '@astryxdesign/core/List';
import {Skeleton} from '@astryxdesign/core/Skeleton';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {
  deleteChapter,
  deleteClass,
  deleteCourse,
  deleteSubject,
  structureDeleteImpact,
} from '@/app/f/structure/actions';
import type {DeleteCounts, DeleteImpact, DeleteLevel} from '@/lib/structure/delete';

/**
 * "Delete 12th Science?" (D-124).
 *
 * Opens on what the delete would take with it, counted from the database as
 * it is now. A delete that would take a student or anybody's results is
 * refused, and the dialog says why and where to go. Otherwise the name has to
 * be typed before Delete wakes up — "This can't be undone" is only worth
 * something when it costs a moment to get past.
 */

export interface DeleteTarget {
  level: DeleteLevel;
  id: string;
  label: string;
}

const DELETE = {
  class: deleteClass,
  course: deleteCourse,
  subject: deleteSubject,
  chapter: deleteChapter,
} as const;

/** The order a teacher reads the impact in: the tree first, then what hangs off it. */
const COUNT_ORDER: (keyof DeleteCounts)[] = [
  'courses',
  'subjects',
  'chapters',
  'concepts',
  'questions',
  'roadmaps',
  'papers',
  'testSeries',
  'practiceSessions',
  'batches',
];

type Problem = 'forbidden' | 'gone' | 'confirm' | 'failed' | null;

export function DeleteDialog({
  target,
  onClose,
  onDeleted,
}: {
  target: DeleteTarget | null;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const t = useTranslations('structure');
  const [impact, setImpact] = useState<DeleteImpact | null>(null);
  const [problem, setProblem] = useState<Problem>(null);
  const [typed, setTyped] = useState('');
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    setImpact(null);
    setProblem(null);
    setTyped('');
    if (!target) return;
    let live = true;
    void structureDeleteImpact(target.level, target.id).then((result) => {
      if (!live) return;
      if ('ok' in result) setProblem(result.reason === 'gone' ? 'gone' : 'forbidden');
      else setImpact(result);
    });
    return () => {
      live = false;
    };
  }, [target]);

  if (!target) return null;

  const label = impact?.label ?? target.label;
  const counts = impact
    ? COUNT_ORDER.filter((key) => impact.counts[key] > 0).map((key) => ({
        key,
        text: t(`impact.${key}`, {count: impact.counts[key]}),
      }))
    : [];
  const canDelete = impact !== null && !impact.isBlocked && typed.trim() === label && !pending;

  const confirm = () =>
    startTransition(async () => {
      const outcome = await DELETE[target.level](target.id, typed);
      if (outcome.ok) {
        onDeleted();
        return;
      }
      if (outcome.reason === 'blocked') setImpact(outcome.impact);
      else setProblem(outcome.reason);
    });

  return (
    <Dialog
      isOpen
      onOpenChange={(isOpen) => {
        if (!isOpen) onClose();
      }}
      purpose="form"
      width={520}
    >
      <Stack gap={4} data-testid="structure-delete-dialog">
        <Heading level={3}>{t('deleteTitle', {name: label})}</Heading>

        {/* What else goes fades in over its skeleton (D-154). */}
        <Stack gap={4} className="motion-swap">
          {problem === 'forbidden' || problem === 'gone' ? (
            <Banner status="error" collapsible={false} title={t(`deleteProblem.${problem}`)} />
          ) : !impact ? (
            <Stack gap={2} aria-busy="true">
              <Skeleton height={16} />
              <Skeleton height={16} width="70%" />
            </Stack>
          ) : (
            <>
              {counts.length > 0 ? (
                <Stack gap={1}>
                  <Text weight="semibold">{t('deleteAlso')}</Text>
                  <Stack data-testid="delete-impact">
                    <List listStyle="disc" density="compact" edge="flush">
                      {counts.map((count) => (
                        <ListItem key={count.key} label={count.text} />
                      ))}
                    </List>
                  </Stack>
                </Stack>
              ) : (
                <Text color="secondary">{t('deleteNothingElse')}</Text>
              )}

              {impact.isBlocked ? <Blockers impact={impact} /> : null}
            </>
          )}
        </Stack>

        <Text weight="semibold">{t('cantUndo')}</Text>

        <TextInput
          label={t('typeToConfirm', {name: label})}
          value={typed}
          onChange={setTyped}
          isDisabled={!impact || impact.isBlocked}
          width="100%"
        />

        {problem === 'confirm' || problem === 'failed' ? (
          <Banner status="error" collapsible={false} title={t(`deleteProblem.${problem}`)} />
        ) : null}

        <HStack gap={2} hAlign="end">
          <Button variant="secondary" label={t('cancel')} onClick={onClose} />
          <Button
            variant="destructive"
            label={t('deleteConfirm')}
            isDisabled={!canDelete}
            isLoading={pending}
            onClick={confirm}
          />
        </HStack>
      </Stack>
    </Dialog>
  );
}

/** Why it cannot go yet, each with a link to where it can be dealt with. */
function Blockers({impact}: {impact: DeleteImpact}) {
  const t = useTranslations('structure');
  const {blockers} = impact;
  const level = t(`level.${impact.level}`);
  const lines: {key: string; text: string; href: string; link: string}[] = [];

  if (blockers.students > 0) {
    lines.push({
      key: 'students',
      text: t('blocked.students', {count: blockers.students, name: impact.label}),
      href: impact.courseId ? `/f/students?course=${impact.courseId}` : '/f/students',
      link: t('blocked.openStudents'),
    });
  }
  if (blockers.submittedPapers > 0 || blockers.liveExams > 0) {
    lines.push({
      key: 'results',
      text: t('blocked.results', {
        level,
        papers: blockers.submittedPapers,
        live: blockers.liveExams,
      }),
      href: blockers.liveExams > 0 ? '/f/live' : '/f/papers',
      link: blockers.liveExams > 0 ? t('blocked.openLive') : t('blocked.openPapers'),
    });
  }
  if (blockers.papersInProgress > 0) {
    lines.push({
      key: 'progress',
      text: t('blocked.inProgress', {count: blockers.papersInProgress}),
      href: '/f/live',
      link: t('blocked.openLive'),
    });
  }
  if (blockers.sharedPapers > 0) {
    lines.push({
      key: 'shared',
      text: t('blocked.shared', {count: blockers.sharedPapers}),
      href: '/f/papers',
      link: t('blocked.openPapers'),
    });
  }

  return (
    <Banner status="error" collapsible={false} title={t('blocked.title')}>
      <Stack gap={2} data-testid="delete-blockers">
        {lines.map((line) => (
          <Stack key={line.key} gap={0}>
            <Text>{line.text}</Text>
            <Link href={line.href}>{line.link}</Link>
          </Stack>
        ))}
      </Stack>
    </Banner>
  );
}
