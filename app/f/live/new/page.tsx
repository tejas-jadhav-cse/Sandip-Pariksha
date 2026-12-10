import {requireAction} from '@/lib/auth/current-user';
import {pickablePapers} from '@/lib/live/service';
import {prisma} from '@/lib/prisma';
import {CreateLiveExam} from '@/components/live/CreateLiveExam';

/** Scheduling a live exam (spec §12.3). */

export const dynamic = 'force-dynamic';

export default async function NewLiveExamPage() {
  await requireAction('liveExam.manage');

  const [papers, batches] = await Promise.all([
    pickablePapers(),
    prisma.batch.findMany({
      orderBy: {name: 'asc'},
      select: {id: true, name: true, _count: {select: {students: true}}},
    }),
  ]);

  return (
    <CreateLiveExam
      papers={papers}
      batches={batches.map((batch) => ({
        id: batch.id,
        name: batch.name,
        students: batch._count.students,
      }))}
    />
  );
}
