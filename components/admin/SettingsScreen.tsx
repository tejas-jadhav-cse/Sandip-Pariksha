'use client';

import {useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Switch} from '@astryxdesign/core/Switch';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import styles from '@/components/analytics/Analytics.module.css';

/**
 * Settings and branding (spec §12.4 `/sa/settings`).
 *
 * One form, saved whole. Every value has a documented default in
 * `lib/settings.ts`, so a field left empty falls back rather than breaking —
 * which is why the exam date can be blank and the countdown simply does not
 * appear.
 *
 * The readiness weights are here because the formula is a judgement, not a
 * board rule (spec §9.4).
 */

export interface SettingsView {
  collegeName: string;
  appName: string;
  shortName: string;
  tagline: string;
  logoPath: string;
  examDate: string;
  defaultLanguage: string;
  showRank: boolean;
  forcePasswordChange: boolean;
  sessionTimeoutHours: number;
  loginAttempts: number;
  loginLockMinutes: number;
  weightConcepts: number;
  weightMocks: number;
  weightSyllabus: number;
}

export function SettingsScreen({
  view,
  save,
}: {
  view: SettingsView;
  save: (values: SettingsView) => Promise<{ok: boolean; message?: string}>;
}) {
  const t = useTranslations('adminSettings');
  const router = useRouter();
  const [values, setValues] = useState(view);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const set = <K extends keyof SettingsView>(key: K, value: SettingsView[K]) => {
    setValues((all) => ({...all, [key]: value}));
    setSaved(false);
  };

  const weightTotal = values.weightConcepts + values.weightMocks + values.weightSyllabus;

  return (
    <Stack gap={5} className={styles.page}>
      <Stack gap={1}>
        <Heading level={1}>{t('title')}</Heading>
        <Text color="secondary">{t('subtitle')}</Text>
      </Stack>

      {saved ? <Banner status="success" collapsible={false} title={t('saved')} /> : null}
      {error ? <Banner status="error" collapsible={false} title={error} /> : null}

      <div className={styles.grid2}>
        <Card padding={5}>
          <Stack gap={4}>
            <Heading level={2}>{t('branding')}</Heading>
            <TextInput
              label={t('collegeName')}
              value={values.collegeName}
              onChange={(value: string) => set('collegeName', value)}
              description={t('collegeNameHint')}
              width="100%"
            />
            <TextInput
              label={t('appName')}
              value={values.appName}
              onChange={(value: string) => set('appName', value)}
              description={t('appNameHint')}
              width="100%"
            />
            <TextInput
              label={t('shortName')}
              value={values.shortName}
              onChange={(value: string) => set('shortName', value)}
              description={t('shortNameHint')}
              width="100%"
            />
            <TextInput
              label={t('tagline')}
              value={values.tagline}
              onChange={(value: string) => set('tagline', value)}
              width="100%"
            />
            <TextInput
              label={t('logoPath')}
              value={values.logoPath}
              onChange={(value: string) => set('logoPath', value)}
              description={t('logoPathHint')}
              width="100%"
            />
            <Stack gap={1}>
              <Text type="label" as="label" id="exam-date">
                {t('examDate')}
              </Text>
              <input
                className={styles.dateInput}
                type="date"
                aria-labelledby="exam-date"
                value={values.examDate}
                onChange={(event) => set('examDate', event.target.value)}
              />
              <Text type="supporting" color="secondary">
                {t('examDateHint')}
              </Text>
            </Stack>
            <Selector
              label={t('defaultLanguage')}
              value={values.defaultLanguage}
              onChange={(value: string) => set('defaultLanguage', value)}
              options={[
                {value: 'en', label: 'English'},
                {value: 'mr', label: 'मराठी'},
              ]}
            />
          </Stack>
        </Card>

        <Card padding={5}>
          <Stack gap={4}>
            <Heading level={2}>{t('accounts')}</Heading>
            <Switch
              label={t('forcePasswordChange')}
              description={t('forcePasswordChangeHint')}
              value={values.forcePasswordChange}
              onChange={(value: boolean) => set('forcePasswordChange', value)}
            />
            <Switch
              label={t('showRank')}
              description={t('showRankHint')}
              value={values.showRank}
              onChange={(value: boolean) => set('showRank', value)}
            />
            <TextInput
              label={t('sessionTimeout')}
              inputMode="numeric"
              value={String(values.sessionTimeoutHours)}
              onChange={(value: string) => set('sessionTimeoutHours', Number(value))}
              description={t('sessionTimeoutHint')}
            />
            <HStack gap={3} wrap="wrap">
              <TextInput
                label={t('loginAttempts')}
                inputMode="numeric"
                value={String(values.loginAttempts)}
                onChange={(value: string) => set('loginAttempts', Number(value))}
              />
              <TextInput
                label={t('loginLockMinutes')}
                inputMode="numeric"
                value={String(values.loginLockMinutes)}
                onChange={(value: string) => set('loginLockMinutes', Number(value))}
              />
            </HStack>
          </Stack>
        </Card>
      </div>

      <Card padding={5}>
        <Stack gap={4}>
          <Stack gap={1}>
            <Heading level={2}>{t('readiness')}</Heading>
            <Text color="secondary">{t('readinessHint')}</Text>
          </Stack>
          <HStack gap={3} wrap="wrap">
            <TextInput
              label={t('weightConcepts')}
              inputMode="decimal"
              value={String(values.weightConcepts)}
              onChange={(value: string) => set('weightConcepts', Number(value))}
            />
            <TextInput
              label={t('weightMocks')}
              inputMode="decimal"
              value={String(values.weightMocks)}
              onChange={(value: string) => set('weightMocks', Number(value))}
            />
            <TextInput
              label={t('weightSyllabus')}
              inputMode="decimal"
              value={String(values.weightSyllabus)}
              onChange={(value: string) => set('weightSyllabus', Number(value))}
            />
          </HStack>
          <Text
            type="supporting"
            color={Math.abs(weightTotal - 1) < 0.001 ? 'secondary' : 'primary'}
          >
            {Math.abs(weightTotal - 1) < 0.001
              ? t('weightsOk')
              : t('weightsOff', {total: Math.round(weightTotal * 100) / 100})}
          </Text>
        </Stack>
      </Card>

      <HStack gap={2}>
        <Button
          variant="primary"
          label={t('save')}
          isDisabled={pending}
          onClick={() =>
            startTransition(async () => {
              const result = await save(values);
              if (result.ok) {
                setSaved(true);
                setError(null);
                router.refresh();
              } else {
                setError(result.message ?? t('saveFailed'));
              }
            })
          }
        />
      </HStack>
    </Stack>
  );
}
