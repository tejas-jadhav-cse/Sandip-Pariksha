'use client';

import {useTranslations} from 'next-intl';
import {BottomSheet} from '@astryxdesign/core/BottomSheet';
import {Drawer} from '@astryxdesign/core/Drawer';
import {IconButton} from '@astryxdesign/core/IconButton';
import {LayoutPanel} from '@astryxdesign/core/Layout';
import {useMediaQuery} from '@astryxdesign/core/hooks';
import {useIsPhone} from '@/components/useIsPhone';
import {NotebookPen, PanelRightClose} from 'lucide-react';
import {NotesBoard} from './NotesBoard';
import {useNotes} from './NotesProvider';

/**
 * Where Home's notes live (D-121, D-137). One small button in the page
 * header's right corner opens them at every width; what it opens depends on
 * the room:
 *
 * - desktop, 1280px and up: `NotesPanel`, a `LayoutPanel` in the page frame's
 *   end slot, the Astryx detail-page template's side panel. Open until the
 *   student hides it, and remembered; the button only shows while it is
 *   hidden.
 * - tablet, 768–1279px: a drawer over the page from the right.
 * - phone, under 768px: a bottom sheet at 85% height.
 */

const DESKTOP = '(min-width: 1280px)';

export function NotesAction() {
  const t = useTranslations('home.notes');
  const notes = useNotes();
  const isDesktop = useMediaQuery(DESKTOP);
  const isPhone = useIsPhone();

  // Until storage has been read, whether the panel is open is unknown: show
  // nothing rather than a button that is about to disappear.
  if (!notes.isReady) return null;
  if (isDesktop && notes.isRailOpen) return null;

  const label = t('openCount', {count: notes.notes.length});
  const open = () => {
    if (isDesktop) notes.setRailOpen(true);
    else if (isPhone) notes.setSheetOpen(true);
    else notes.setDrawerOpen(true);
  };

  return (
    <>
      <IconButton
        variant="secondary"
        label={label}
        tooltip={label}
        icon={<NotebookPen size={16} aria-hidden="true" />}
        onClick={open}
      />
      {isDesktop ? null : isPhone ? (
        <BottomSheet
          isOpen={notes.isSheetOpen}
          onOpenChange={notes.setSheetOpen}
          label={t('title')}
          height="85dvh"
          padding={4}
        >
          <NotesBoard />
        </BottomSheet>
      ) : (
        <Drawer
          isOpen={notes.isDrawerOpen}
          onOpenChange={notes.setDrawerOpen}
          label={t('title')}
          width={320}
          padding={4}
        >
          <NotesBoard />
        </Drawer>
      )}
    </>
  );
}

/** The desktop panel, for the page frame's `end` slot. */
export function NotesPanel() {
  const t = useTranslations('home.notes');
  const notes = useNotes();
  const isDesktop = useMediaQuery(DESKTOP);

  if (!isDesktop || !notes.isReady || !notes.isRailOpen) return null;

  return (
    <LayoutPanel width={320} padding={4} hasDivider role="complementary" label={t('title')}>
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
    </LayoutPanel>
  );
}
