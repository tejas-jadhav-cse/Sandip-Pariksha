'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useFormatter, useTranslations} from 'next-intl';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog, DialogHeader} from '@astryxdesign/core/Dialog';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Table, pixel} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {
  type FacultyActionState,
  createFacultyAction,
  resetFacultyPasswordAction,
  setFacultyBlockedAction,
  unlockFacultyAction,
  updateFacultyAction,
} from '@/app/sa/(admin)/faculty/actions';
import {PageFrame} from '@/components/layout/PageFrame';

/**
 * Faculty accounts (spec §12.4).
 *
 * Same password rules as students: issued here, readable once on the printed
 * slip, reset to reprint (spec §13.6).
 *
 * Resetting a password and blocking an account are asked first: either one
 * locks a teacher out on the spot. Each row has one visible action (Edit) and
 * the rest in a menu. Errors from a dialog show inside that dialog — before,
 * they went to the page banner behind it, so nothing seemed to happen.
 */

export type FacultyView = {
  userId: string;
  facultyId: string;
  name: string;
  email: string | null;
  mobile: string | null;
  status: 'ACTIVE' | 'BLOCKED';
  isLocked: boolean;
  lastLoginAt: string | null;
};

type Action = (previous: FacultyActionState, formData: FormData) => Promise<FacultyActionState>;

const EMPTY: FacultyActionState = {ok: true};

type Confirm = {kind: 'reset' | 'block'; person: FacultyView} | null;
type Form = {mode: 'create'} | {mode: 'edit'; person: FacultyView} | null;

