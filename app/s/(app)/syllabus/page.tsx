import {ComingSoon} from '@/components/syllabus/ComingSoon';
import {SyllabusIndex} from '@/components/syllabus/SyllabusIndex';
import type {ChapterCardView} from '@/components/syllabus/student-types';
import {requireUser} from '@/lib/auth/current-user';
import {studentSyllabus} from '@/lib/syllabus/student';

/**
 * The student's syllabus (spec §12.2).
 *
 * A Std 11 student sees "Coming soon" here and on every chapter below it: the
 * standard is built and seeded but not launched (spec §1, §2.5). The check is
 * on the standard rather than on whether there happen to be chapters, so a
 * half-loaded draft syllabus cannot leak out early.
 */
export default async function StudentSyllabusPage() {
  const user = await requireUser('/s/syllabus');
  const student = user.student;

  if (!student || !student.standardIsLive) {
    return <ComingSoon standardNumber={student?.standardNumber ?? 11} />;
  }

  const syllabus = await studentSyllabus(user);
  if (!syllabus) return <ComingSoon standardNumber={student.standardNumber} />;

  const chapters: ChapterCardView[] = syllabus.chapters.map((chapter) => {
    const conceptSlots = chapter.topics.flatMap((topic) =>
      topic.concepts.flatMap((concept) => [concept.mindMap, concept.explanation, concept.extra]),
    );
    const chapterSlots = [chapter.mindMap, chapter.notes, chapter.practical];
    const every = [...chapterSlots, ...conceptSlots];

    return {
      code: chapter.code,
      number: chapter.number,
      name: chapter.name,
      boardMarks: chapter.boardMarks,
      conceptCount: chapter.conceptCount,
      doneCount: chapter.doneCount,
      contentReady: every.filter(Boolean).length,
      contentTotal: every.length,
    };
  });

  return (
    <SyllabusIndex
      chapters={chapters}
      streamName={syllabus.streamName}
      versionLabel={syllabus.versionLabel}
    />
  );
}
