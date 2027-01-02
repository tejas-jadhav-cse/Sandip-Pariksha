import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {ReportsScreen} from '@/components/live/ReportsScreen';
import {requireAction} from '@/lib/auth/current-user';
import {reportRows} from '@/lib/live/reports';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('reports');
  return {title: t('title')};
}

/** The report of every live exam that has ended (D-173). */
export default async function ReportsPage() {
  await requireAction('liveExam.manage');
  return <ReportsScreen rows={await reportRows()} />;
}
