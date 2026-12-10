import {notFound} from 'next/navigation';
import {requireAction} from '@/lib/auth/current-user';
import {getEnv} from '@/lib/env';
import {attendance, hasReservedQuestions, liveContext} from '@/lib/live/runtime';
import {prisma} from '@/lib/prisma';
import {ControlRoom} from '@/components/live/ControlRoom';

/**
 * The live-exam control room (spec §12.3).
 *
 * The first picture comes from the server so the page is useful before the
 * socket connects — a teacher opening this thirty seconds before an exam
 * should see the attendance immediately, not a spinner.
 */

export const dynamic = 'force-dynamic';

export default async function ControlRoomPage({params}: {params: Promise<{id: string}>}) {
  await requireAction('liveExam.run');
  const {id} = await params;

  const context = await liveContext(id);
  if (!context) notFound();

  const [initial, reserved, exam, batches] = await Promise.all([
    attendance(context),
    hasReservedQuestions(context.paperId),
    prisma.liveExam.findUnique({
      where: {id: context.id},
      select: {paper: {select: {title: true, stream: {select: {name: true}}}}},
    }),
    prisma.batch.findMany({
      where: {id: {in: context.batchIds}},
      select: {name: true},
    }),
  ]);

  const reservedCount = reserved
    ? await prisma.paperItem.count({
        where: {paperId: context.paperId, question: {status: 'RESERVED'}},
      })
    : 0;

  return (
    <ControlRoom
      exam={{
        id: context.id,
        code: context.code,
        title: context.title,
        paperTitle: exam?.paper.title ?? '',
        streamName: exam?.paper.stream.name ?? '',
        totalMarks: context.totalMarks,
        durationMin: context.durationMin,
        batchNames: batches.map((batch) => batch.name),
        scheduledAt: context.scheduledAt.toISOString(),
      }}
      realtimeUrl={getEnv().REALTIME_URL}
      initial={initial}
      reservedQuestions={reservedCount}
    />
  );
}
