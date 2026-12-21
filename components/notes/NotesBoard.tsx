'use client';

import {useEffect, useRef, useState} from 'react';
import {useTranslations} from 'next-intl';
import {AlertDialog} from '@astryxdesign/core/AlertDialog';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {EmptyState} from '@astryxdesign/core/EmptyState';
import {Heading} from '@astryxdesign/core/Heading';
import {IconButton} from '@astryxdesign/core/IconButton';
import {MoreMenu} from '@astryxdesign/core/MoreMenu';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useToast} from '@astryxdesign/core/Toast';
import {NotebookPen, Pencil, Trash2} from 'lucide-react';
import {useNotes} from './NotesProvider';
import {
  MAX_NOTES,
  MAX_NOTE_LENGTH,
  NOTE_LABELS,
  NOTE_STATUSES,
  type Note,
  type NoteStatus,
  inGroup,
} from './notes-store';
import styles from './Notes.module.css';

/**
 * The notes board: quick add, then To do / Doing / Done stacked vertically
 * (D-121). One component for the desktop rail, the tablet drawer and the
 * phone sheet.
 *
 * Patterns taken from the Astryx kanban-board template and nothing more: the
 * card with its label as an Astryx Badge (its colour and its name, so colour
 * is never the only cue, and no coloured strip — D-137), the pointer drag that resolves a group and
 * a slot from the pointer and marks it with a dashed box, and a "Move to…"
 * menu as the keyboard (and touch) alternative to dragging.
 */

interface DropTarget {
  status: NoteStatus;
  index: number;
}

interface DragState {
  id: string;
  dx: number;
  dy: number;
  target: DropTarget | null;
}

/** Pixels of travel before a press becomes a drag, so a click stays a click. */
const DRAG_THRESHOLD = 5;
/** How far outside a group (px) still counts as over it: more than the
 * 12 px gap between groups (Stack gap 3), so a gap always has an owner. */
const GROUP_GAP_REACH = 16;

