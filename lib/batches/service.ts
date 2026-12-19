import {AUDIT, audit} from '../audit';
import {prisma} from '../prisma';

/**
 * A refusal a teacher can act on; `code` is a message key under
 * `batches.error`, so the screen says it in the teacher's language.
 */
export class BatchError extends Error {
  constructor(
    readonly code: 'nameTaken' | 'batchMissing',
    message: string,
    readonly values: Record<string, string> = {},
  ) {
    super(message);
  }
}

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
  if (clash) {
    throw new BatchError('nameTaken', `There is already a batch called ${input.name} that year`, {
      name: input.name,
    });
  }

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
  if (!before) throw new BatchError('batchMissing', 'That batch does not exist');
  if (before.name === name) return;

  // The same check as creating one: the name is unique within its year.
  const clash = await prisma.batch.findUnique({
    where: {academicYearId_name: {academicYearId: before.academicYearId, name}},
  });
  if (clash) {
    throw new BatchError('nameTaken', `There is already a batch called ${name} that year`, {
      name,
    });
  }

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

/**
 * Takes students out of one batch. Each student gets their own audit entry,
 * as joining a batch does (`moveToBatch`): "when did Aarav leave 12 Sci A IT"
 * is a question about Aarav.
 */
export async function removeFromBatch(
  actorId: string,
  batchId: string,
  studentUserIds: readonly string[],
): Promise<number> {
  const batch = await prisma.batch.findUnique({where: {id: batchId}, select: {name: true}});
  if (!batch) return 0;

  const links = await prisma.batchStudent.findMany({
    where: {batchId, studentId: {in: [...studentUserIds]}},
    select: {studentId: true, student: {select: {prn: true}}},
  });
  if (links.length === 0) return 0;

  const removed = await prisma.batchStudent.deleteMany({
    where: {batchId, studentId: {in: links.map((link) => link.studentId)}},
  });

  for (const link of links) {
    await audit({
      actorId,
      action: AUDIT.studentBatchChanged,
      entity: 'StudentProfile',
      entityId: link.studentId,
      before: {batch: batch.name},
      after: {prn: link.student.prn, removedFrom: batch.name},
    });
  }

  return removed.count;
}

/**
 * Students who could join a batch: its course and academic year, not deleted,
 * not in it already. A batch is a teaching group inside one course (spec
 * §12.3), so a Commerce student is not offered for a Science batch.
 */
export async function batchCandidates(
  batchId: string,
): Promise<{userId: string; prn: string; fullName: string; division: string}[]> {
  const batch = await prisma.batch.findUnique({
    where: {id: batchId},
    select: {streamId: true, academicYearId: true},
  });
  if (!batch) return [];

  return prisma.studentProfile.findMany({
    where: {
      streamId: batch.streamId,
      academicYearId: batch.academicYearId,
      user: {deletedAt: null},
      batches: {none: {batchId}},
    },
    orderBy: [{division: 'asc'}, {fullName: 'asc'}],
    select: {userId: true, prn: true, fullName: true, division: true},
  });
}

/** Who is in one batch, for its member list (spec §12.3 Batches). */
export async function batchMembers(
  batchId: string,
): Promise<{userId: string; prn: string; fullName: string; division: string}[]> {
  const links = await prisma.batchStudent.findMany({
    where: {batchId, student: {user: {deletedAt: null}}},
    select: {
      student: {select: {userId: true, prn: true, fullName: true, division: true}},
    },
  });
  return links
    .map((link) => link.student)
    .sort((a, b) => a.division.localeCompare(b.division) || a.fullName.localeCompare(b.fullName));
}
