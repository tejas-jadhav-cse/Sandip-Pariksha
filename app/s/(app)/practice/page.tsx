import {getTranslations} from 'next-intl/server';
import {requireUser} from '@/lib/auth/current-user';
import {practiceCatalogue, type CatalogueCard} from '@/lib/attempts/catalogue';
import {studentContext} from '@/lib/attempts/context';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {PracticeScreen, type PracticeTab} from '@/components/practice/PracticeScreen';
import type {PaperCardView} from '@/components/practice/types';

/**
 * Practice and tests (spec §12.2, design/StudentPractice.dc.html).
 *
 * Std 11 sees "Coming soon" here as everywhere else until its NEP syllabus
 * lands (spec §1, §2.5) — there is no blueprint to build a paper from, and an
 * empty tab strip would be a worse answer than the true one.
 */

export const dynamic = 'force-dynamic';

export default async function PracticePage({
  searchParams,
}: {
  searchParams: Promise<{tab?: string}>;
}) {
  const user = await requireUser('/s/practice');
  const t = await getTranslations('practice');
  const {tab} = await searchParams;

  const context = await studentContext(user);
  if (!context || !context.standardIsLive) {
    return <ComingSoon standardNumber={user.student?.standardNumber ?? 11} />;
  }

  const catalogue = await practiceCatalogue(user, context);

  /**
   * "80 m · 2 h 30", the way the design writes a paper's size
   * (design/StudentPractice.dc.html). A card measured in questions rather
   * than marks — a mistakes run — says so instead.
   */
  const metaFor = (card: CatalogueCard): string => {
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
    title: card.kind === 'CHAPTER' ? t('chapterTestTitle', {chapter: card.title}) : card.title,
    description: t(`description.${card.descriptionKey}`, card.descriptionValues),
    meta: metaFor(card),
    best:
      card.bestMarks !== null
        ? t('bestScore', {marks: card.bestMarks, total: card.marks})
        : card.accuracyPercent !== null
          ? t('accuracySoFar', {percent: card.accuracyPercent})
          : t('notStarted'),
    href: null,
    examScreen: card.examScreen,
  });

  const papers: Record<PracticeTab, PaperCardView[]> = {
    practice: catalogue.practice.map(toCard),
    mocks: catalogue.mocks.map(toCard),
    model: [],
    pyq: [],
    series: [],
    custom: [],
  };

  return (
    <PracticeScreen
      blueprint={context.blueprint}
      chapters={context.chapters}
      papers={papers}
      streamName={context.streamName}
      initialTab={asTab(tab)}
    />
  );
}

function asTab(value: string | undefined): PracticeTab {
  const tabs: PracticeTab[] = ['practice', 'mocks', 'model', 'pyq', 'series', 'custom'];
  return tabs.find((tab) => tab === value) ?? 'practice';
}
