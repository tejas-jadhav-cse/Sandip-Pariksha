import type {Metadata} from 'next';
import {redirect} from 'next/navigation';
import {getFormatter, getTranslations} from 'next-intl/server';
import {AccessDenied} from '@/components/auth/AccessDenied';
import {LiveInstructionsScreen} from '@/components/live/LiveInstructionsScreen';
import {guardArea} from '@/lib/auth/guard';
import {requestContext} from '@/lib/auth/session';
import {liveInstructions} from '@/lib/live/instructions';
import {resolveJoinCode} from '@/lib/live/join';
import {liveContext} from '@/lib/live/runtime';
import {DEFAULT_LIVE_RULES} from '@/lib/live/service';

/**
 * Before the lobby (v2 §5.2.3): what the paper is, the rules, what the
 * student needs, and "I have read and will follow these instructions".
 *
 * The code is resolved again here, so a link to this page is worth no more
 * than the code in it: wrong batch, started or unknown sends them back to
 * the join page with the same message it would have shown.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('liveInstructions');
  return {title: t('pageTitle')};
}

export default async function InstructionsPage({params}: {params: Promise<{code: string}>}) {
  const {code} = await params;
  const guard = await guardArea('student', `/s/live/${code}/instructions`);
  if (!guard.allowed) return <AccessDenied user={guard.user} />;

  const {ip} = await requestContext();
  const outcome = await resolveJoinCode(guard.user, code, ip);
  if (!outcome.ok) redirect(`/s/live?code=${encodeURIComponent(code)}&error=${outcome.reason}`);
  // A student rejoining a paper already under way goes straight back to it.
  if (!outcome.href.endsWith('/instructions')) redirect(outcome.href);

  const [info, context] = await Promise.all([
    liveInstructions(outcome.code),
    liveContext(outcome.code),
  ]);
  if (!info) redirect('/s/live');
  const rules = context?.rules ?? DEFAULT_LIVE_RULES;

  const t = await getTranslations('liveInstructions');
  const tExam = await getTranslations('exam');
  const format = await getFormatter();

  return (
    <LiveInstructionsScreen
      code={info.code}
      title={info.title}
      facts={[
        {label: t('subject'), value: tExam('subjectLine', {course: info.course})},
        {
          label: t('date'),
          value: format.dateTime(info.scheduledAt, {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            hour: 'numeric',
            minute: '2-digit',
          }),
        },
        {
          label: t('duration'),
          value: info.durationMin ? t('minutes', {minutes: info.durationMin}) : '—',
        },
        {label: t('totalMarks'), value: String(info.totalMarks)},
      ]}
      sections={info.sections.map((section) => ({
        label: t(`section.${section.section}`),
        questions: section.questions,
        marks: section.marks,
      }))}
      marks={info.totalMarks}
      rules={{warningLimit: rules.warningLimit, autoSubmitOnLimit: rules.autoSubmitOnLimit}}
    />
  );
}
