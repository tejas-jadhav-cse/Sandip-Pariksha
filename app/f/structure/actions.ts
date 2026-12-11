'use server';

import type {StructureAction} from '@/components/structure/types';
import {requireAction} from '@/lib/auth/current-user';
import {
  addChapter,
  addClass,
  addCourse,
  addSubject,
  deleteNode,
  renameNode,
  setArchived,
} from '@/lib/structure/service';

/**
 * One action for the whole tree (M10A §7.0).
 *
 * A server action per verb per level would be twenty-odd exports that all
 * check the same thing; one tagged union is checked once and dispatched
 * once, and the capability check sits where it cannot be skipped.
 */
export async function structureAction(
  action: StructureAction,
): Promise<{ok: boolean; message?: string}> {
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
    case 'delete':
      return deleteNode(user, action.level, action.id);
  }
}
