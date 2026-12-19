import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {listLiveExams} from '@/lib/live/service';
import {LiveListScreen} from '@/components/live/LiveListScreen';

/** Live exams a teacher has scheduled (spec §12.3). */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('live');
  return {title: t('listTitle')};
}

export default async function LiveExamsPage() {
  await requireAction('liveExam.manage');
  return <LiveListScreen exams={await listLiveExams()} now={new Date()} />;
}
