import {ChaptersScreen} from '@/components/roadmaps/ChaptersScreen';
import type {ChaptersScreenView} from '@/components/roadmaps/types';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {requireUser} from '@/lib/auth/current-user';
import {chapterIndex} from '@/lib/roadmaps/chapter';

/**
 * The chapter roadmaps (M10A §7.2).
 *
 * Six posters, one per chapter, with the complete map above them. A chapter
 * whose poster is not published yet says "Coming soon" rather than vanishing:
 * a student should be able to see that the chapter exists and that the
 * material is on its way.
 */
export default async function ChapterRoadmapsPage() {
  const user = await requireUser('/s/roadmaps');
  const student = user.student;

  if (!student || !student.standardIsLive) {
    return <ComingSoon standardNumber={student?.standardNumber ?? 11} />;
  }

  const index = await chapterIndex(user);
  if (!index) return <ComingSoon standardNumber={student.standardNumber} />;

  const view: ChaptersScreenView = {
    streamName: index.streamName,
    overall: index.overall,
    hasCompleteMap: index.hasCompleteMap,
    plan: index.plan,
    chapters: index.chapters.map((chapter) => ({
      number: chapter.number,
      name: chapter.name,
      boardMarks: chapter.boardMarks,
      documentId: chapter.documentId,
      counts: chapter.counts,
      creditsText: chapter.creditsText,
      totals: chapter.totals,
      continueKey: chapter.continueKey,
      firstUnfinishedKey: chapter.firstUnfinishedKey,
    })),
  };

  return <ChaptersScreen view={view} />;
}
