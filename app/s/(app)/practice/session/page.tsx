import Link from 'next/link';
import {notFound, redirect} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {type QType} from '@prisma/client';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Stack} from '@astryxdesign/core/Stack';
import {Inbox} from 'lucide-react';
import {requireUser} from '@/lib/auth/current-user';
import {studentContext} from '@/lib/attempts/context';
import {type PracticeScope, startPracticeSession} from '@/lib/practice/session';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {SessionRunner} from '@/components/practice/SessionRunner';
import styles from '@/components/practice/Practice.module.css';

/**
 * A practice session (v2 §4).
 *
 * Rendering this page IS the one request that starts it: the batch — 20 to
 * 30 questions with their answers and explanations — comes down with the
 * page, and the browser checks every answer itself.
 *
 *   ?chapter=SCI-3          a chapter
 *   ?concept=SCI-3.2.1      one concept, or several separated by commas
 *   ?type=MATCH             one question type across the subject
 */

export const dynamic = 'force-dynamic';

type Params = {chapter?: string; concept?: string; type?: string; mode?: string};

export default async function PracticeSessionPage({searchParams}: {searchParams: Promise<Params>}) {
  const params = await searchParams;
  const user = await requireUser('/s/practice/session');
  const context = await studentContext(user);
  if (!context || !context.standardIsLive) {
    return <ComingSoon standardNumber={user.student?.standardNumber ?? 11} />;
  }

  // Old `?mode=` links went to lists that no longer exist (D-118).
  if (params.mode) redirect('/s/progress');
  const scope = scopeFrom(params);
  if (!scope) notFound();

  const t = await getTranslations('practice');
  const batch = await startPracticeSession(context, scope);
  if (!batch) notFound();

  const title =
    scope.kind === 'CHAPTER'
      ? t('sessionChapter', {chapter: batch.chapterName ?? ''})
      : scope.kind === 'CONCEPT'
        ? batch.conceptNames.length === 1
          ? t('sessionConcept', {concept: batch.conceptNames[0]!})
          : t('sessionConcepts', {count: batch.conceptNames.length})
        : t('sessionType', {type: t(`typeName.${scope.type}`)});

  if (batch.questions.length === 0) {
    return (
      <Stack gap={4} className={styles.page}>
        <EmptyState
          icon={<Inbox size={32} aria-hidden="true" />}
          title={title}
          description={t('sessionEmpty')}
          actions={
            <Button as={Link} href="/s/practice" variant="secondary" label={t('backToPractice')} />
          }
        />
      </Stack>
    );
  }

  const query = new URLSearchParams(
    Object.entries(params).filter((entry): entry is [string, string] => Boolean(entry[1])),
  ).toString();

  return (
    <Stack gap={4} className={styles.page}>
      <Card padding={6}>
        <SessionRunner
          title={title}
          kind={scope.kind}
          chapterId={batch.chapterId}
          conceptId={batch.conceptId}
          seed={batch.seed}
          questions={batch.questions}
          keys={batch.keys}
          rules={batch.rules}
          againHref={`/s/practice/session?${query}`}
        />
      </Card>
    </Stack>
  );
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
