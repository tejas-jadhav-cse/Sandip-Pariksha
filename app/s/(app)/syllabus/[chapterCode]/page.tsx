import {notFound} from 'next/navigation';
import {ChapterScreen} from '@/components/syllabus/ChapterScreen';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import type {ChapterView} from '@/components/syllabus/student-types';
import {requireUser} from '@/lib/auth/current-user';
import {studentSyllabus} from '@/lib/syllabus/student';

/**
 * One chapter, with its topics, concepts and published content (spec §12.2).
 *
 * The chapter is looked up inside the student's OWN syllabus rather than by
 * code across the database. A Commerce student opening `/s/syllabus/SCI-3`
 * gets a 404, not a glimpse of the Science tree — and the route that serves
 * the bytes checks the same thing again (`lib/content/access.ts`).
 *
 * `?concept=<code>` opens a particular concept, which is what search results
 * and the home page's "continue learning" card will link to.
 */
export default async function StudentChapterPage({
  params,
  searchParams,
}: {
  params: Promise<{chapterCode: string}>;
  searchParams: Promise<{concept?: string}>;
}) {
  const user = await requireUser();
  const student = user.student;
  const {chapterCode} = await params;

  if (!student || !student.standardIsLive) {
    return <ComingSoon standardNumber={student?.standardNumber ?? 11} />;
  }

  const syllabus = await studentSyllabus(user);
  if (!syllabus) return <ComingSoon standardNumber={student.standardNumber} />;

  const chapter = syllabus.chapters.find(
    (candidate) => candidate.code.toLowerCase() === decodeURIComponent(chapterCode).toLowerCase(),
  );
  if (!chapter) notFound();

  const {concept} = await searchParams;

  const view: ChapterView = {
    id: chapter.id,
    code: chapter.code,
    number: chapter.number,
    name: chapter.name,
    boardMarks: chapter.boardMarks,
    sectionBreakdown: chapter.sectionBreakdown.map((entry) => ({
      section: entry.section,
      marks: entry.marks,
      optional: entry.optional,
    })),
    mindMap: chapter.mindMap,
    notes: chapter.notes,
    practical: chapter.practical,
    topics: chapter.topics,
    conceptCount: chapter.conceptCount,
    doneCount: chapter.doneCount,
  };

  return (
    <ChapterScreen
      chapter={view}
      streamName={syllabus.streamName}
      initialConceptCode={concept ?? null}
    />
  );
}
