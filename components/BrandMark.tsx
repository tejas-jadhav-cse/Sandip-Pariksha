import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {monogram} from '@/lib/monogram';
import styles from './BrandMark.module.css';

/**
 * Logo plus a two-line name, used at the top of the sign-in screens and the
 * About page. `md` is the 44px desktop lockup, `sm` the 36px one used on
 * mobile and on the super-admin page.
 *
 * The logo is whatever the branding points at (Phase 2 §G1.3); without one,
 * the app's initials stand in, so there is never an empty "Logo" box.
 */
export function BrandMark({
  title,
  subtitle,
  logoPath,
  size = 'md',
  titleWeight = 'semibold',
}: {
  title: string;
  subtitle: string;
  logoPath?: string | null;
  size?: 'sm' | 'md';
  titleWeight?: 'semibold' | 'bold';
}) {
  return (
    <HStack gap={size === 'md' ? 3 : 2} vAlign="center">
      {logoPath ? (
        // A plain <img>: the logo may be an external https URL the image
        // optimiser has not been told about, and it is a few kilobytes.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={logoPath} alt="" className={`${styles.logo} ${styles[size]}`} />
      ) : (
        <Text
          as="span"
          weight="bold"
          aria-hidden="true"
          className={`${styles.slot} ${styles[size]}`}
        >
          {monogram(title)}
        </Text>
      )}
      <Stack gap={0}>
        <Text weight={titleWeight} display="block">
          {title}
        </Text>
        <Text type="supporting" color="secondary" display="block">
          {subtitle}
        </Text>
      </Stack>
    </HStack>
  );
}
