/**
 * The student's Home notes (D-121): pure operations plus the one place that
 * touches `localStorage`.
 *
 * Notes are temporary and local by design. They live only in this browser,
 * under one key per signed-in student, so two students sharing a lab PC never
 * see each other's notes. There is no model, route, action or analytics event
 * for them anywhere: nothing about a note ever leaves the browser. Every
 * storage call is wrapped, because private windows and locked-down lab
 * browsers throw on access — the board then simply works in memory.
 */

export const NOTE_STATUSES = ['todo', 'doing', 'done'] as const;
export type NoteStatus = (typeof NOTE_STATUSES)[number];

/** Five label colours, each a muted tone of the Astryx Neutral palette. */
export const NOTE_LABELS = ['blue', 'green', 'yellow', 'red', 'purple'] as const;
export type NoteLabel = (typeof NOTE_LABELS)[number];

export interface Note {
  id: string;
  text: string;
  label: NoteLabel;
  status: NoteStatus;
  createdAt: number;
}

export const MAX_NOTES = 100;
export const MAX_NOTE_LENGTH = 200;

/** Notes are kept in one flat list; a group's order is the list's order. */
export type Notes = readonly Note[];

export function notesKey(userId: string): string {
  return `lms.notes.v1.${userId}`;
}

export function railKey(userId: string): string {
  return `lms.notes.rail.v1.${userId}`;
}

export function cleanText(text: string): string {
  return Array.from(text.trim().replace(/\s+/g, ' ')).slice(0, MAX_NOTE_LENGTH).join('');
}

export function inGroup(notes: Notes, status: NoteStatus): Note[] {
  return notes.filter((note) => note.status === status);
}

export function countByStatus(notes: Notes): Record<NoteStatus, number> {
  const counts: Record<NoteStatus, number> = {todo: 0, doing: 0, done: 0};
  for (const note of notes) counts[note.status] += 1;
  return counts;
}

export type AddResult = {ok: true; notes: Note[]} | {ok: false; reason: 'empty' | 'limit'};

/** A new note goes to the top of To do. */
export function addNote(notes: Notes, text: string, id: string, now: number): AddResult {
  const clean = cleanText(text);
  if (!clean) return {ok: false, reason: 'empty'};
  if (notes.length >= MAX_NOTES) return {ok: false, reason: 'limit'};
  const note: Note = {id, text: clean, label: 'blue', status: 'todo', createdAt: now};
  return {ok: true, notes: [note, ...notes]};
}

export function editNote(notes: Notes, id: string, text: string): Note[] {
  const clean = cleanText(text);
  if (!clean) return [...notes];
  return notes.map((note) => (note.id === id ? {...note, text: clean} : note));
}

export function setLabel(notes: Notes, id: string, label: NoteLabel): Note[] {
  return notes.map((note) => (note.id === id ? {...note, label} : note));
}

/** What a delete removed, so Undo can put it back where it was. */
export interface Removed {
  note: Note;
  index: number;
}

export function removeNote(notes: Notes, id: string): {notes: Note[]; removed: Removed | null} {
  const index = notes.findIndex((note) => note.id === id);
  if (index === -1) return {notes: [...notes], removed: null};
  return {
    notes: [...notes.slice(0, index), ...notes.slice(index + 1)],
    removed: {note: notes[index]!, index},
  };
}

export function restoreNote(notes: Notes, removed: Removed): Note[] {
  if (notes.some((note) => note.id === removed.note.id)) return [...notes];
  const at = Math.min(removed.index, notes.length);
  return [...notes.slice(0, at), removed.note, ...notes.slice(at)];
}

/**
 * Moves a note into `status` at `index` among that group's other notes (the
 * moved note itself not counted). Every other note keeps its relative order.
 */
export function moveNote(notes: Notes, id: string, status: NoteStatus, index: number): Note[] {
  const moving = notes.find((note) => note.id === id);
  if (!moving) return [...notes];
  const rest = notes.filter((note) => note.id !== id);
  const updated: Note = {...moving, status};
  const group = rest.filter((note) => note.status === status);
  const anchor = group[Math.max(0, index)];
  if (!anchor) {
    // After the last note of that group, or at the end if the group is empty.
    const last = group[group.length - 1];
    if (!last) return [...rest, updated];
    const at = rest.indexOf(last) + 1;
    return [...rest.slice(0, at), updated, ...rest.slice(at)];
  }
  const at = rest.indexOf(anchor);
  return [...rest.slice(0, at), updated, ...rest.slice(at)];
}

/** One step up or down inside its own group (the keyboard's reorder). */
export function nudgeNote(notes: Notes, id: string, step: -1 | 1): Note[] {
  const note = notes.find((item) => item.id === id);
  if (!note) return [...notes];
  const group = inGroup(notes, note.status);
  const position = group.findIndex((item) => item.id === id);
  const target = position + step;
  if (target < 0 || target >= group.length) return [...notes];
  return moveNote(notes, id, note.status, target);
}

export function clearDone(notes: Notes): Note[] {
  return notes.filter((note) => note.status !== 'done');
}

// --- Storage ----------------------------------------------------------------

/** The slice of the Storage interface this file needs; tests pass a fake. */
export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** Whether writes actually stick (private windows can throw or no-op). */
export function storageWorks(store: KeyValueStore | null): boolean {
  if (!store) return false;
  try {
    const probe = 'lms.notes.probe';
    store.setItem(probe, '1');
    const ok = store.getItem(probe) === '1';
    store.removeItem(probe);
    return ok;
  } catch {
    return false;
  }
}

function isNote(value: unknown): value is Note {
  if (!value || typeof value !== 'object') return false;
  const note = value as Record<string, unknown>;
  return (
    typeof note.id === 'string' &&
    typeof note.text === 'string' &&
    typeof note.createdAt === 'number' &&
    (NOTE_STATUSES as readonly unknown[]).includes(note.status) &&
    (NOTE_LABELS as readonly unknown[]).includes(note.label)
  );
}

/** Reads a student's notes; anything unreadable or malformed is skipped. */
export function loadNotes(store: KeyValueStore | null, userId: string): Note[] {
  if (!store) return [];
  try {
    const raw = store.getItem(notesKey(userId));
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(isNote)
      .slice(0, MAX_NOTES)
      .map((note) => ({...note, text: cleanText(note.text)}));
  } catch {
    return [];
  }
}

/** Writes a student's notes; false if the browser would not keep them. */
export function saveNotes(store: KeyValueStore | null, userId: string, notes: Notes): boolean {
  if (!store) return false;
  try {
    if (notes.length === 0) store.removeItem(notesKey(userId));
    else store.setItem(notesKey(userId), JSON.stringify(notes));
    return true;
  } catch {
    return false;
  }
}

export function loadRailOpen(store: KeyValueStore | null, userId: string): boolean {
  try {
    // Closed until the student opens it (progressive disclosure).
    return store?.getItem(railKey(userId)) === '1';
  } catch {
    return false;
  }
}

export function saveRailOpen(store: KeyValueStore | null, userId: string, open: boolean): void {
  try {
    store?.setItem(railKey(userId), open ? '1' : '0');
  } catch {
    // Not remembered; the rail still opens and closes for this visit.
  }
}

/** `window.localStorage`, or null where even touching it throws. */
export function browserStore(): KeyValueStore | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}