export function NotesBoard({headerEnd}: {headerEnd?: React.ReactNode}) {
  const t = useTranslations('home.notes');
  const notes = useNotes();
  const showToast = useToast();
  const [draft, setDraft] = useState('');
  const [problem, setProblem] = useState<'limit' | null>(null);
  const [confirm, setConfirm] = useState<'done' | 'all' | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const groupEls = useRef(new Map<NoteStatus, HTMLElement>());
  const cardEls = useRef(new Map<string, HTMLElement>());
  const justDragged = useRef(false);
  const teardownRef = useRef<(() => void) | null>(null);

  useEffect(() => () => teardownRef.current?.(), []);

  const submit = () => {
    const outcome = notes.add(draft);
    if (outcome === 'ok') {
      setDraft('');
      setProblem(null);
    } else if (outcome === 'limit') {
      setProblem('limit');
    }
  };

  const remove = (note: Note) => {
    const removed = notes.remove(note.id);
    if (!removed) return;
    let dismiss: (() => void) | null = null;
    dismiss = showToast({
      body: t('deleted'),
      uniqueID: `note-deleted-${note.id}`,
      endContent: (
        <Button
          size="sm"
          variant="ghost"
          label={t('undo')}
          onClick={() => {
            notes.restore(removed);
            dismiss?.();
          }}
        />
      ),
    });
  };

  // --- Drag ------------------------------------------------------------------

  const targetAt = (x: number, y: number, draggedId: string): DropTarget | null => {
    // The group under the pointer; in the gap between two groups, the nearer
    // one. Were a gap "no group", the open slot would close as the pointer
    // crossed it and every group below would jump up under the pointer.
    let hit: NoteStatus | null = null;
    let nearest = GROUP_GAP_REACH;
    for (const [group, el] of groupEls.current) {
      const rect = el.getBoundingClientRect();
      if (x < rect.left || x > rect.right) continue;
      const distance = y < rect.top ? rect.top - y : y > rect.bottom ? y - rect.bottom : 0;
      if (distance <= nearest) {
        nearest = distance;
        hit = group;
        if (distance === 0) break;
      }
    }
    if (hit) {
      const status = hit;
      const ids = inGroup(notes.notes, status)
        .filter((note) => note.id !== draggedId)
        .map((note) => note.id);
      let index = ids.length;
      for (let i = 0; i < ids.length; i++) {
        const card = cardEls.current.get(ids[i]!);
        if (!card) continue;
        const box = card.getBoundingClientRect();
        if (y < box.top + box.height / 2) {
          index = i;
          break;
        }
      }
      return {status, index};
    }
    return null;
  };

  const onCardPointerDown = (event: React.PointerEvent, id: string) => {
    // Touch scrolls the sheet; on a phone the "Move to…" menu moves a note.
    if (event.pointerType === 'touch' || event.button !== 0 || editingId === id) return;
    if (
      (event.target as HTMLElement).closest('[data-note-control], textarea, input, [role="menu"]')
    ) {
      return;
    }
    const startX = event.clientX;
    const startY = event.clientY;
    let started = false;
    let target: DropTarget | null = null;

    const onMove = (move: PointerEvent) => {
      const dx = move.clientX - startX;
      const dy = move.clientY - startY;
      if (!started && Math.abs(dx) + Math.abs(dy) < DRAG_THRESHOLD) return;
      started = true;
      target = targetAt(move.clientX, move.clientY, id);
      setDrag({id, dx, dy, target});
    };
    const finish = (commit: boolean) => {
      teardownRef.current?.();
      if (commit && started && target) notes.move(id, target.status, target.index);
      if (started) {
        // The click that follows a drag must not open the editor.
        justDragged.current = true;
        window.setTimeout(() => (justDragged.current = false), 0);
      }
      setDrag(null);
    };
    const onUp = () => finish(true);
    const onCancel = () => finish(false);
    const teardown = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      document.body.style.userSelect = '';
      teardownRef.current = null;
    };
    teardownRef.current = teardown;
    document.body.style.userSelect = 'none';
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
  };

  // --- Render ----------------------------------------------------------------

  const groupName = (status: NoteStatus) => t(`group.${status}`);
  const total = notes.notes.length;

  return (
    <Stack gap={4} className={styles.board}>
      <HStack gap={2} hAlign="between" vAlign="center">
        <Heading level={2}>{t('title')}</Heading>
        <HStack gap={1} vAlign="center">
          <MoreMenu
            label={t('boardMenu')}
            size="sm"
            isDisabled={total === 0}
            items={[{label: t('clearAll'), onClick: () => setConfirm('all')}]}
          />
          {headerEnd}
        </HStack>
      </HStack>

      <Stack gap={1}>
        <TextInput
          label={t('add')}
          isLabelHidden
          placeholder={t('addPlaceholder')}
          value={draft}
          onChange={(value: string) => {
            setDraft(value.slice(0, MAX_NOTE_LENGTH));
            setProblem(null);
          }}
          onKeyDown={(event: React.KeyboardEvent) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              submit();
            }
          }}
          autoComplete="off"
        />
        {problem === 'limit' || total >= MAX_NOTES ? (
          <Text type="supporting" color="secondary">
            {t('limit', {max: MAX_NOTES})}
          </Text>
        ) : null}
      </Stack>

      {notes.isReady && total === 0 ? (
        <EmptyState
          isCompact
          headingLevel={3}
          icon={<NotebookPen size={24} aria-hidden="true" />}
          title={t('emptyTitle')}
          description={t('empty')}
        />
      ) : (
        <Stack gap={3}>
          {NOTE_STATUSES.map((status) => {
            const group = inGroup(notes.notes, status);
            // The carried card stays in its list (it follows the pointer by
            // transform); slots are counted among the cards that stay put.
            const visible = group;
            const slotAt = drag?.target?.status === status ? drag.target.index : null;
            const others = visible.filter((note) => note.id !== drag?.id);
            return (
              <section
                key={status}
                ref={(el) => {
                  if (el) groupEls.current.set(status, el);
                  else groupEls.current.delete(status);
                }}
                className={styles.group}
                data-drop={slotAt !== null ? 'true' : undefined}
                aria-label={groupName(status)}
              >
                <Collapsible
                  trigger={
                    <HStack gap={2} vAlign="center">
                      <Text weight="semibold">{groupName(status)}</Text>
                      <Badge variant="neutral" label={String(group.length)} />
                    </HStack>
                  }
                >
                  <ul className={styles.list}>
                    {visible.map((note) => {
                      const position = others.findIndex((item) => item.id === note.id);
                      return (
                        <NoteSlot key={note.id} showSlot={slotAt !== null && position === slotAt}>
                          <NoteCard
                            note={note}
                            position={group.findIndex((item) => item.id === note.id)}
                            groupSize={group.length}
                            isEditing={editingId === note.id}
                            onEdit={(open) => {
                              if (open && justDragged.current) return;
                              setEditingId(open ? note.id : null);
                            }}
                            onDelete={() => remove(note)}
                            drag={drag?.id === note.id ? drag : null}
                            cardRef={(el) => {
                              if (el) cardEls.current.set(note.id, el);
                              else cardEls.current.delete(note.id);
                            }}
                            onPointerDown={(event) => onCardPointerDown(event, note.id)}
                          />
                        </NoteSlot>
                      );
                    })}
                    {slotAt !== null && slotAt >= others.length ? (
                      <li className={styles.slot} aria-hidden="true" />
                    ) : null}
                  </ul>
                  {status === 'done' && group.length > 0 ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      label={t('clearDone')}
                      onClick={() => setConfirm('done')}
                    />
                  ) : null}
                </Collapsible>
              </section>
            );
          })}
        </Stack>
      )}

      <Text type="supporting" color="secondary">
        {notes.isStored ? t('storedHere') : t('notStored')}
      </Text>

      <AlertDialog
        isOpen={confirm === 'done'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t('clearDoneTitle')}
        description={t('clearDoneBody', {count: notes.counts.done})}
        actionLabel={t('clearDone')}
        cancelLabel={t('cancel')}
        onAction={() => {
          notes.clearDone();
          setConfirm(null);
        }}
      />
      <AlertDialog
        isOpen={confirm === 'all'}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={t('clearAllTitle')}
        description={t('clearAllBody')}
        actionLabel={t('clearAll')}
        cancelLabel={t('cancel')}
        onAction={() => {
          notes.clearAll();
          setConfirm(null);
        }}
      />
    </Stack>
  );
}

