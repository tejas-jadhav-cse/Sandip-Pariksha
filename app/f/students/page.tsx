import type {Metadata} from 'next';
import {StudentsScreen} from '@/components/students/StudentsScreen';
import type {ImportView} from '@/components/students/types';
import {requireAction} from '@/lib/auth/current-user';
import {slipBranding} from '@/lib/branding';
import {can} from '@/lib/rbac';
import {listStudents, readImportJob, studentFilterOptions} from '@/lib/students/service';

export const metadata: Metadata = {title: 'Students'};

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
  searchParams: Promise<{import?: string}>;
}) {
  const me = await requireAction('students.manage');
  const {import: importJobId} = await searchParams;

  const [students, options, branding] = await Promise.all([
    listStudents(),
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
    <StudentsScreen
      students={students.map((student) => ({
        userId: student.userId,
        prn: student.prn,
        fullName: student.fullName,
        className: student.className,
        streamCode: student.streamCode,
        standard: student.standard,
        division: student.division,
        batchNames: student.batchNames,
        lastLoginAt: student.lastLoginAt?.toISOString() ?? null,
        status: student.status,
        isLocked: student.isLocked,
      }))}
      options={options}
      importJob={importView}
      branding={branding}
      mayIssuePasswords={can(me, 'students.issuePassword')}
    />
  );
}
