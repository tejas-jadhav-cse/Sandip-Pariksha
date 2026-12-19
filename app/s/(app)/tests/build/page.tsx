import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {BackLink} from '@/components/layout/BackLink';
import {requireUser} from '@/lib/auth/current-user';
import {studentContext} from '@/lib/attempts/context';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {CustomMockBuilder} from '@/components/practice/CustomMockBuilder';
import {PageFrame} from '@/components/layout/PageFrame';

/**
 * "Build your own" (v2 §3): the custom-mock builder, reached from the Mock
 * test tab. It is no longer a tab of its own.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('tests');
  return {title: t('buildTitle')};
}

export default async function BuildMockPage() {
  const user = await requireUser('/s/tests/build');
  const context = await studentContext(user);
  if (!context || !context.standardIsLive) {
    return (
      <ComingSoon
        title={(await getTranslations('nav.student'))('tests')}
        standardNumber={user.student?.standardNumber ?? 11}
      />
    );
  }
  const t = await getTranslations('tests');
  const back = await getTranslations('back');

  return (
    <PageFrame
      before={<BackLink href="/s/tests" label={back('tests')} />}
      title={t('buildTitle')}
      subtitle={t('buildSubtitle')}
      width="default"
    >
      <CustomMockBuilder blueprint={context.blueprint} chapters={context.chapters} />
    </PageFrame>
  );
}
