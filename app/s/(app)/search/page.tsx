import {requireUser} from '@/lib/auth/current-user';
import {studentContext} from '@/lib/attempts/context';
import {searchSyllabus} from '@/lib/analytics/search';
import {searchRoadmaps} from '@/lib/roadmaps/search';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {SearchScreen} from '@/components/analytics/SearchScreen';

/**
 * Topic search (spec §12.2, §3.1).
 *
 * Names and summaries now; inside the PDFs is Phase 2. Scoped to the
 * student's own stream, so the results are things they will be examined on.
 */

export const dynamic = 'force-dynamic';

export default async function SearchPage({searchParams}: {searchParams: Promise<{q?: string}>}) {
  const user = await requireUser('/s/search');
  const context = await studentContext(user);
  if (!context || !context.standardIsLive) {
    return <ComingSoon standardNumber={user.student?.standardNumber ?? 11} />;
  }

  const {q} = await searchParams;
  const [results, roadmaps] = await Promise.all([
    searchSyllabus(context, q ?? ''),
    searchRoadmaps(user.student?.streamCode ?? '', q ?? ''),
  ]);

  return (
    <SearchScreen
      view={{
        query: results.query,
        concepts: results.concepts,
        notes: results.notes.map((note) => ({
          id: note.id,
          title: note.title,
          chapterCode: note.chapterCode,
        })),
        roadmaps,
      }}
    />
  );
}
