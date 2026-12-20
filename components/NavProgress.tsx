'use client';

import {createContext, useCallback, useContext, useEffect, useRef, useState} from 'react';
import {useLinkStatus} from 'next/link';
import {useTranslations} from 'next-intl';
import {Spinner} from '@astryxdesign/core/Spinner';
import styles from './NavProgress.module.css';

/**
 * "The next page is on its way."
 *
 * Every page renders on the server, so after a click the old page stays on
 * screen until the new one arrives — with nothing to say a click landed, a
 * teacher clicks twice. A route-level `loading.tsx` would show a skeleton, but
 * it makes Next stream the page and send its status before `notFound()` or
 * `redirect()` runs (tried and removed, D-120). So instead every app link
 * reports its own pending state (`useLinkStatus`, which is per link) to one
 * Astryx Spinner in the middle of the window, over a blur of the page (D-162).
 *
 * The spinner waits 120ms before showing, so a prefetched page that arrives at
 * once never flashes it. Once shown it stays at least 300ms, then fades the
 * blur and the spinner out together before it unmounts, so the new page is
 * revealed smoothly instead of popping in.
 */

const PendingContext = createContext<(delta: 1 | -1) => void>(() => undefined);

/** Once shown, the overlay stays at least this long, so it never blinks. */
const MIN_SHOWN_MS = 300;
/** Unmount anyway if the closing animation's end event never arrives. */
const CLOSE_FALLBACK_MS = 600;

type Phase = 'hidden' | 'open' | 'closing';

export function NavProgressProvider({children}: {children: React.ReactNode}) {
  const [pending, setPending] = useState(0);
  const [phase, setPhase] = useState<Phase>('hidden');
  const shownAt = useRef(0);
  const report = useCallback((delta: 1 | -1) => {
    setPending((count) => Math.max(0, count + delta));
  }, []);

  useEffect(() => {
    if (pending > 0) {
      if (phase === 'closing') setPhase('open');
      if (phase !== 'hidden') return;
      const timer = window.setTimeout(() => {
        shownAt.current = Date.now();
        setPhase('open');
      }, 120);
      return () => window.clearTimeout(timer);
    }
    if (phase === 'open') {
      const wait = Math.max(0, MIN_SHOWN_MS - (Date.now() - shownAt.current));
      const timer = window.setTimeout(() => setPhase('closing'), wait);
      return () => window.clearTimeout(timer);
    }
    if (phase === 'closing') {
      const timer = window.setTimeout(() => setPhase('hidden'), CLOSE_FALLBACK_MS);
      return () => window.clearTimeout(timer);
    }
  }, [pending, phase]);

  const onAnimationEnd = useCallback((event: React.AnimationEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget) return;
    setPhase((current) => (current === 'closing' ? 'hidden' : current));
  }, []);

  return (
    <PendingContext.Provider value={report}>
      {children}
      {phase !== 'hidden' ? (
        <NavSpinner isClosing={phase === 'closing'} onAnimationEnd={onAnimationEnd} />
      ) : null}
    </PendingContext.Provider>
  );
}

function NavSpinner({
  isClosing,
  onAnimationEnd,
}: {
  isClosing: boolean;
  onAnimationEnd: (event: React.AnimationEvent<HTMLDivElement>) => void;
}) {
  const t = useTranslations('common');
  return (
    <div
      className={styles.overlay}
      data-state={isClosing ? 'closing' : 'open'}
      onAnimationEnd={onAnimationEnd}
    >
      <Spinner size="xl" aria-label={t('loadingPage')} />
    </div>
  );
}

/**
 * Rendered inside each app link (it must be a descendant of Next's `Link` for
 * `useLinkStatus` to see that link). Renders nothing.
 */
export function LinkPendingReporter() {
  const {pending} = useLinkStatus();
  const report = useContext(PendingContext);
  useEffect(() => {
    if (!pending) return;
    report(1);
    return () => report(-1);
  }, [pending, report]);
  return null;
}
