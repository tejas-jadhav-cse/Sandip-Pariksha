import type {Metadata} from 'next';
import {cookies} from 'next/headers';
import {redirect} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {AccessDenied} from '@/components/auth/AccessDenied';
import {LobbyEntry} from '@/components/live/LobbyEntry';
import {guardArea} from '@/lib/auth/guard';
import {getBranding} from '@/lib/branding';
import {getEnv} from '@/lib/env';
import {normaliseExamCode} from '@/lib/live/code-format';
import {ACK_COOKIE} from '@/lib/live/join';
import {liveContext} from '@/lib/live/runtime';
import {DEFAULT_LIVE_RULES} from '@/lib/live/service';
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

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('lobby');
  return {title: t('pageTitle')};
}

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

  const [branding, common] = await Promise.all([getBranding(), getTranslations('common')]);
  const rules = exam?.rules ?? DEFAULT_LIVE_RULES;

  return (
    <LobbyEntry
      // As issued: new codes are lowercase, older ones uppercase (D-114).
      code={exam?.code ?? normaliseExamCode(code)}
      rules={{warningLimit: rules.warningLimit, autoSubmitOnLimit: rules.autoSubmitOnLimit}}
      college={branding.collegeName || common('collegeName')}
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
