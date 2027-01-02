'use client';

import {useState} from 'react';
import {useRouter} from 'next/navigation';
import {useTranslations} from 'next-intl';
import {Divider} from '@astryxdesign/core/Divider';
import {RadioList, RadioListItem} from '@astryxdesign/core/RadioList';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {BackLink} from '@/components/layout/BackLink';
import {FormSection} from '@/components/layout/FormSection';
import {PageFrame} from '@/components/layout/PageFrame';
import type {SharedKind} from '@/lib/papers/built';
import type {GeneratorCourse} from '@/lib/papers/generate';
import {PaperGenerator} from './PaperGenerator';

/** A new paper from the question bank, on the Astryx settings template (D-171). */
export function GeneratePaperScreen({course}: {course: GeneratorCourse}) {
  const t = useTranslations('generate');
  const back = useTranslations('back');
  const router = useRouter();
  const showToast = useToast();
  const [kind, setKind] = useState<SharedKind>('MODEL');
  const [title, setTitle] = useState('');

  return (
    <PageFrame
      width="wide"
      before={<BackLink href={`/f/papers?course=${course.id}`} label={back('papers')} />}
      title={t('title')}
      subtitle={t('subtitle', {course: course.label})}
    >
      <FormSection title={t('useSection')} description={t('useHelp')}>
        <RadioList
          label={t('useLabel')}
          value={kind}
          onChange={(value) => setKind(value === 'LIVE' ? 'LIVE' : 'MODEL')}
        >
          <RadioListItem value="MODEL" label={t('practice')} description={t('practiceHelp')} />
          <RadioListItem value="LIVE" label={t('live')} description={t('liveHelp')} />
        </RadioList>
        <TextInput
          label={t('nameLabel')}
          description={t('nameHelp')}
          value={title}
          onChange={setTitle}
          isOptional
          width="100%"
        />
      </FormSection>

      <Divider />

      <FormSection title={t('questionsSection')} description={t('questionsHelp')}>
        <PaperGenerator
          course={course}
          kind={kind}
          title={title}
          onGenerated={(paper) => {
            showToast({body: t('done', {title: paper.title})});
            router.push(`/f/papers/${paper.id}`);
          }}
        />
      </FormSection>
    </PageFrame>
  );
}
