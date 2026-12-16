'use client';

import {useTranslations} from 'next-intl';
import {BottomSheet} from '@astryxdesign/core/BottomSheet';
import {Button} from '@astryxdesign/core/Button';
import {Drawer} from '@astryxdesign/core/Drawer';
import {IconButton} from '@astryxdesign/core/IconButton';
import {NotebookPen, PanelRightClose} from 'lucide-react';
import {NotesBoard} from './NotesBoard';
import {useNotes} from './NotesProvider';
import styles from './Notes.module.css';

/**
 * Where the notes board lives at each width (D-121). Which one shows is pure
 * CSS (Notes.module.css), so the server render and the first client render
 * agree:
 *
 * - desktop, 1280px and up: `NotesRail`, a 300px rail beside Home's main
 *   column that folds to a 48px strip — closed until the student opens it,
 *   and remembered;
 * - tablet, 768–1279px: `NotesHeaderButton`, which opens the board in a
 *   drawer over the page from the right;
 * - phone, under 768px: `NotesFab`, a floating button above the tab bar that
 *   opens the board in a bottom sheet at 85% height.
 */

function openLabel(t: ReturnType<typeof useTranslations>, count: number) {
  return t('openCount', {count});
}

export function NotesRail() {
  const t = useTranslations('home.notes');
  const notes = useNotes();
  const count = notes.notes.length;

  // Until storage has been read, the rail's remembered state is unknown:
  // keep its place, but show neither the closed strip nor the rail, so a
  // student whose rail was open never sees it flash shut first.
  if (!notes.isReady) return <div className={styles.strip} aria-hidden="true" />;

  if (!notes.isRailOpen) {
    return (
      <div className={styles.strip}>
        <button
          type="button"
          className={styles.stripButton}
          aria-label={openLabel(t, count)}
          aria-expanded="false"
          onClick={() => notes.setRailOpen(true)}
        >
          <NotebookPen size={20} aria-hidden="true" />
          <span className={styles.stripCount}>{count}</span>
        </button>
      </div>
    );
  }

  return (
    <aside className={styles.rail} aria-label={t('title')}>
      <NotesBoard
        headerEnd={
          <IconButton
            size="sm"
            variant="ghost"
            label={t('close')}
            icon={<PanelRightClose size={16} aria-hidden="true" />}
            onClick={() => notes.setRailOpen(false)}
          />
        }
      />
    </aside>
  );
}

export function NotesHeaderButton() {
  const t = useTranslations('home.notes');
  const notes = useNotes();
  return (
    <>
      <Button
        variant="secondary"
        icon={<NotebookPen size={16} aria-hidden="true" />}
        label={t('buttonCount', {count: notes.notes.length})}
        onClick={() => notes.setDrawerOpen(true)}
      />
      <Drawer
        isOpen={notes.isDrawerOpen}
        onOpenChange={notes.setDrawerOpen}
        label={t('title')}
        width={320}
        padding={4}
      >
        <NotesBoard />
      </Drawer>
    </>
  );
}

export function NotesFab() {
  const t = useTranslations('home.notes');
  const notes = useNotes();
  return (
    <div className={styles.fab}>
      <IconButton
        size="lg"
        variant="secondary"
        elevation="med"
        label={openLabel(t, notes.notes.length)}
        icon={<NotebookPen size={20} aria-hidden="true" />}
        onClick={() => notes.setSheetOpen(true)}
      />
      <BottomSheet
        isOpen={notes.isSheetOpen}
        onOpenChange={notes.setSheetOpen}
        label={t('title')}
        height="85dvh"
        padding={4}
      >
        <NotesBoard />
      </BottomSheet>
    </div>
  );
}
