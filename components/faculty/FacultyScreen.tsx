'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Dialog} from '@astryxdesign/core/Dialog';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Table, pixel} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {
  type FacultyActionState,
  createFacultyAction,
  resetFacultyPasswordAction,
  setFacultyBlockedAction,
  unlockFacultyAction,
} from '@/app/sa/(admin)/faculty/actions';
import styles from '@/components/students/StudentsScreen.module.css';

/**
 * Faculty accounts (spec §12.4).
 *
 * Same password rules as students: issued here, readable once on the printed
 * slip, reset to reprint (spec §13.6).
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

export function FacultyScreen({faculty}: {faculty: FacultyView[]}) {
  const t = useTranslations('facultyAccounts');
  const tCommon = useTranslations('common');
  const router = useRouter();

  const [isCreating, setCreating] = useState(false);
  const [facultyId, setFacultyId] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [mobile, setMobile] = useState('');
  const [state, setState] = useState<FacultyActionState>(EMPTY);
  const [pending, startTransition] = useTransition();

  const run = (action: Action, fields: Record<string, string>): void => {
    const formData = new FormData();
    for (const [key, value] of Object.entries(fields)) formData.append(key, value);

    startTransition(async () => {
      const result = await action(EMPTY, formData);
      setState(result);
      if (result.ok) {
        setCreating(false);
        setFacultyId('');
        setName('');
        setEmail('');
        setMobile('');
        router.refresh();
      }
    });
  };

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
      width: pixel(300),
      renderCell: (person: FacultyView) => (
        <HStack gap={1} wrap="wrap">
          <Button
            variant="ghost"
            size="sm"
            label={t('resetPassword')}
            isDisabled={pending}
            onClick={() => run(resetFacultyPasswordAction, {userId: person.userId})}
          />
          {person.isLocked ? (
            <Button
              variant="ghost"
              size="sm"
              label={t('unlock')}
              isDisabled={pending}
              onClick={() => run(unlockFacultyAction, {userId: person.userId})}
            />
          ) : null}
          <Button
            variant="ghost"
            size="sm"
            label={person.status === 'BLOCKED' ? t('unblock') : t('block')}
            isDisabled={pending}
            onClick={() =>
              run(setFacultyBlockedAction, {
                userId: person.userId,
                blocked: person.status === 'BLOCKED' ? 'false' : 'true',
              })
            }
          />
        </HStack>
      ),
    },
  ];

  return (
    <Stack gap={5} className={styles.page}>
      <HStack justify="between" vAlign="center" wrap="wrap" gap={3}>
        <Stack gap={0}>
          <Heading level={1}>{t('title')}</Heading>
          <Text color="secondary">{t('subtitle', {count: faculty.length})}</Text>
        </Stack>
        <Button variant="primary" size="lg" label={t('create')} onClick={() => setCreating(true)} />
      </HStack>

      {state.ok === false && state.message ? (
        <Stack as="span" className={styles.errorText}>
          <Text color="inherit">{state.message}</Text>
        </Stack>
      ) : null}

      {state.slipToken ? (
        <Card padding={4}>
          <Stack gap={2}>
            <Text>{t('slipsReady', {count: state.count ?? 1})}</Text>
            <HStack gap={2} wrap="wrap">
              <Button
                variant="primary"
                href={`/api/students/slips/${state.slipToken}`}
                label={t('printSlips')}
              />
              <Button
                variant="secondary"
                href={`/api/students/slips/${state.slipToken}?format=list`}
                label={t('downloadList')}
              />
            </HStack>
            <Text color="secondary" type="supporting">
              {t('slipsOnce')}
            </Text>
          </Stack>
        </Card>
      ) : null}

      <Card padding={0}>
        <Table
          data={faculty}
          columns={columns}
          idKey="userId"
          density="compact"
          hasHover
          emptyState={<Text color="secondary">{t('none')}</Text>}
        />
      </Card>

      <Dialog
        isOpen={isCreating}
        onOpenChange={(open) => {
          if (!open) setCreating(false);
        }}
        purpose="form"
      >
        <Stack gap={4} padding={1}>
          <Heading level={3}>{t('create')}</Heading>
          <TextInput
            label={t('columnFacultyId')}
            description={t('facultyIdHint')}
            value={facultyId}
            onChange={setFacultyId}
            width="100%"
          />
          <TextInput label={t('columnName')} value={name} onChange={setName} width="100%" />
          <TextInput label={t('columnEmail')} value={email} onChange={setEmail} width="100%" />
          <TextInput label={t('columnMobile')} value={mobile} onChange={setMobile} width="100%" />
          <HStack gap={2} justify="end">
            <Button
              variant="secondary"
              label={tCommon('cancel')}
              onClick={() => setCreating(false)}
            />
            <Button
              variant="primary"
              label={pending ? tCommon('submitting') : t('create')}
              isDisabled={pending}
              onClick={() => run(createFacultyAction, {facultyId, name, email, mobile})}
            />
          </HStack>
        </Stack>
      </Dialog>
    </Stack>
  );
}
