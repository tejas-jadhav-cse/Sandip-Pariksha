import {Link} from '@astryxdesign/core/Link';
import {HStack} from '@astryxdesign/core/Stack';
import {ArrowLeft} from 'lucide-react';
import styles from './BackLink.module.css';

/**
 * The way back to a page's real parent (D-127), as the Astryx detail-page
 * template draws it: a secondary link with a left arrow above the title, in
 * `PageFrame`'s `before` slot (D-137). It replaces the button-style
 * `BackButton` on pages that use the frame; faculty pages move in their phase.
 *
 * The label names the destination ("Tests", "All roadmaps"). `back-button`
 * stays the test hook, so the back-button e2e spec covers both.
 */
export function BackLink({href, label}: {href: string; label: string}) {
  return (
    <HStack className={styles.back} data-testid="back-button" data-href={href}>
      <Link href={href} color="secondary">
        <HStack as="span" gap={1} vAlign="center">
          <ArrowLeft size={16} aria-hidden="true" />
          {label}
        </HStack>
      </Link>
    </HStack>
  );
}
