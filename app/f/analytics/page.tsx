import {getFormatter} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {batchAnalytics, batchOptions} from '@/lib/analytics/batch';
import {KIND_LABEL} from '@/lib/analytics/home';
import {
  BatchAnalyticsScreen,
  type BatchAnalyticsView,
} from '@/components/analytics/BatchAnalyticsScreen';

/**
 * Batch analytics (spec §14.3).
 *
 * The batch is in the URL, so a teacher can keep a link to the class they
 * look at every morning.
 */

export const dynamic = 'force-dynamic';

export default async function BatchAnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{batch?: string}>;
}) {
  await requireAction('analytics.viewAll');
  const format = await getFormatter();
  const {batch} = await searchParams;

  const batches = await batchOptions();
  const selectedId = batch ?? batches[0]?.id ?? null;
  const data = selectedId ? await batchAnalytics(selectedId) : null;

  const percent = (value: number | null) => (value === null ? '—' : `${Math.round(value * 100)}%`);

  const lastActive = (at: Date | null) =>
    at ? format.dateTime(at, {day: 'numeric', month: 'short'}) : '—';

  const view: BatchAnalyticsView = {
    students: data?.batch?.students ?? 0,
    averageValue: data?.average ?? null,
    batches,
    selectedId,
    batchName: data?.batch?.name ?? null,
    average: percent(data?.average ?? null),
    sat: data?.students.filter((student) => student.average !== null).length ?? 0,
    distribution:
      data?.distribution.map((bucket) => ({
        key: bucket.label,
        label: `${bucket.label}%`,
        value: bucket.count,
      })) ?? [],
    top:
      data?.top.map((student) => ({
        userId: student.userId,
        prn: student.prn,
        fullName: student.fullName,
        average: percent(student.average),
      })) ?? [],
    bottom:
      data?.bottom.map((student) => ({
        userId: student.userId,
        prn: student.prn,
        fullName: student.fullName,
        average: percent(student.average),
      })) ?? [],
    inactive:
      data?.inactive.map((student) => ({
        userId: student.userId,
        prn: student.prn,
        fullName: student.fullName,
        lastActive: lastActive(student.lastActiveAt),
      })) ?? [],
    papers:
      data?.papers.map((paper) => ({
        paperId: paper.paperId,
        title: paper.title,
        kindKey: KIND_LABEL[paper.kind],
        sat: paper.sat,
        average:
          paper.average === null ? '—' : format.number(paper.average, {maximumFractionDigits: 0}),
        totalMarks: paper.totalMarks,
        fraction:
          paper.average === null || paper.totalMarks <= 0 ? null : paper.average / paper.totalMarks,
      })) ?? [],
  };

  return <BatchAnalyticsScreen view={view} />;
}
