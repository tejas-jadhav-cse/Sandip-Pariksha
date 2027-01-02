import type {Metadata} from 'next';
import {notFound} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {liveExamDraft, pickablePapers} from '@/lib/live/service';
import {generatorCourses} from '@/lib/papers/generate';
import {prisma} from '@/lib/prisma';
import {getSetting} from '@/lib/settings';
import {CreateLiveExam} from '@/components/live/CreateLiveExam';

/**
 * Editing or rescheduling a live exam that has not started (spec §12.3).
 *
 * The same form as Create. An exam that is running or over cannot be
 * changed — the form says why and offers a copy instead.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('live');
  return {title: t('editTitle')};
}

export default async function EditLiveExamPage({params}: {params: Promise<{id: string}>}) {
  const me = await requireAction('liveExam.manage');
  const {id} = await params;

  const [draft, papers, batches, defaults, courses] = await Promise.all([
    liveExamDraft(id),
    pickablePapers(),
    prisma.batch.findMany({
      orderBy: {name: 'asc'},
      select: {id: true, name: true, streamId: true, _count: {select: {students: true}}},
    }),
    getSetting('liveExam.defaultRules'),
    generatorCourses(me.id),
  ]);
  if (!draft) notFound();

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
      initial={{
        title: draft.title,
        paperId: draft.paperId,
        batchIds: draft.batchIds,
        scheduledAt: draft.scheduledAt.toISOString(),
        durationMin: draft.durationMin,
        rules: draft.rules,
      }}
      editing={{id: draft.id, state: draft.state, refusal: draft.refusal}}
    />
  );
}
