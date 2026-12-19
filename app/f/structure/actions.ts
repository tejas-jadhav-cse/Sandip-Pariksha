'use server';

import {revalidatePath} from 'next/cache';
import type {StructureAction} from '@/components/structure/types';
import {requireAction} from '@/lib/auth/current-user';
import {
  type DeleteImpact,
  type DeleteLevel,
  type DeleteOutcome,
  type DeleteRefusal,
  deleteImpact,
  deleteStructureItem,
} from '@/lib/structure/delete';
import {
  type StructureOutcome,
  addChapter,
  addClass,
  addCourse,
  addSubject,
  renameNode,
  setArchived,
} from '@/lib/structure/service';

/**
 * One action for adding, renaming and archiving (M10A §7.0).
 *
 * A server action per verb per level would be twenty-odd exports that all
 * check the same thing; one tagged union is checked once and dispatched
 * once, and the capability check sits where it cannot be skipped.
 */
export async function structureAction(action: StructureAction): Promise<StructureOutcome> {
  const user = await requireAction('structure.manage');

  switch (action.kind) {
    case 'addClass':
      return addClass(user, action);
    case 'addCourse':
      return addCourse(user, action);
    case 'addSubject':
      return addSubject(user, action);
    case 'addChapter':
      return addChapter(user, action);
    case 'rename':
      return renameNode(user, action.level, action.id, action.name);
    case 'archive':
      return setArchived(user, action.level, action.id, action.archived);
  }
}

/** What a delete would take with it, and whether it is blocked (D-124). */
export async function structureDeleteImpact(
  level: DeleteLevel,
  id: string,
): Promise<DeleteImpact | DeleteRefusal> {
  const user = await requireAction('structure.manage');
  return deleteImpact(user, level, id);
}

/**
 * The four deletes (D-124). Each checks the role and ownership again, runs in
 * one transaction and writes an audit entry naming the item and its counts.
 * `confirm` is the name the teacher typed.
 */
async function remove(level: DeleteLevel, id: string, confirm: string): Promise<DeleteOutcome> {
  const user = await requireAction('structure.manage');
  const outcome = await deleteStructureItem(user, level, id, confirm);
  if (outcome.ok) {
    revalidatePath('/f/structure');
    revalidatePath('/f/questions');
    revalidatePath('/f/roadmaps');
  }
  return outcome;
}

export async function deleteClass(id: string, confirm: string): Promise<DeleteOutcome> {
  return remove('class', id, confirm);
}

export async function deleteCourse(id: string, confirm: string): Promise<DeleteOutcome> {
  return remove('course', id, confirm);
}

export async function deleteSubject(id: string, confirm: string): Promise<DeleteOutcome> {
  return remove('subject', id, confirm);
}

export async function deleteChapter(id: string, confirm: string): Promise<DeleteOutcome> {
  return remove('chapter', id, confirm);
}
