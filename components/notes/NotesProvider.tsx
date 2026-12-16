'use client';

import {createContext, useCallback, useContext, useEffect, useMemo, useRef, useState} from 'react';
import {
  type Note,
  type NoteLabel,
  type NoteStatus,
  type Removed,
  addNote,
  browserStore,
  clearDone,
  countByStatus,
  editNote,
  loadNotes,
  loadRailOpen,
  moveNote,
  nudgeNote,
  removeNote,
  restoreNote,
  saveNotes,
  saveRailOpen,
  setLabel,
  storageWorks,
} from './notes-store';

/**
 * Home's notes state, shared by the desktop rail, the tablet drawer and the
 * phone sheet, plus the header and floating buttons that open them (D-121).
 *
 * Browser only. Nothing here calls the server: the notes, and whether the
 * rail is open, live in `localStorage` under keys scoped to `userId`.
 */

interface NotesState {
  notes: Note[];
  counts: Record<NoteStatus, number>;
  /** False until the first read from storage, so nothing flashes. */
  isReady: boolean;
  /** False when this browser will not keep anything (private window). */
  isStored: boolean;
  add: (text: string) => 'ok' | 'empty' | 'limit';
  edit: (id: string, text: string) => void;
  label: (id: string, label: NoteLabel) => void;
  move: (id: string, status: NoteStatus, index: number) => void;
  nudge: (id: string, step: -1 | 1) => void;
  remove: (id: string) => Removed | null;
  restore: (removed: Removed) => void;
  clearDone: () => void;
  clearAll: () => void;
  isRailOpen: boolean;
  setRailOpen: (open: boolean) => void;
  isDrawerOpen: boolean;
  setDrawerOpen: (open: boolean) => void;
  isSheetOpen: boolean;
  setSheetOpen: (open: boolean) => void;
}

const NotesContext = createContext<NotesState | null>(null);

export function useNotes(): NotesState {
  const value = useContext(NotesContext);
  if (!value) throw new Error('useNotes must be used inside NotesProvider');
  return value;
}

function newId(): string {
  try {
    return crypto.randomUUID();
  } catch {
    return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  }
}

export function NotesProvider({userId, children}: {userId: string; children: React.ReactNode}) {
  const [notes, setNotes] = useState<Note[]>([]);
  const [isReady, setReady] = useState(false);
  const [isStored, setStored] = useState(true);
  const [isRailOpen, setRailOpenState] = useState(false);
  const [isDrawerOpen, setDrawerOpen] = useState(false);
  const [isSheetOpen, setSheetOpen] = useState(false);
  const loaded = useRef(false);

  useEffect(() => {
    const store = browserStore();
    const works = storageWorks(store);
    setStored(works);
    setNotes(works ? loadNotes(store, userId) : []);
    setRailOpenState(works ? loadRailOpen(store, userId) : false);
    loaded.current = true;
    setReady(true);
  }, [userId]);

  // Every change is written straight back; a failed write means this browser
  // stopped keeping things, and the board says so.
  useEffect(() => {
    if (!loaded.current) return;
    if (!saveNotes(browserStore(), userId, notes)) setStored(false);
  }, [notes, userId]);

  const setRailOpen = useCallback(
    (open: boolean) => {
      setRailOpenState(open);
      saveRailOpen(browserStore(), userId, open);
    },
    [userId],
  );

  const add = useCallback(
    (text: string) => {
      const result = addNote(notes, text, newId(), Date.now());
      if (!result.ok) return result.reason;
      setNotes(result.notes);
      return 'ok' as const;
    },
    [notes],
  );

  const remove = useCallback(
    (id: string) => {
      const result = removeNote(notes, id);
      setNotes(result.notes);
      return result.removed;
    },
    [notes],
  );

  const value = useMemo<NotesState>(
    () => ({
      notes,
      counts: countByStatus(notes),
      isReady,
      isStored,
      add,
      edit: (id, text) => setNotes((current) => editNote(current, id, text)),
      label: (id, label) => setNotes((current) => setLabel(current, id, label)),
      move: (id, status, index) => setNotes((current) => moveNote(current, id, status, index)),
      nudge: (id, step) => setNotes((current) => nudgeNote(current, id, step)),
      remove,
      restore: (removed) => setNotes((current) => restoreNote(current, removed)),
      clearDone: () => setNotes((current) => clearDone(current)),
      clearAll: () => setNotes([]),
      isRailOpen,
      setRailOpen,
      isDrawerOpen,
      setDrawerOpen,
      isSheetOpen,
      setSheetOpen,
    }),
    [notes, isReady, isStored, add, remove, isRailOpen, setRailOpen, isDrawerOpen, isSheetOpen],
  );

  return <NotesContext.Provider value={value}>{children}</NotesContext.Provider>;
}
