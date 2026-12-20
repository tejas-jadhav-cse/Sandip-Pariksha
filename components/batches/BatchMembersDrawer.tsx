'use client';

import {useCallback, useEffect, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Drawer} from '@astryxdesign/core/Drawer';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {List, ListItem} from '@astryxdesign/core/List';
import {MultiSelector} from '@astryxdesign/core/MultiSelector';
import {Skeleton} from '@astryxdesign/core/Skeleton';
import {HStack, Stack, StackItem} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {useToast} from '@astryxdesign/core/Toast';
import {
  type BatchActionState,
  type BatchMemberView,
  addBatchMembersAction,
  batchMembersAction,
  removeBatchMembersAction,
} from '@/app/f/batches/actions';
import type {BatchView} from './BatchesScreen';
import {useBatchError} from './useBatchError';

/**
 * One batch's members (spec §12.3: add and remove students), in a Drawer
 * opened from its row.
 *
 * Adding picks from the students of the batch's course and year who are not
 * in it yet — a searchable list, because a course is sixty names. Removing is
 * one button per name. Both go through audited server actions (an entry per
 * student) and say how it went in a toast; the list reloads after each.
 */
export function BatchMembersDrawer({
  batch,
  onClose,
}: {
  batch: BatchView | null;
  onClose: () => void;
}) {
  const t = useTranslations('batches');
  const router = useRouter();
  const showToast = useToast();
  const errorText = useBatchError();

  const [members, setMembers] = useState<BatchMemberView[] | null>(null);
  const [candidates, setCandidates] = useState<BatchMemberView[]>([]);
  const [adding, setAdding] = useState<string[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [pending, startTransition] = useTransition();
  // The drawer keeps its last batch through the closing animation.
  const [shown, setShown] = useState<BatchView | null>(batch);
  if (batch && batch !== shown) setShown(batch);

  const load = useCallback(async (batchId: string) => {
    try {
      const result = await batchMembersAction(batchId);
      setMembers(result.members);
      setCandidates(result.candidates);
      setLoadFailed(false);
    } catch {
      setLoadFailed(true);
    }
  }, []);

  useEffect(() => {
    if (!batch) return;
    setMembers(null);
    setAdding([]);
    void load(batch.id);
  }, [batch, load]);

  const change = (work: () => Promise<BatchActionState>, success: (count: number) => string) =>
    startTransition(async () => {
      if (!shown) return;
      let result: BatchActionState;
      try {
        result = await work();
      } catch {
        result = {ok: false, error: 'failed'};
      }
      showToast(
        result.ok ? {body: success(result.count ?? 0)} : {body: errorText(result), type: 'error'},
      );
      if (result.ok) {
        setAdding([]);
        await load(shown.id);
        router.refresh();
      }
    });

  const label = shown ? t('membersOf', {name: shown.name}) : t('members');

  return (
    <Drawer
      isOpen={batch !== null}
      onOpenChange={(isOpen) => (isOpen ? undefined : onClose())}
      label={label}
      width={480}
      purpose="form"
    >
      <Stack gap={5}>
        <HStack gap={2} vAlign="start">
          <StackItem size="fill">
            <Stack gap={1}>
              <Heading level={2}>{shown?.name ?? ''}</Heading>
              <Text color="secondary">
                {shown
                  ? t('membersMeta', {
                      count: members?.length ?? shown.studentCount,
                      course: shown.streamName,
                      year: shown.academicYearLabel,
                    })
                  : ''}
              </Text>
            </Stack>
          </StackItem>
          <Button variant="ghost" size="sm" label={t('close')} onClick={onClose} />
        </HStack>

        {/* Add: the course's students who are not in the batch yet. */}
        <Stack gap={2}>
          <MultiSelector
            label={t('addStudents')}
            description={t('addStudentsHint')}
            options={candidates.map((student) => ({
              value: student.userId,
              label: `${student.fullName} · ${student.prn} · ${student.division}`,
            }))}
            value={adding}
            onChange={setAdding}
            hasSearch
            searchPlaceholder={t('searchStudents')}
            placeholder={candidates.length === 0 ? t('noCandidates') : t('pickStudents')}
            emptyText={t('noCandidates')}
            isDisabled={members === null || candidates.length === 0}
            width="100%"
          />
          <HStack hAlign="end">
            <Button
              variant="primary"
              label={t('addCount', {count: adding.length})}
              isLoading={pending}
              isDisabled={adding.length === 0 || pending}
              onClick={() =>
                change(
                  () => addBatchMembersAction(shown?.id ?? '', adding),
                  (count) => t('toast.added', {count, name: shown?.name ?? ''}),
                )
              }
            />
          </HStack>
        </Stack>

        {/* Who is in it now. The list fades in over its skeleton (D-154). */}
        <Stack className="motion-swap">
          {loadFailed ? (
            <EmptyState isCompact title={t('loadFailed')} />
          ) : members === null ? (
            <Stack gap={2} aria-busy="true">
              {[0, 1, 2, 3].map((index) => (
                <Skeleton key={index} height={44} index={index} />
              ))}
            </Stack>
          ) : members.length === 0 ? (
            <EmptyState isCompact title={t('noMembers')} description={t('noMembersHint')} />
          ) : (
            <List hasDividers density="compact">
              {members.map((student) => (
                <ListItem
                  key={student.userId}
                  label={student.fullName}
                  description={`${student.prn} · ${t('division', {division: student.division})}`}
                  endContent={
                    <Button
                      variant="ghost"
                      size="sm"
                      label={t('remove')}
                      tooltip={t('removeHint', {name: student.fullName})}
                      isDisabled={pending}
                      onClick={() =>
                        change(
                          () => removeBatchMembersAction(shown?.id ?? '', [student.userId]),
                          () =>
                            t('toast.removed', {
                              student: student.fullName,
                              name: shown?.name ?? '',
                            }),
                        )
                      }
                    />
                  }
                />
              ))}
            </List>
          )}
        </Stack>
      </Stack>
    </Drawer>
  );
}
