import {describe, expect, it} from 'vitest';
import {
  MAX_NOTES,
  type KeyValueStore,
  type Note,
  addNote,
  clearDone,
  cleanText,
  countByStatus,
  editNote,
  inGroup,
  loadNotes,
  loadRailOpen,
  moveNote,
  notesKey,
  nudgeNote,
  removeNote,
  restoreNote,
  saveNotes,
  saveRailOpen,
  setLabel,
  storageWorks,
} from '../../components/notes/notes-store';

function memory(): KeyValueStore & {data: Map<string, string>} {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => void data.set(key, value),
    removeItem: (key) => void data.delete(key),
  };
}

const broken: KeyValueStore = {
  getItem: () => {
    throw new Error('blocked');
  },
  setItem: () => {
    throw new Error('blocked');
  },
  removeItem: () => {
    throw new Error('blocked');
  },
};

function note(id: string, status: Note['status'] = 'todo'): Note {
  return {id, text: id, label: 'blue', status, createdAt: 1};
}

describe('notes: editing', () => {
  it('adds to the top of To do, trimmed and capped at 200 characters', () => {
    const result = addNote([note('a')], `  ${'x'.repeat(250)}  `, 'b', 5);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.notes[0]).toMatchObject({id: 'b', status: 'todo', label: 'blue'});
    expect(result.notes[0]!.text).toHaveLength(200);
  });

  it('refuses an empty note and the 101st', () => {
    expect(addNote([], '   ', 'a', 1)).toEqual({ok: false, reason: 'empty'});
    const full = Array.from({length: MAX_NOTES}, (_, i) => note(String(i)));
    expect(addNote(full, 'one more', 'x', 1)).toEqual({ok: false, reason: 'limit'});
  });

  it('edits text and label, and ignores an edit to nothing', () => {
    const notes = [note('a')];
    expect(editNote(notes, 'a', 'revise PHP')[0]!.text).toBe('revise PHP');
    expect(editNote(notes, 'a', '   ')[0]!.text).toBe('a');
    expect(setLabel(notes, 'a', 'red')[0]!.label).toBe('red');
  });

  it('collapses runs of whitespace', () => {
    expect(cleanText(' ask   about\n\n<form> ')).toBe('ask about <form>');
  });
});

describe('notes: delete and undo', () => {
  it('puts a deleted note back where it was', () => {
    const notes = [note('a'), note('b'), note('c')];
    const {notes: after, removed} = removeNote(notes, 'b');
    expect(after.map((n) => n.id)).toEqual(['a', 'c']);
    expect(restoreNote(after, removed!).map((n) => n.id)).toEqual(['a', 'b', 'c']);
  });

  it('does not restore twice', () => {
    const notes = [note('a')];
    const {removed} = removeNote(notes, 'a');
    expect(restoreNote(notes, removed!)).toHaveLength(1);
  });
});

describe('notes: moving', () => {
  const board = [note('t1'), note('t2'), note('d1', 'doing'), note('x1', 'done')];

  it('moves between groups at the given slot', () => {
    const moved = moveNote(board, 't2', 'doing', 0);
    expect(inGroup(moved, 'doing').map((n) => n.id)).toEqual(['t2', 'd1']);
    expect(inGroup(moved, 'todo').map((n) => n.id)).toEqual(['t1']);
  });

  it('moves to the end of a group, and into an empty one', () => {
    expect(inGroup(moveNote(board, 't1', 'doing', 9), 'doing').map((n) => n.id)).toEqual([
      'd1',
      't1',
    ]);
    const emptyDoing = moveNote(board, 'd1', 'done', 0);
    expect(inGroup(moveNote(emptyDoing, 't1', 'doing', 0), 'doing').map((n) => n.id)).toEqual([
      't1',
    ]);
  });

  it('reorders inside a group, one step at a time', () => {
    expect(inGroup(nudgeNote(board, 't2', -1), 'todo').map((n) => n.id)).toEqual(['t2', 't1']);
    expect(inGroup(nudgeNote(board, 't1', -1), 'todo').map((n) => n.id)).toEqual(['t1', 't2']);
  });

  it('counts each group and clears Done', () => {
    expect(countByStatus(board)).toEqual({todo: 2, doing: 1, done: 1});
    expect(clearDone(board).some((n) => n.status === 'done')).toBe(false);
  });
});

describe('notes: storage', () => {
  it('round-trips under a key per student', () => {
    const store = memory();
    expect(saveNotes(store, 'student-a', [note('a')])).toBe(true);
    expect(loadNotes(store, 'student-a').map((n) => n.id)).toEqual(['a']);
    expect(loadNotes(store, 'student-b')).toEqual([]);
    expect([...store.data.keys()]).toEqual([notesKey('student-a')]);
  });

  it('skips malformed entries and survives garbage', () => {
    const store = memory();
    store.setItem(
      notesKey('s'),
      JSON.stringify([note('ok'), {id: 1}, {...note('bad'), status: 'later'}]),
    );
    expect(loadNotes(store, 's').map((n) => n.id)).toEqual(['ok']);
    store.setItem(notesKey('s'), '{not json');
    expect(loadNotes(store, 's')).toEqual([]);
  });

  it('never throws when the browser refuses storage', () => {
    expect(storageWorks(broken)).toBe(false);
    expect(storageWorks(null)).toBe(false);
    expect(loadNotes(broken, 's')).toEqual([]);
    expect(saveNotes(broken, 's', [note('a')])).toBe(false);
    expect(loadRailOpen(broken, 's')).toBe(true);
    expect(() => saveRailOpen(broken, 's', true)).not.toThrow();
  });

  it('keeps the rail open until the student hides it', () => {
    const store = memory();
    expect(loadRailOpen(store, 's')).toBe(true);
    saveRailOpen(store, 's', false);
    expect(loadRailOpen(store, 's')).toBe(false);
    saveRailOpen(store, 's', true);
    expect(loadRailOpen(store, 's')).toBe(true);
    expect(storageWorks(store)).toBe(true);
  });
});