/** A list slot: the dashed landing box goes in front of the card it precedes. */
function NoteSlot({showSlot, children}: {showSlot: boolean; children: React.ReactNode}) {
  return (
    <>
      {showSlot ? <li className={styles.slot} aria-hidden="true" /> : null}
      {children}
    </>
  );
}

function NoteCard({
  note,
  position,
  groupSize,
  isEditing,
  onEdit,
  onDelete,
  drag,
  cardRef,
  onPointerDown,
}: {
  note: Note;
  position: number;
  groupSize: number;
  isEditing: boolean;
  onEdit: (open: boolean) => void;
  onDelete: () => void;
  drag: DragState | null;
  cardRef: (el: HTMLLIElement | null) => void;
  onPointerDown: (event: React.PointerEvent) => void;
}) {
  const t = useTranslations('home.notes');
  const notes = useNotes();
  const [text, setText] = useState(note.text);

  useEffect(() => {
    if (isEditing) setText(note.text);
  }, [isEditing, note.text]);

  const save = () => {
    notes.edit(note.id, text);
    onEdit(false);
  };

  const moveItems = NOTE_STATUSES.filter((status) => status !== note.status).map((status) => ({
    label: t('moveTo', {group: t(`group.${status}`)}),
    onClick: () => notes.move(note.id, status, 0),
  }));

  return (
    <li
      ref={cardRef}
      className={styles.card}
      data-label={note.label}
      data-status={note.status}
      data-dragging={drag ? 'true' : undefined}
      // Picked up: it follows the pointer and lifts slightly (D-155).
      style={
        drag
          ? {
              transform: `translate(${drag.dx}px, ${drag.dy}px) scale(var(--motion-lift-scale, 1.02))`,
            }
          : undefined
      }
      onPointerDown={onPointerDown}
    >
      {isEditing ? (
        <div className={styles.editor}>
          <TextArea
            label={t('editField')}
            isLabelHidden
            value={text}
            rows={3}
            maxLength={MAX_NOTE_LENGTH}
            onChange={(value: string) => setText(value)}
            onKeyDown={(event: React.KeyboardEvent<HTMLTextAreaElement>) => {
              if (event.key === 'Enter' && !event.shiftKey) {
                event.preventDefault();
                save();
              } else if (event.key === 'Escape') {
                event.preventDefault();
                onEdit(false);
              }
            }}
            onBlur={save}
            hasAutoFocus
          />
        </div>
      ) : (
        <button
          type="button"
          className={styles.text}
          onClick={() => onEdit(true)}
          aria-label={t('editNamed', {text: note.text})}
        >
          {note.text}
        </button>
      )}
      {/* The colour is the card's own tint (D-163); its name stays for
          screen readers so colour is not the only cue. */}
      <span className={styles.srOnly}>{t(`colour.${note.label}`)}</span>
      <div className={styles.actions} data-note-control>
        <IconButton
          size="sm"
          variant="ghost"
          label={t('edit')}
          icon={<Pencil size={16} aria-hidden="true" />}
          onClick={() => onEdit(true)}
        />
        <IconButton
          size="sm"
          variant="ghost"
          label={t('delete')}
          icon={<Trash2 size={16} aria-hidden="true" />}
          onClick={onDelete}
        />
        <MoreMenu
          label={t('moreFor', {text: note.text})}
          size="sm"
          alignment="end"
          items={[
            ...moveItems,
            ...(position > 0
              ? [{label: t('moveUp'), onClick: () => notes.nudge(note.id, -1)}]
              : []),
            ...(position < groupSize - 1
              ? [{label: t('moveDown'), onClick: () => notes.nudge(note.id, 1)}]
              : []),
            {type: 'divider' as const},
            ...NOTE_LABELS.filter((label) => label !== note.label).map((label) => ({
              label: t('labelAs', {colour: t(`colour.${label}`)}),
              onClick: () => notes.label(note.id, label),
            })),
          ]}
        />
      </div>
    </li>
  );
}
