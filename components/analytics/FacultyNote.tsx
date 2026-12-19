'use client';

import {useState, useTransition} from 'react';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {TextArea} from '@astryxdesign/core/TextArea';
import {useToast} from '@astryxdesign/core/Toast';

/**
 * A teacher's private note on a student (spec §14.2).
 *
 * The only writable control on the profile, so it is the only client
 * component on it. It saves on a button rather than on every keystroke: this
 * is the one field here a student must never see, and a half-typed thought
 * autosaving itself is how the wrong sentence ends up on a record.
 */

export function FacultyNote({
  userId,
  initial,
  save,
}: {
  userId: string;
  initial: string;
  save: (userId: string, note: string) => Promise<{ok: boolean}>;
}) {
  const t = useTranslations('profile');
  const [note, setNote] = useState(initial);
  const [saved, setSaved] = useState(false);
  // What the server last kept, so Save wakes again after a change.
  const [stored, setStored] = useState(initial);
  const [pending, startTransition] = useTransition();
  const showToast = useToast();

  return (
    <Stack gap={2}>
      <TextArea
        label={t('noteLabel')}
        value={note}
        onChange={(value: string) => {
          setNote(value);
          setSaved(false);
        }}
        placeholder={t('notePlaceholder')}
        rows={3}
        width="100%"
      />
      <HStack gap={2} vAlign="center" wrap="wrap">
        <Button
          variant="secondary"
          size="sm"
          label={t('saveNote')}
          isLoading={pending}
          isDisabled={pending || note === stored}
          onClick={() =>
            startTransition(async () => {
              let ok = false;
              try {
                ok = (await save(userId, note)).ok;
              } catch {
                ok = false;
              }
              // A failed save must never look like a saved one.
              if (ok) {
                setSaved(true);
                setStored(note);
                showToast({body: t('noteSavedToast')});
              } else {
                showToast({body: t('noteFailed'), type: 'error'});
              }
            })
          }
        />
        {saved ? (
          <Text type="supporting" color="secondary">
            {t('noteSaved')}
          </Text>
        ) : (
          <Text type="supporting" color="secondary">
            {t('notePrivate')}
          </Text>
        )}
      </HStack>
    </Stack>
  );
}
