'use client';

import {useEffect, useState} from 'react';
import Link from 'next/link';
import {ArrowLeft} from 'lucide-react';
import {Button} from '@astryxdesign/core/Button';
import styles from './BackButton.module.css';

/**
 * The one back button (D-127).
 *
 * An Astryx secondary Button with a leading arrow, rendered as a Next
 * `Link` — a real link, so middle-click and "open in new tab" work — that
 * goes to the page's real parent, never `router.back()`: a student who
 * arrived from a bookmark has no history to go back to, and the parent is
 * where they belong. The label names the destination ("Students", "All
 * roadmaps"), not "Back".
 *
 * It sits at the left of the page header, before the title. 44 px tall on a
 * phone; with `isCompact`, below 480 px it drops its words and keeps them as
 * its accessible name.
 */

/** Below this there is no room for the words beside a title. */
const ICON_ONLY_WIDTH = 480;

export function BackButton({
  href,
  label,
  isCompact = false,
}: {
  href: string;
  label: string;
  isCompact?: boolean;
}) {
  const [isTight, setIsTight] = useState(false);

  // Measured after mount: the server has no window, and guessing would make
  // the first paint disagree with the second.
  useEffect(() => {
    if (!isCompact) return;
    const tight = window.matchMedia(`(max-width: ${ICON_ONLY_WIDTH - 1}px)`);
    setIsTight(tight.matches);
    const onChange = (event: MediaQueryListEvent) => setIsTight(event.matches);
    tight.addEventListener('change', onChange);
    return () => tight.removeEventListener('change', onChange);
  }, [isCompact]);

  return (
    <span
      className={`${styles.back} ${isTight ? styles.tight : ''}`}
      data-testid="back-button"
      data-href={href}
    >
      <Button
        as={Link}
        href={href}
        variant="secondary"
        size="md"
        icon={<ArrowLeft size={16} aria-hidden="true" />}
        isIconOnly={isTight}
        label={label}
      />
    </span>
  );
}
