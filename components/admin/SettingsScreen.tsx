'use client';

import {useEffect, useState, useTransition} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {DateInput} from '@astryxdesign/core/DateInput';
import {FileInput} from '@astryxdesign/core/FileInput';
import {Divider} from '@astryxdesign/core/Divider';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {Selector} from '@astryxdesign/core/Selector';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Switch} from '@astryxdesign/core/Switch';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {FormSection} from '@/components/layout/FormSection';
import {PageFrame} from '@/components/layout/PageFrame';
import {BrandMark} from '@/components/BrandMark';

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
 *
 * Numbers are Astryx NumberInputs: the old text fields turned every keystroke
 * into a number, so "0." snapped back to "0" and a weight of 0.6 could not be
 * typed. Save is offered only when something changed, an "Unsaved changes"
 * badge says so, leaving the page with unsaved edits asks first, and the
 * result is a toast rather than a banner at the top of a long form.
 */

/** The YYYY-MM-DD string Astryx's DateInput takes. */
type DateValue = React.ComponentProps<typeof DateInput>['value'];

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
  save: (values: SettingsView) => Promise<{ok: boolean; messageKey?: string}>;
}) {
  const t = useTranslations('adminSettings');
  const router = useRouter();
  const [values, setValues] = useState(view);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const showToast = useToast();
  const isDirty = JSON.stringify(values) !== JSON.stringify(view);

  // The logo is uploaded on its own, not with Save: it is a file, stored
  // and audited by /api/branding/logo.
  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const [logoPending, startLogo] = useTransition();
  const sendLogo = (method: 'POST' | 'DELETE') =>
    startLogo(async () => {
      setLogoError(null);
      let body: FormData | undefined;
      if (method === 'POST') {
        if (!logoFile) {
          setLogoError(t('logoError.empty'));
          return;
        }
        body = new FormData();
        body.append('logo', logoFile);
      }
      try {
        const response = await fetch('/api/branding/logo', {method, body});
        const result = (await response.json()) as {ok: boolean; reason?: string; logoPath?: string};
        if (!result.ok) {
          const key = `logoError.${result.reason ?? 'failed'}`;
          setLogoError(t.has(key) ? t(key) : t('logoError.failed'));
          return;
        }
        setLogoFile(null);
        showToast({body: method === 'POST' ? t('logoUploaded') : t('logoRemoved')});
        router.refresh();
      } catch {
        setLogoError(t('logoError.failed'));
      }
    });

  // Closing the tab or reloading with unsaved edits asks first.
  useEffect(() => {
    if (!isDirty) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [isDirty]);

  const set = <K extends keyof SettingsView>(key: K, value: SettingsView[K]) => {
    setValues((all) => ({...all, [key]: value}));
  };

  const weightTotal = values.weightConcepts + values.weightMocks + values.weightSyllabus;

  return (
    <PageFrame
      title={t('title')}
      subtitle={t('subtitle')}
      actions={
        <>
          {isDirty ? <Badge variant="yellow" label={t('unsaved')} /> : null}
          <Button
            variant="primary"
            label={t('save')}
            isLoading={pending}
            isDisabled={!isDirty}
            onClick={() =>
              startTransition(async () => {
                const result = await save(values);
                if (result.ok) {
                  setError(null);
                  showToast({body: t('savedToast')});
                  router.refresh();
                } else {
                  setError(
                    result.messageKey && t.has(`error.${result.messageKey}`)
                      ? t(`error.${result.messageKey}`)
                      : t('saveFailed'),
                  );
                }
              })
            }
          />
        </>
      }
    >
      {error ? <Banner status="error" collapsible={false} title={error} /> : null}

      <FormSection title={t('branding')}>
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
        <VStack gap={3}>
          <BrandMark
            title={values.appName || t('appName')}
            subtitle={view.logoPath ? t('logoCurrent') : values.collegeName}
            logoPath={view.logoPath || null}
          />
          <FileInput
            label={t('logo')}
            description={t('logoHint')}
            placeholder={t('logoChoose')}
            accept="image/png,image/jpeg,image/webp"
            maxSize={1024 * 1024}
            value={logoFile}
            onChange={(files) => {
              setLogoFile(Array.isArray(files) ? (files[0] ?? null) : files);
              setLogoError(null);
            }}
            status={logoError ? {type: 'error', message: logoError} : undefined}
          />
          <HStack gap={2} wrap="wrap">
            <Button
              variant="secondary"
              label={t('logoUpload')}
              isLoading={logoPending}
              isDisabled={!logoFile}
              onClick={() => sendLogo('POST')}
            />
            {view.logoPath ? (
              <Button
                variant="ghost"
                label={t('logoRemove')}
                isDisabled={logoPending}
                onClick={() => sendLogo('DELETE')}
              />
            ) : null}
          </HStack>
        </VStack>
        <DateInput
          label={t('examDate')}
          description={t('examDateHint')}
          value={(values.examDate || undefined) as DateValue}
          onChange={(value) => set('examDate', value ?? '')}
          hasClear
        />
        <Selector
          label={t('defaultLanguage')}
          value={values.defaultLanguage}
          onChange={(value: string) => set('defaultLanguage', value)}
          options={[
            {value: 'en', label: 'English'},
            {value: 'mr', label: 'मराठी'},
          ]}
        />
      </FormSection>

      <Divider />

      <FormSection title={t('accounts')}>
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
        <NumberInput
          label={t('sessionTimeout')}
          value={values.sessionTimeoutHours}
          onChange={(value) => set('sessionTimeoutHours', value)}
          description={t('sessionTimeoutHint')}
          min={1}
          max={24 * 30}
          step={1}
        />
        <HStack gap={3} wrap="wrap">
          <NumberInput
            label={t('loginAttempts')}
            value={values.loginAttempts}
            onChange={(value) => set('loginAttempts', value)}
            min={3}
            max={50}
            step={1}
          />
          <NumberInput
            label={t('loginLockMinutes')}
            value={values.loginLockMinutes}
            onChange={(value) => set('loginLockMinutes', value)}
            min={1}
            max={24 * 60}
            step={1}
          />
        </HStack>
      </FormSection>

      <Divider />

      <FormSection title={t('readiness')} description={t('readinessHint')}>
        <HStack gap={3} wrap="wrap">
          <NumberInput
            label={t('weightConcepts')}
            value={values.weightConcepts}
            onChange={(value) => set('weightConcepts', value)}
            min={0}
            max={1}
            step={0.01}
          />
          <NumberInput
            label={t('weightMocks')}
            value={values.weightMocks}
            onChange={(value) => set('weightMocks', value)}
            min={0}
            max={1}
            step={0.01}
          />
          <NumberInput
            label={t('weightSyllabus')}
            value={values.weightSyllabus}
            onChange={(value) => set('weightSyllabus', value)}
            min={0}
            max={1}
            step={0.01}
          />
        </HStack>
        {Math.abs(weightTotal - 1) < 0.001 ? (
          <Text type="supporting" color="secondary">
            {t('weightsOk')}
          </Text>
        ) : (
          <Banner
            status="warning"
            collapsible={false}
            title={t('weightsOff', {total: Math.round(weightTotal * 100) / 100})}
          />
        )}
      </FormSection>
    </PageFrame>
  );
}
