'use client';

import {createContext, useCallback, useContext, useEffect, useState} from 'react';
import {useLinkStatus} from 'next/link';
import {useTranslations} from 'next-intl';
import {ProgressBar} from '@astryxdesign/core/ProgressBar';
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
 * thin indeterminate bar along the top of the window.
 *
 * The bar waits 120ms before showing, so a prefetched page that arrives at
 * once never flashes it.
 */

const PendingContext = createContext<(delta: 1 | -1) => void>(() => undefined);

export function NavProgressProvider({children}: {children: React.ReactNode}) {
  const [pending, setPending] = useState(0);
  const [isVisible, setIsVisible] = useState(false);
  const report = useCallback((delta: 1 | -1) => {
    setPending((count) => Math.max(0, count + delta));
  }, []);

  useEffect(() => {
    if (pending === 0) {
      setIsVisible(false);
      return;
    }
    const timer = window.setTimeout(() => setIsVisible(true), 120);
    return () => window.clearTimeout(timer);
  }, [pending]);

  return (
    <PendingContext.Provider value={report}>
      {children}
      {isVisible ? <NavProgressBar /> : null}
    </PendingContext.Provider>
  );
}

function NavProgressBar() {
  const t = useTranslations('common');
  return (
    <div className={styles.bar}>
      <ProgressBar label={t('loadingPage')} isLabelHidden isIndeterminate />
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
