import type {Metadata} from 'next';
import {getTranslations} from 'next-intl/server';
import {StudentsScreen} from '@/components/students/StudentsScreen';
import type {ImportView} from '@/components/students/types';
import {requireAction} from '@/lib/auth/current-user';
import {slipBranding} from '@/lib/branding';
import {can} from '@/lib/rbac';
import {listStudents, readImportJob, studentFilterOptions} from '@/lib/students/service';
import {courseChoices} from '@/lib/structure/courses';
import {ALL_COURSES, CourseSwitch} from '@/components/shell/CourseSwitcher';

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations('pageTitle');
  return {title: t('students')};
}

/**
 * Students, import and login slips — design/FacultyStudents.dc.html.
 *
 * The whole roll is loaded once and filtered in the browser (DECISIONS.md
 * D-27): a college of this size is a few hundred rows, the filters then answer
 * instantly, and a selection survives changing them — which matters, because
 * the selection is what the bulk actions act on.
 */
export default async function StudentsPage({
  searchParams,
}: {
  searchParams: Promise<{import?: string; course?: string}>;
}) {
  const me = await requireAction('students.manage');
  const {import: importJobId, course} = await searchParams;

  // The course tabs (D-122): no `?course=` is "All courses"; a course in the
  // URL scopes the roll, and the filters below it stay in the browser (D-27).
  const courses = await courseChoices();
  const scoped = course ? courses.find((c) => c.id === course || c.code === course) : undefined;

  const [students, options, branding] = await Promise.all([
    listStudents(scoped ? {streamCode: scoped.code} : {}),
    studentFilterOptions(),
    slipBranding(),
  ]);

  const job = importJobId ? await readImportJob(importJobId) : null;
  const importView: ImportView | null = job
    ? {
        id: job.id,
        fileName: job.fileName,
        totalRows: job.preview.totalRows,
        ready: job.preview.ready.length,
        existing: job.preview.existing.length,
        errors: job.preview.errors.map((error) => ({
          rowNumber: error.rowNumber,
          prn: error.prn,
          fullName: error.fullName,
          problem: error.problems.join(' · '),
        })),
        unknownColumns: job.preview.unknownColumns,
        missingColumns: job.preview.missingColumns,
        newBatches: job.preview.newBatches,
      }
    : null;

  return (
    <CourseSwitch value={scoped?.id ?? ALL_COURSES}>
      <StudentsScreen
        courses={courses.map(({id, label}) => ({id, label}))}
        students={students.map((student) => ({
          userId: student.userId,
          prn: student.prn,
          fullName: student.fullName,
          className: student.className,
          streamCode: student.streamCode,
          standard: student.standard,
          division: student.division,
          batchNames: student.batchNames,
          batchIds: student.batchIds,
          lastLoginAt: student.lastLoginAt?.toISOString() ?? null,
          status: student.status,
          isLocked: student.isLocked,
        }))}
        options={options}
        importJob={importView}
        branding={branding}
        mayIssuePasswords={can(me, 'students.issuePassword')}
      />
    </CourseSwitch>
  );
}
