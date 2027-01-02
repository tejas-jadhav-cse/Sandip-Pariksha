import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {liveExamDraft, pickablePapers} from '@/lib/live/service';
import {generatorCourses} from '@/lib/papers/generate';
import {prisma} from '@/lib/prisma';
import {getSetting} from '@/lib/settings';
import {CreateLiveExam} from '@/components/live/CreateLiveExam';

/**
 * Scheduling a live exam (spec §12.3). `?from=<id>` duplicates one: the same
 * paper, batches and rules, a fresh code, and a time still to choose.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('live');
  return {title: t('createTitle')};
}

export default async function NewLiveExamPage({
  searchParams,
}: {
  searchParams: Promise<{from?: string}>;
}) {
  const me = await requireAction('liveExam.manage');
  const {from} = await searchParams;
  const t = await getTranslations('live');

  const [papers, batches, defaults, courses, source] = await Promise.all([
    pickablePapers(),
    prisma.batch.findMany({
      orderBy: {name: 'asc'},
      select: {id: true, name: true, streamId: true, _count: {select: {students: true}}},
    }),
    getSetting('liveExam.defaultRules'),
    generatorCourses(me.id),
    from ? liveExamDraft(from) : Promise.resolve(null),
  ]);

  return (
    <CreateLiveExam
      defaults={defaults}
      papers={papers}
      courses={courses}
      batches={batches.map((batch) => ({
        id: batch.id,
        name: batch.name,
        streamId: batch.streamId,
        students: batch._count.students,
      }))}
      initial={
        source
          ? {
              title: t('copyOf', {title: source.title}),
              paperId: source.paperId,
              batchIds: source.batchIds,
              durationMin: source.durationMin,
              rules: source.rules,
            }
          : undefined
      }
    />
  );
}
