import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {requireUser} from '@/lib/auth/current-user';
import {studentContext} from '@/lib/attempts/context';
import {searchSyllabus} from '@/lib/analytics/search';
import {roadmapHref, searchPapers, searchQuestions} from '@/lib/analytics/palette-search';
import {searchRoadmaps} from '@/lib/roadmaps/search';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {SearchScreen} from '@/components/analytics/SearchScreen';

/**
 * Topic search (spec §12.2, §3.1): everything the search pop-up looks
 * through — roadmaps, concepts, questions and papers — with more of each.
 * The pop-up's "See all results" lands here.
 *
 * Names, summaries, question text and paper titles; inside the PDFs is
 * Phase 2. Scoped to the student's own course, so the results are things
 * they will be examined on; questions are PUBLISHED practice questions only,
 * never one held back for a live exam (D-62).
 */

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  return {title: (await getTranslations('search'))('title')};
}

/** Questions and papers on the full page; the pop-up shows five of each. */
const PAGE_LIMIT = 20;

export default async function SearchPage({searchParams}: {searchParams: Promise<{q?: string}>}) {
  const user = await requireUser('/s/search');
  const context = await studentContext(user);
  if (!context || !context.standardIsLive) {
    return (
      <ComingSoon
        title={(await getTranslations('search'))('title')}
        standardNumber={user.student?.standardNumber ?? 11}
      />
    );
  }

  const {q} = await searchParams;
  const query = q ?? '';
  const [results, roadmaps, questions, papers, kinds] = await Promise.all([
    searchSyllabus(context, query),
    searchRoadmaps(user.student?.streamCode ?? '', query),
    searchQuestions(context, query, PAGE_LIMIT),
    searchPapers(context, query, PAGE_LIMIT),
    getTranslations('results.kind'),
  ]);

  return (
    <SearchScreen
      view={{
        query: results.query,
        concepts: results.concepts,
        roadmaps: roadmaps.map((hit) => ({
          key: `${hit.assetId}-${hit.x}-${hit.y}`,
          label: hit.label,
          where: [hit.roadmapTitle, ...hit.trail].join(' · '),
          href: roadmapHref(hit),
        })),
        questions: questions.map((hit) => ({
          id: hit.id,
          text: hit.text,
          conceptName: hit.conceptName,
          href: hit.href,
        })),
        papers: papers.map((hit) => ({
          id: hit.id,
          title: hit.title,
          kind: kinds(hit.kind),
          totalMarks: hit.totalMarks,
          href: hit.href,
        })),
      }}
    />
  );
}
