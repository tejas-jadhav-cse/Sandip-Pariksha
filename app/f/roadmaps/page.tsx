import {requireAction} from '@/lib/auth/current-user';
import {READABLE} from '@/lib/roadmaps/readable';
import {RoadmapBoardScreen} from '@/components/roadmaps/RoadmapBoardScreen';
import {prisma} from '@/lib/prisma';
import {roadmapBoard} from '@/lib/roadmaps/faculty';
import {structureContext} from '@/lib/structure/context';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Network} from 'lucide-react';

/**
 * Putting roadmaps up (M10A §7).
 *
 * `?course=<id>` picks which course's board to show; without it, the first
 * one that has a subject behind it.
 */
export const dynamic = 'force-dynamic';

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

  const options = courses.map((course) => ({
    id: course.id,
    label: `${course.standard.number}th ${course.name}`,
  }));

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

  const candidates = wanted ? [wanted, ...ranked.map((c) => c.id)] : ranked.map((c) => c.id);

  for (const courseId of candidates) {
    const board = await roadmapBoard(courseId);
    const context = board ? await structureContext(courseId) : null;
    if (board && context) {
      return <RoadmapBoardScreen board={board} courses={options} context={context} />;
    }
  }

  return (
    <EmptyState
      icon={<Network size={32} aria-hidden="true" />}
      title="No subject to put roadmaps against"
      description="Add a course and a subject under Structure first."
    />
  );
}
