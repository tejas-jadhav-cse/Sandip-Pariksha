'use client';

import {Banner} from '@astryxdesign/core/Banner';
import {Stack} from '@astryxdesign/core/Stack';

/**
 * The message strip inside a sign-in card.
 *
 * The design canvas has no error state for these screens, so this follows its
 * own vocabulary instead of inventing one: an Astryx Banner in the card's gap,
 * error tone for a refusal, warning tone for a lockout, info for an
 * instruction — the same muted fills the status pills use (spec §5.4).
 *
 * The wrapper renders as `<output>`, which is a live region by default, so a
 * screen reader announces the failure instead of leaving the person to hunt
 * for what changed after the form came back.
 */
export function FormBanner({
  status = 'error',
  title,
  description,
}: {
  status?: 'info' | 'warning' | 'error' | 'success';
  title: React.ReactNode;
  description?: React.ReactNode;
}) {
  return (
    <Stack as="output" width="100%">
      <Banner status={status} title={title} description={description} collapsible={false} />
    </Stack>
  );
}
