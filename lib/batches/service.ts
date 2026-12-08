import {AUDIT, audit} from '../audit';
import {prisma} from '../prisma';

/**
 * Batches — the teaching group a live exam is run for (spec §12.3, §15).
 *
 * A batch belongs to one academic year and one stream, so "12 Sci A IT" in
 * 2026-27 and the same name next year are different rows and cannot be mixed
 * up when a paper is scheduled.
 */

export interface BatchRow {
  id: string;
  name: string;
  academicYearId: string;
  academicYearLabel: string;
  streamId: string;
  streamName: string;
  studentCount: number;
}

export async function listBatches(): Promise<BatchRow[]> {
  const [batches, years, streams] = await Promise.all([
    prisma.batch.findMany({
      orderBy: {name: 'asc'},
      include: {_count: {select: {students: true}}},
    }),
    prisma.academicYear.findMany({select: {id: true, label: true}}),
    prisma.stream.findMany({select: {id: true, name: true}}),
  ]);

  const yearLabel = new Map(years.map((year) => [year.id, year.label]));
  const streamName = new Map(streams.map((stream) => [stream.id, stream.name]));

  return batches.map((batch) => ({
    id: batch.id,
    name: batch.name,
    academicYearId: batch.academicYearId,
    academicYearLabel: yearLabel.get(batch.academicYearId) ?? '—',
    streamId: batch.streamId,
    streamName: streamName.get(batch.streamId) ?? '—',
    studentCount: batch._count.students,
  }));
}

export async function createBatch(
  actorId: string,
  input: {name: string; academicYearId: string; streamId: string},
): Promise<BatchRow['id']> {
  const clash = await prisma.batch.findUnique({
    where: {academicYearId_name: {academicYearId: input.academicYearId, name: input.name}},
  });
  if (clash) throw new Error(`There is already a batch called ${input.name} that year`);

  const batch = await prisma.batch.create({data: input});
  await audit({
    actorId,
    action: AUDIT.batchCreated,
    entity: 'Batch',
    entityId: batch.id,
    after: {name: batch.name},
  });
  return batch.id;
}

export async function renameBatch(actorId: string, id: string, name: string): Promise<void> {
  const before = await prisma.batch.findUnique({where: {id}});
  if (!before) throw new Error('That batch does not exist');

  await prisma.batch.update({where: {id}, data: {name}});
  await audit({
    actorId,
    action: AUDIT.batchRenamed,
    entity: 'Batch',
    entityId: id,
    before: {name: before.name},
    after: {name},
  });
}

/**
 * Deletes a batch and the links into it. The students themselves are never
 * touched — a batch is a grouping, not an enrolment.
 */
export async function deleteBatch(actorId: string, id: string): Promise<void> {
  const before = await prisma.batch.findUnique({where: {id}});
  if (!before) return;

  await prisma.$transaction([
    prisma.batchStudent.deleteMany({where: {batchId: id}}),
    prisma.batch.delete({where: {id}}),
  ]);

  await audit({
    actorId,
    action: AUDIT.batchDeleted,
    entity: 'Batch',
    entityId: id,
    before: {name: before.name},
  });
}

export async function removeFromBatch(
  actorId: string,
  batchId: string,
  studentUserIds: readonly string[],
): Promise<number> {
  const removed = await prisma.batchStudent.deleteMany({
    where: {batchId, studentId: {in: [...studentUserIds]}},
  });

  await audit({
    actorId,
    action: AUDIT.studentBatchChanged,
    entity: 'Batch',
    entityId: batchId,
    after: {removed: removed.count},
  });

  return removed.count;
}
