'use client';

import Link from 'next/link';
import {ArrowLeft} from 'lucide-react';
import {useEffect, useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {useTranslations} from 'next-intl';
import styles from './AllRoadmapsButton.module.css';

/**
 * Back to the list of roadmaps (M10A polish, item 3).
 *
 * It was a bare text link, which on a header full of buttons read as prose
 * rather than as the way out. One component, used by the student viewer and
 * the faculty preview, so the two cannot drift.
 *
 * A link rendered as a button, not a button that navigates: middle-click,
 * Ctrl-click and "open in new tab" all have to keep working, and a `<button>`
 * with an onClick breaks every one of them.
 */

/** Below this there is no room for the words beside a title. */
const ICON_ONLY_WIDTH = 480;

export function AllRoadmapsButton({href = '/s/roadmap'}: {href?: string}) {
  const t = useTranslations('roadmap');
  const [isTight, setIsTight] = useState(false);

  // Measured after mount: the server has no window, and guessing would make
  // the first paint disagree with the second.
  useEffect(() => {
    const tight = window.matchMedia(`(max-width: ${ICON_ONLY_WIDTH - 1}px)`);
    setIsTight(tight.matches);
    const onChange = (event: MediaQueryListEvent) => setIsTight(event.matches);
    tight.addEventListener('change', onChange);
    return () => tight.removeEventListener('change', onChange);
  }, []);

  return (
    <span className={isTight ? styles.tight : undefined}>
      <Button
        as={Link}
        href={href}
        variant="secondary"
        size="md"
        icon={<ArrowLeft size={16} />}
        isIconOnly={isTight}
        label={t('allRoadmaps')}
      />
    </span>
  );
}
