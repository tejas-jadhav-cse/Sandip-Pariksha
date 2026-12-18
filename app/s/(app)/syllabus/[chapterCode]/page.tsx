import {getTranslations} from 'next-intl/server';
import {notFound} from 'next/navigation';
import {ChapterScreen} from '@/components/syllabus/ChapterScreen';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import type {ChapterView} from '@/components/syllabus/student-types';
import {requireUser} from '@/lib/auth/current-user';
import {studentSyllabus} from '@/lib/syllabus/student';
import {prisma} from '@/lib/prisma';
import {READABLE} from '@/lib/roadmaps/readable';

/**
 * One chapter, with its topics and concepts (spec §12.2). Its files went with
 * the faculty content uploads (D-123); a chapter's study material is its
 * roadmap.
 *
 * The chapter is looked up inside the student's OWN syllabus rather than by
 * code across the database. A Commerce student opening `/s/syllabus/SCI-3`
 * gets a 404, not a glimpse of the Science tree.
 *
 * `?concept=<code>` opens a particular concept, which is what search results
 * and the search pop-up link to.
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
    return (
      <ComingSoon
        title={(await getTranslations('nav.student'))('roadmap')}
        standardNumber={student?.standardNumber ?? 11}
      />
    );
  }

  const syllabus = await studentSyllabus(user);
  if (!syllabus)
    return (
      <ComingSoon
        title={(await getTranslations('nav.student'))('roadmap')}
        standardNumber={student.standardNumber}
      />
    );

  const chapter = syllabus.chapters.find(
    (candidate) => candidate.code.toLowerCase() === decodeURIComponent(chapterCode).toLowerCase(),
  );
  if (!chapter) notFound();

  const {concept} = await searchParams;
  const roadmap = await prisma.roadmapAsset.findFirst({
    where: {chapterId: chapter.id, ...READABLE},
    select: {id: true},
  });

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
    topics: chapter.topics,
    conceptCount: chapter.conceptCount,
    doneCount: chapter.doneCount,
  };

  return (
    <ChapterScreen
      chapter={view}
      streamName={syllabus.streamName}
      initialConceptCode={concept ?? null}
      roadmapHref={roadmap ? `/s/roadmap/${roadmap.id}` : null}
    />
  );
}
