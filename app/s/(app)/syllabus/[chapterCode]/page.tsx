import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {notFound} from 'next/navigation';
import {ChapterScreen} from '@/components/syllabus/ChapterScreen';
import {ComingSoon} from '@/components/syllabus/ComingSoon';
import type {ChapterView} from '@/components/syllabus/student-types';
import {getCurrentUser, requireUser} from '@/lib/auth/current-user';
import {studentSyllabus} from '@/lib/syllabus/student';
import {prisma} from '@/lib/prisma';
import {READABLE} from '@/lib/roadmaps/readable';
import type {OutlineItem} from '@/lib/roadmaps/outline';
import {conceptPlaces} from '@/lib/search/roadmap-place';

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

/** "Chapter 3 · Advanced JavaScript" in the tab, from the student's own course. */
export async function generateMetadata({
  params,
}: {
  params: Promise<{chapterCode: string}>;
}): Promise<Metadata> {
  const {chapterCode} = await params;
  const user = await getCurrentUser();
  const t = await getTranslations('syllabus');
  const chapter = user?.student
    ? await prisma.chapter.findFirst({
        where: {
          code: {equals: decodeURIComponent(chapterCode), mode: 'insensitive'},
          stream: {code: user.student.streamCode},
          version: {status: 'ACTIVE'},
        },
        select: {number: true, name: true},
      })
    : null;
  return {
    title: chapter
      ? t('chapterHeading', {number: chapter.number, name: chapter.name})
      : (await getTranslations('nav.student'))('roadmap'),
  };
}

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
    select: {id: true, outline: true},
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
      conceptPlaces={
        roadmap && Array.isArray(roadmap.outline)
          ? conceptPlaces(
              roadmap.id,
              roadmap.outline as unknown as OutlineItem[],
              chapter.topics.flatMap((topic) => topic.concepts),
            )
          : {}
      }
    />
  );
}
