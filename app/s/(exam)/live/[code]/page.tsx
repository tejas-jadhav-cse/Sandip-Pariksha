import {AccessDenied} from '@/components/auth/AccessDenied';
import {LobbyEntry} from '@/components/live/LobbyEntry';
import {guardArea} from '@/lib/auth/guard';
import {getEnv} from '@/lib/env';
import {liveContext} from '@/lib/live/runtime';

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