export function FacultyScreen({faculty}: {faculty: FacultyView[]}) {
  const t = useTranslations('facultyAccounts');
  const tCommon = useTranslations('common');
  const format = useFormatter();
  const router = useRouter();
  const showToast = useToast();

  const [form, setForm] = useState<Form>(null);
  const [facultyId, setFacultyId] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [pageError, setPageError] = useState<string | null>(null);
  const [slips, setSlips] = useState<{token: string; count: number} | null>(null);
  const [confirm, setConfirm] = useState<Confirm>(null);
  const [pending, startTransition] = useTransition();

  const errorText = (result: FacultyActionState) =>
    t(`error.${result.messageKey ?? 'failed'}`, result.values ?? {});

  const send = (action: Action, fields: Record<string, string>) => {
    const formData = new FormData();
    for (const [key, value] of Object.entries(fields)) formData.append(key, value);
    return action(EMPTY, formData);
  };

  const openForm = (next: Form) => {
    setFormError(null);
    setFacultyId(next?.mode === 'edit' ? next.person.facultyId : '');
    setName(next?.mode === 'edit' ? next.person.name : '');
    setEmail(next?.mode === 'edit' ? (next.person.email ?? '') : '');
    setMobile(next?.mode === 'edit' ? (next.person.mobile ?? '') : '');
    setForm(next);
  };

  const submitForm = () =>
    startTransition(async () => {
      if (!form) return;
      const result =
        form.mode === 'create'
          ? await send(createFacultyAction, {facultyId, name, email, mobile})
          : await send(updateFacultyAction, {userId: form.person.userId, name, email, mobile});
      if (!result.ok) {
        setFormError(errorText(result));
        return;
      }
      setForm(null);
      if (result.slipToken) setSlips({token: result.slipToken, count: result.count ?? 1});
      else showToast({body: t('savedToast')});
      router.refresh();
    });

  const runRow = (
    action: Action,
    fields: Record<string, string>,
    onDone: (result: FacultyActionState) => void,
  ) =>
    startTransition(async () => {
      const result = await send(action, fields);
      if (!result.ok) {
        setPageError(errorText(result));
        setConfirm(null);
        return;
      }
      setPageError(null);
      setConfirm(null);
      onDone(result);
      router.refresh();
    });

  const columns = [
    {
      key: 'facultyId',
      header: t('columnFacultyId'),
      width: pixel(150),
      renderCell: (person: FacultyView) => (
        <Text type="code" display="block">
          {person.facultyId}
        </Text>
      ),
    },
    {key: 'name', header: t('columnName')},
    {
      key: 'email',
      header: t('columnEmail'),
      width: pixel(220),
      renderCell: (person: FacultyView) => <Text color="secondary">{person.email ?? '—'}</Text>,
    },
    {
      key: 'lastLoginAt',
      header: t('columnLastLogin'),
      width: pixel(160),
      renderCell: (person: FacultyView) => (
        <Text color="secondary">
          {person.lastLoginAt
            ? format.dateTime(new Date(person.lastLoginAt), {
                day: 'numeric',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
                timeZone: 'Asia/Kolkata',
              })
            : t('never')}
        </Text>
      ),
    },
    {
      key: 'status',
      header: t('columnStatus'),
      width: pixel(120),
      renderCell: (person: FacultyView) =>
        person.status === 'BLOCKED' ? (
          <Badge variant="red" label={t('statusBlocked')} />
        ) : person.isLocked ? (
          <Badge variant="orange" label={t('statusLocked')} />
        ) : (
          <Badge variant="green" label={t('statusActive')} />
        ),
    },
    {
      key: 'actions',
      header: '',
      width: pixel(130),
      renderCell: (person: FacultyView) => (
        <HStack gap={1} vAlign="center" justify="end">
          <Button
            variant="secondary"
            size="sm"
            label={t('edit')}
            isDisabled={pending}
            onClick={() => openForm({mode: 'edit', person})}
          />
          <MoreMenu
            label={t('more', {name: person.name})}
            size="sm"
            alignment="end"
            isDisabled={pending}
            items={[
              // Read-only, bannered and audited (spec §12.4); the start
              // screen shows who it is before anything begins.
              ...(person.status === 'ACTIVE'
                ? [
                    {
                      label: t('viewAs'),
                      onClick: () =>
                        router.push(`/sa/view-as?user=${encodeURIComponent(person.userId)}`),
                    },
                  ]
                : []),
              {label: t('resetPassword'), onClick: () => setConfirm({kind: 'reset', person})},
              ...(person.isLocked
                ? [
                    {
                      label: t('unlock'),
                      onClick: () =>
                        runRow(unlockFacultyAction, {userId: person.userId}, () =>
                          showToast({body: t('unlockedToast', {name: person.name})}),
                        ),
                    },
                  ]
                : []),
              person.status === 'BLOCKED'
                ? {
                    label: t('unblock'),
                    onClick: () =>
                      runRow(
                        setFacultyBlockedAction,
                        {userId: person.userId, blocked: 'false'},
                        () => showToast({body: t('unblockedToast', {name: person.name})}),
                      ),
                  }
                : {label: t('block'), onClick: () => setConfirm({kind: 'block', person})},
            ]}
          />
        </HStack>
      ),
    },
  ];

  return (
    <PageFrame
      title={t('title')}
      subtitle={t('subtitle', {count: faculty.length})}
      actions={
        <Button variant="primary" label={t('create')} onClick={() => openForm({mode: 'create'})} />
      }
    >
      {pageError ? <Banner status="error" collapsible={false} title={pageError} /> : null}

      {slips ? (
        <Banner
          status="success"
          collapsible={false}
          title={t('slipsReady', {count: slips.count})}
          description={t('slipsOnce')}
          endContent={
            <HStack gap={2} wrap="wrap">
              <Button
                variant="primary"
                size="sm"
                href={`/api/students/slips/${slips.token}`}
                label={t('printSlips')}
              />
              <Button
                variant="secondary"
                size="sm"
                href={`/api/students/slips/${slips.token}?format=list`}
                label={t('downloadList')}
              />
            </HStack>
          }
        />
      ) : null}

      <Card padding={0}>
        <Table
          data={faculty}
          columns={columns}
          idKey="userId"
          density="compact"
          dividers="rows"
          hasHover
          emptyState={<Text color="secondary">{t('none')}</Text>}
        />
      </Card>

      <AlertDialog
        isOpen={confirm !== null}
        onOpenChange={(isOpen) => {
          if (!isOpen) setConfirm(null);
        }}
        title={
          confirm?.kind === 'block'
            ? t('confirmBlockTitle', {name: confirm.person.name})
            : t('confirmResetTitle', {name: confirm?.person.name ?? ''})
        }
        description={confirm?.kind === 'block' ? t('confirmBlockBody') : t('confirmResetBody')}
        cancelLabel={tCommon('cancel')}
        actionLabel={confirm?.kind === 'block' ? t('block') : t('resetPassword')}
        isActionLoading={pending}
        onAction={() => {
          const current = confirm;
          if (!current) return;
          if (current.kind === 'block') {
            runRow(setFacultyBlockedAction, {userId: current.person.userId, blocked: 'true'}, () =>
              showToast({body: t('blockedToast', {name: current.person.name})}),
            );
          } else {
            runRow(resetFacultyPasswordAction, {userId: current.person.userId}, (result) => {
              if (result.slipToken) setSlips({token: result.slipToken, count: result.count ?? 1});
            });
          }
        }}
      />

      <Dialog
        isOpen={form !== null}
        onOpenChange={(open) => {
          if (!open) setForm(null);
        }}
        purpose="form"
        width={480}
      >
        <DialogHeader
          title={form?.mode === 'edit' ? t('editTitle', {name: form.person.name}) : t('create')}
          onOpenChange={(open) => {
            if (!open) setForm(null);
          }}
        />
        <Stack gap={4} padding={1}>
          {formError ? <Banner status="error" collapsible={false} title={formError} /> : null}
          {form?.mode === 'edit' ? (
            <TextInput
              label={t('columnFacultyId')}
              value={facultyId}
              onChange={() => undefined}
              isReadOnly
              width="100%"
            />
          ) : (
            <TextInput
              label={t('columnFacultyId')}
              description={t('facultyIdHint')}
              value={facultyId}
              onChange={setFacultyId}
              hasSpellCheck={false}
              hasAutoCorrect={false}
              width="100%"
            />
          )}
          <TextInput
            label={t('columnName')}
            value={name}
            onChange={setName}
            width="100%"
          />
          <TextInput
            label={t('columnEmail')}
            type="email"
            value={email}
            onChange={setEmail}
            isOptional
            width="100%"
          />
          <TextInput
            label={t('columnMobile')}
            inputMode="tel"
            value={mobile}
            onChange={setMobile}
            isOptional
            width="100%"
          />
          <HStack gap={2} justify="end">
            <Button variant="secondary" label={tCommon('cancel')} onClick={() => setForm(null)} />
            <Button
              variant="primary"
              label={form?.mode === 'edit' ? t('save') : t('create')}
              isLoading={pending}
              isDisabled={name.trim() === '' || (form?.mode === 'create' && facultyId.trim() === '')}
              onClick={submitForm}
            />
          </HStack>
        </Stack>
      </Dialog>
    </PageFrame>
  );
}
