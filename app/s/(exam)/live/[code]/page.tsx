import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {AccessDenied} from '@/components/auth/AccessDenied';
import {LobbyEntry} from '@/components/live/LobbyEntry';
import {guardArea} from '@/lib/auth/guard';
import {getEnv} from '@/lib/env';
import {ACK_COOKIE} from '@/lib/live/join';
import {liveContext} from '@/lib/live/runtime';
import {prisma} from '@/lib/prisma';

/**
 * The live-exam lobby (spec §12.2 `/s/live/[code]`).
 *
 * Chrome-free, like the exam screen it leads into: nothing on this page
 * should be able to navigate a student away two minutes before a paper
 * starts.
 *
 * The page renders whether or not the code is real. Whether this student may
 * come in is the socket's answer, not this page's — the batch check, the
 * already-started check and the second-login check all live in the runtime
 * (spec §15), and splitting them across two places is how they drift apart.
 */

export const dynamic = 'force-dynamic';

export default async function LobbyPage({params}: {params: Promise<{code: string}>}) {
  const {code} = await params;
  const guard = await guardArea('student', `/s/live/${code}`);
  if (!guard.allowed) return <AccessDenied user={guard.user} />;

  const exam = await liveContext(code);

  // v2 §5: the lobby is reached through the instructions page. Someone who
  // was already in this exam (a reload, a dropped connection) comes back in.
  if (exam) {
    const acked = (await cookies()).get(ACK_COOKIE)?.value === exam.code;
    const returning = acked
      ? true
      : (await prisma.liveParticipant.count({
          where: {liveExamId: exam.id, userId: guard.user.id},
        })) > 0;
    if (!returning) redirect(`/s/live/${exam.code}/instructions`);
  }

  return (
    <LobbyEntry
      code={exam?.code ?? code.toUpperCase()}
      title={exam?.title ?? ''}
      marks={exam?.totalMarks ?? 0}
      realtimeUrl={getEnv().REALTIME_URL}
      student={{
        name: guard.user.student?.fullName ?? guard.user.name,
        prn: guard.user.student?.prn ?? guard.user.loginId,
        // "12th Science A" — the class, the course and the division.
        className: [
          guard.user.student?.className,
          guard.user.student?.streamName,
          guard.user.student?.division,
        ]
          .filter(Boolean)
          .join(' '),
      }}
    />
  );
}
