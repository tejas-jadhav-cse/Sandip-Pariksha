import {Button} from '@astryxdesign/core/Button';
import {HStack} from '@astryxdesign/core/Stack';
import {ArrowLeft} from 'lucide-react';
import styles from './BackLink.module.css';

/**
 * The one back button (D-127, D-174): an Astryx secondary Button with a left
 * arrow, the same as the app's other buttons, above the title in `PageFrame`'s
 * `before` slot. It is a real link to the page's parent, never history.
 *
 * The label names the destination ("Tests", "All roadmaps"). The row around
 * the button keeps it at its own width inside a stretching stack.
 */
export function BackLink({href, label}: {href: string; label: string}) {
  return (
    <HStack className={styles.back} data-testid="back-button" data-href={href}>
      <Button
        href={href}
        variant="secondary"
        label={label}
        icon={<ArrowLeft size={16} aria-hidden="true" />}
      />
    </HStack>
  );
}
