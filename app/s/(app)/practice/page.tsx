import type {Metadata} from 'next';
import {redirect} from 'next/navigation';
import {getTranslations} from 'next-intl/server';
import {requireUser} from '@/lib/auth/current-user';
import {practiceCatalogue, type CatalogueCard} from '@/lib/attempts/catalogue';
import {studentContext} from '@/lib/attempts/context';
import {practiceSuggestions} from '@/lib/practice/suggestions';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {PracticeScreen} from '@/components/practice/PracticeScreen';
import type {PaperCardView} from '@/components/practice/types';

/**
 * Practice (spec §12.2, v2 §3): untimed, instant answers — by chapter, by
 * question type, or on the student's weak concepts. The timed papers that
 * used to share this page as tabs are under Tests.
 *
 * Std 11 sees "Coming soon" here as everywhere else until its NEP syllabus
 * lands (spec §1, §2.5) — there is no blueprint to build a paper from, and an
 * empty tab strip would be a worse answer than the true one.
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  return {title: (await getTranslations('nav.student'))('practice')};
}

export default async function PracticePage({
  searchParams,
}: {
  searchParams: Promise<{tab?: string}>;
}) {
  const {tab} = await searchParams;
  // The tests that used to be tabs here live under Tests now (v2 §3).
  const moved = tab ? OLD_TABS[tab] : undefined;
  if (moved) redirect(moved);

  const user = await requireUser('/s/practice');
  const t = await getTranslations('practice');

  const context = await studentContext(user);
  if (!context || !context.standardIsLive) {
    return (
      <ComingSoon
        title={(await getTranslations('nav.student'))('practice')}
        standardNumber={user.student?.standardNumber ?? 11}
      />
    );
  }

  const [catalogue, suggestions] = await Promise.all([
    practiceCatalogue(user, context),
    practiceSuggestions(context),
  ]);

  /**
   * "80 m · 2 h 30", the way the design writes a paper's size
   * (design/StudentPractice.dc.html). A card measured in questions rather
   * than marks says so instead.
   */
  const metaFor = (card: CatalogueCard): string => {
    // The card says "No questions yet" where its Start button would be.
    if (card.questionCount === 0) return t('untimed');
    if (card.questionCount !== null) return t('metaQuestions', {count: card.questionCount});
    if (card.durationMin === null) return t('metaUntimed', {marks: card.marks});
    return t('metaTimed', {marks: card.marks, duration: durationLabel(card.durationMin)});
  };

  const durationLabel = (minutes: number): string =>
    minutes >= 60
      ? t('durationHours', {
          hours: Math.floor(minutes / 60),
          minutes: String(minutes % 60).padStart(2, '0'),
        })
      : t('durationMinutes', {minutes});

  const toCard = (card: CatalogueCard): PaperCardView => ({
    id: card.id,
    kind: card.kind,
    title: card.title,
    description: t(`description.${card.descriptionKey}`, card.descriptionValues),
    meta: metaFor(card),
    best:
      card.bestMarks !== null
        ? t('bestScore', {marks: card.bestMarks, total: card.marks})
        : card.accuracyPercent !== null
          ? t('accuracySoFar', {percent: card.accuracyPercent})
          : t('notStarted'),
    href: card.id.startsWith('chapter:')
      ? `/s/practice/session?chapter=${encodeURIComponent(card.id.slice('chapter:'.length))}`
      : null,
    examScreen: card.examScreen,
    sessionSizes:
      card.sessionCapacity === undefined ? undefined : sessionSizes(card.sessionCapacity),
  });

  return (
    <PracticeScreen
      papers={catalogue.practice.map(toCard)}
      streamName={context.streamName}
      types={suggestions.types.map((entry) => ({
        type: entry.type,
        code: SECTION_OF_TYPE[entry.type] ?? '',
        name: t(`typeName.${entry.type}`),
        accuracy: entry.accuracy,
      }))}
      weak={suggestions.weak}
    />
  );
}

/** 10, 20 and 30 questions, each capped at what the chapter can show (D-125). */
function sessionSizes(capacity: number): number[] {
  return [...new Set(SESSION_SIZES.map((size) => Math.min(size, capacity)))].filter(
    (size) => size > 0,
  );
}

const SESSION_SIZES = [10, 20, 30] as const;

/** The board's section for each practice type (spec §2.1). */
const SECTION_OF_TYPE: Record<string, string> = {
  FIB: 'Q1',
  TF: 'Q2',
  MCQ1: 'Q3',
  MCQ2: 'Q4',
  MCQ3: 'Q5',
  MATCH: 'Q6',
};

/** Where each retired `?tab=` now lives. */
const OLD_TABS: Record<string, string> = {
  mocks: '/s/tests',
  model: '/s/tests?tab=papers',
  pyq: '/s/tests?tab=papers',
  series: '/s/tests?tab=series',
  custom: '/s/tests/build',
};
