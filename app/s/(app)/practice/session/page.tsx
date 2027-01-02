import type {Metadata} from 'next';
import {notFound, redirect} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {type QType} from '@prisma/client';
import {Button} from '@astryxdesign/core/Button';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {BackLink} from '@/components/layout/BackLink';
import {ArrowLeft, Inbox} from 'lucide-react';
import {requireUser} from '@/lib/auth/current-user';
import {studentContext} from '@/lib/attempts/context';
import {type PracticeScope, startPracticeSession} from '@/lib/practice/session';
import {DIFFICULTIES, type Difficulty} from '@/lib/engine/difficulty';
import {SESSION_MAX} from '@/lib/practice/batch';
import {sessionKey} from '@/lib/practice/resume';
import {PageFrame} from '@/components/layout/PageFrame';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {SessionRunner} from '@/components/practice/SessionRunner';

/**
 * A practice session (v2 §4).
 *
 * Rendering this page IS the one request that starts it: the batch — up to
 * 30 questions with their answers and explanations — comes down with the
 * page, and the browser checks every answer itself. A refresh brings a new
 * draw down too, but the runner carries on with the batch this tab already
 * holds (lib/practice/resume.ts).
 *
 * In the shared frame (D-137) at the reading width: the back button and the
 * session's title in the header, one question at a time underneath.
 *
 *   ?chapter=SCI-3          a chapter
 *   ?concept=SCI-3.2.1      one concept, or several separated by commas
 *   ?type=MATCH             one question type across the subject
 *   &count=10               how many questions: 10, 20 or 30 from the
 *                           Practice card, capped at what the bank holds (D-125)
 *   &level=HARD             one difficulty only (D-171)
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  return {title: (await getTranslations('nav.student'))('practice')};
}

type Params = {
  chapter?: string;
  concept?: string;
  type?: string;
  mode?: string;
  count?: string;
  level?: string;
};

export default async function PracticeSessionPage({searchParams}: {searchParams: Promise<Params>}) {
  const params = await searchParams;
  const user = await requireUser('/s/practice/session');
  const context = await studentContext(user);
  if (!context || !context.standardIsLive) {
    return (
      <ComingSoon
        title={(await getTranslations('nav.student'))('practice')}
        standardNumber={user.student?.standardNumber ?? 11}
      />
    );
  }

  // Old `?mode=` links went to lists that no longer exist (D-118).
  if (params.mode) redirect('/s/progress');
  const scope = scopeFrom(params);
  if (!scope) notFound();

  const t = await getTranslations('practice');
  const back = await getTranslations('back');
  const level = levelFrom(params.level);
  const batch = await startPracticeSession(context, scope, {
    size: sizeFrom(params.count),
    level,
  });
  if (!batch) notFound();

  const title =
    scope.kind === 'CHAPTER'
      ? t('sessionChapter', {chapter: batch.chapterName ?? ''})
      : scope.kind === 'CONCEPT'
        ? batch.conceptNames.length === 1
          ? t('sessionConcept', {concept: batch.conceptNames[0]!})
          : t('sessionConcepts', {count: batch.conceptNames.length})
        : t('sessionType', {type: t(`typeName.${scope.type}`)});

  const backButton = <BackLink href="/s/practice" label={back('practice')} />;

  if (batch.questions.length === 0) {
    return (
      <PageFrame before={backButton} title={title} width="narrow">
        <EmptyState
          icon={<Inbox size={32} aria-hidden="true" />}
          headingLevel={2}
          title={t('empty.practice.title')}
          description={level ? t('sessionEmptyLevel') : t('sessionEmpty')}
          actions={
            <Button
              href="/s/practice"
              variant="secondary"
              icon={<ArrowLeft size={16} aria-hidden="true" />}
              label={t('backToPractice')}
            />
          }
        />
      </PageFrame>
    );
  }

  const query = new URLSearchParams(
    Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])),
  ).toString();

  return (
    <PageFrame before={backButton} title={title} width="narrow">
      <SessionRunner
        // Each draw is its own session: "Practise again" to this same address
        // must start afresh, not keep the finished one on screen.
        key={batch.seed}
        storageKey={sessionKey(user.id, query)}
        kind={scope.kind}
        chapterId={batch.chapterId}
        conceptId={batch.conceptId}
        seed={batch.seed}
        questions={batch.questions}
        keys={batch.keys}
        rules={batch.rules}
        againHref={`/s/practice/session?${query}`}
      />
    </PageFrame>
  );
}

function levelFrom(raw: string | undefined): Difficulty | undefined {
  return DIFFICULTIES.find((level) => level === raw);
}

/** A requested session size, 1–30; anything else is the default. */
function sizeFrom(raw: string | undefined): number | undefined {
  const size = Number(raw);
  return Number.isInteger(size) && size >= 1 && size <= SESSION_MAX ? size : undefined;
}

const OBJECTIVE: readonly string[] = ['FIB', 'TF', 'MCQ1', 'MCQ2', 'MCQ3', 'MATCH'];

function scopeFrom(params: Params): PracticeScope | null {
  if (params.chapter) return {kind: 'CHAPTER', chapterCode: params.chapter};
  if (params.concept) {
    const codes = params.concept
      .split(',')
      .map((code) => code.trim())
      .filter(Boolean)
      .slice(0, 20);
    return codes.length > 0 ? {kind: 'CONCEPT', conceptCodes: codes} : null;
  }
  if (params.type && OBJECTIVE.includes(params.type)) {
    return {kind: 'TYPE', type: params.type as QType};
  }
  return null;
}
