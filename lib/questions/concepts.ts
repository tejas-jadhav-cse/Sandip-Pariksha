import {AUDIT, audit} from '../audit';
import {prisma} from '../prisma';

/**
 * Tidying the concept list a question is tagged to (D-123).
 *
 * Concepts are created from each chapter's roadmap, so there is no syllabus
 * screen to edit them on. A teacher who finds two concepts that are one, or
 * a name the poster got wrong, fixes it here — from the Question bank's tag
 * picker, where the list actually matters.
 */

/** Why a rename or merge was refused; a message key under `questions.error`. */
export type ConceptErrorCode =
  'conceptNameLength' | 'conceptGone' | 'mergeSame' | 'mergeOtherChapter';

export class ConceptError extends Error {
  constructor(
    message: string,
    readonly code: ConceptErrorCode,
  ) {
    super(message);
  }
}

export async function renameConcept(
  actorId: string,
  conceptId: string,
  rawName: string,
): Promise<void> {
  const name = rawName.trim().replace(/\s+/g, ' ');
  if (name.length < 2 || name.length > 160) {
    throw new ConceptError('A concept name is 2 to 160 characters.', 'conceptNameLength');
  }

  const concept = await prisma.concept.findUnique({
    where: {id: conceptId},
    select: {id: true, code: true, name: true},
  });
  if (!concept) throw new ConceptError('That concept is no longer there.', 'conceptGone');
  if (concept.name === name) return;

  await prisma.concept.update({where: {id: conceptId}, data: {name}});
  await audit({
    actorId,
    action: AUDIT.conceptRenamed,
    entity: 'Concept',
    entityId: conceptId,
    before: {code: concept.code, name: concept.name},
    after: {code: concept.code, name},
  });
}

/**
 * Folds one concept into another of the same chapter: its questions and the
 * students' per-concept results move across, then it goes. One transaction,
 * so a half-done merge never leaves questions pointing nowhere.
 */
export async function mergeConcepts(
  actorId: string,
  fromId: string,
  intoId: string,
): Promise<{questionsMoved: number}> {
  if (fromId === intoId) {
    throw new ConceptError('Pick a different concept to merge into.', 'mergeSame');
  }

  const [from, into] = await Promise.all(
    [fromId, intoId].map((id) =>
      prisma.concept.findUnique({
        where: {id},
        select: {id: true, code: true, name: true, topic: {select: {chapterId: true}}},
      }),
    ),
  );
  if (!from || !into) throw new ConceptError('That concept is no longer there.', 'conceptGone');
  if (from.topic.chapterId !== into.topic.chapterId) {
    throw new ConceptError('Only concepts of the same chapter can be merged.', 'mergeOtherChapter');
  }

  const questionsMoved = await prisma.$transaction(async (tx) => {
    const moved = await tx.question.updateMany({
      where: {conceptId: from.id},
      data: {conceptId: into.id},
    });

    const stats = await tx.conceptStat.findMany({where: {conceptId: from.id}});
    for (const stat of stats) {
      await tx.conceptStat.upsert({
        where: {userId_conceptId: {userId: stat.userId, conceptId: into.id}},
        create: {...stat, conceptId: into.id},
        update: {
          attempts: {increment: stat.attempts},
          correct: {increment: stat.correct},
          lastAt: stat.lastAt,
        },
      });
    }

    await tx.concept.delete({where: {id: from.id}});
    return moved.count;
  });

  await audit({
    actorId,
    action: AUDIT.conceptMerged,
    entity: 'Concept',
    entityId: into.id,
    before: {from: {code: from.code, name: from.name}},
    after: {into: {code: into.code, name: into.name}, questionsMoved},
  });

  return {questionsMoved};
}
