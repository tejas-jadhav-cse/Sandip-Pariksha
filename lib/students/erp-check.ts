import {AUDIT, audit} from '../audit';
import {erpCheck, type ErpCheckResult} from '../importers/erp-check';
import {buildStudentImportPreview} from '../importers/students';
import {readTable} from '../importers/table';
import {prisma} from '../prisma';
import {importContext} from './service';

/**
 * The ERP import check, against this system (Phase 2 §G6, D-139).
 *
 * Reads the file in memory and compares it with what is already here. It
 * creates nothing: no import job, no stored file, no student, no batch. The
 * only write is the audit row saying a check was run, with its counts.
 */
export async function checkErpFile(
  actorId: string,
  fileName: string,
  data: Uint8Array,
): Promise<ErpCheckResult> {
  const table = await readTable(data, fileName, {sheet: 'Students'});
  const preview = buildStudentImportPreview(table, await importContext());

  const [divisions, streams] = await Promise.all([
    prisma.studentProfile.groupBy({
      by: ['streamId', 'division'],
      where: {user: {deletedAt: null}},
    }),
    prisma.stream.findMany({select: {id: true, code: true, name: true, standard: {select: {number: true, name: true}}}}),
  ]);
  const codeOf = new Map(streams.map((stream) => [stream.id, stream.code]));
  const divisionsByCourse = new Map<string, string[]>();
  for (const row of divisions) {
    const code = codeOf.get(row.streamId);
    if (!code) continue;
    divisionsByCourse.set(code, [...(divisionsByCourse.get(code) ?? []), row.division]);
  }
  const courseLabels = new Map(
    streams.map((stream) => [stream.code, `${stream.standard.name || `${stream.standard.number}th`} ${stream.name}`]),
  );

  const result = erpCheck(preview, {divisionsByCourse, courseLabels});

  await audit({
    actorId,
    action: AUDIT.studentsImportChecked,
    entity: 'ImportJob',
    after: {
      fileName,
      totalRows: result.totalRows,
      wouldCreate: result.wouldCreate,
      wouldUpdate: result.wouldUpdate,
      errors: result.issues.filter((issue) => issue.severity === 'error').length,
      warnings: result.issues.filter((issue) => issue.severity === 'warning').length,
    },
  });
  return result;
}
