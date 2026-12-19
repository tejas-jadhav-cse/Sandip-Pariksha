import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {requireAction} from '@/lib/auth/current-user';
import {READABLE} from '@/lib/roadmaps/readable';
import {RoadmapBoardScreen} from '@/components/roadmaps/RoadmapBoardScreen';
import {prisma} from '@/lib/prisma';
import {roadmapBoard} from '@/lib/roadmaps/faculty';
import {structureContext} from '@/lib/structure/context';
import {CourseSwitch} from '@/components/shell/CourseSwitcher';
import {courseChoices} from '@/lib/structure/courses';

/**
 * Putting roadmaps up (M10A §7).
 *
 * `?course=<id>` picks which course's board to show, and it is obeyed exactly:
 * a course with nothing behind it shows as empty rather than quietly opening
 * another (D-122). Without it, the best default below.
 */
export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pageTitle');
  return {title: t('roadmaps')};
}

export default async function RoadmapsPage({
  searchParams,
}: {
  searchParams: Promise<{course?: string}>;
}) {
  await requireAction('roadmaps.manage');
  const {course: wanted} = await searchParams;

  const courses = await prisma.stream.findMany({
    include: {standard: true},
    orderBy: [{standard: {number: 'asc'}}, {code: 'asc'}],
  });

  const choices = await courseChoices();
  const options = choices.map(({id, label}) => ({id, label}));

  // Which board to open on, when nobody asked for one.
  //
  // Not simply the first course. Std 11 sorts first and is not live until its
  // NEP syllabus lands (spec §1, §2.5), so "the first course" opens a teacher
  // on an empty board for a class nobody is teaching. A course that already
  // has roadmaps wins; then a live class; then whatever is left.
  // RoadmapAsset.subjectId is a plain column with no relation behind it, so
  // the courses are looked up from the subjects in a second step.
  const liveSubjects = await prisma.roadmapAsset.findMany({
    where: READABLE,
    select: {subjectId: true},
    distinct: ['subjectId'],
  });
  const withRoadmaps = new Set(
    (
      await prisma.subject.findMany({
        where: {id: {in: liveSubjects.map((row) => row.subjectId)}},
        select: {courseId: true},
      })
    ).map((row) => row.courseId),
  );

  const ranked = [...courses].sort((a, b) => {
    const score = (course: (typeof courses)[number]) =>
      (withRoadmaps.has(course.id) ? 0 : 2) + (course.standard.isLive ? 0 : 1);
    return score(a) - score(b);
  });

  const courseId =
    choices.find((choice) => choice.id === wanted || choice.code === wanted)?.id ??
    ranked[0]?.id ??
    '';
  const board = courseId ? await roadmapBoard(courseId) : null;
  const context = courseId ? await structureContext(courseId) : null;

  return (
    <CourseSwitch value={courseId}>
      <RoadmapBoardScreen board={board} courses={options} context={context} />
    </CourseSwitch>
  );
}
