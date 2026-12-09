'use client';

import {useSyncExternalStore} from 'react';

/**
 * Is this a phone-width viewport (spec §5.4's 768px breakpoint)?
 *
 * `useSyncExternalStore` rather than an effect, because the server has to
 * answer too: its snapshot is `false`, so the markup React sends and the
 * markup it first renders in the browser agree, and the phone layout appears
 * on the first commit instead of causing a hydration mismatch.
 *
 * Only for layouts that genuinely cannot be one tree — the concept panel is
 * tabs on a phone and stacked sections on a desktop. Anything that is only a
 * matter of size or arrangement stays a media query in CSS.
 */
const QUERY = '(max-width: 767px)';

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const list = window.matchMedia(QUERY);
  list.addEventListener('change', onChange);
  return () => list.removeEventListener('change', onChange);
}

export function useIsPhone(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}
