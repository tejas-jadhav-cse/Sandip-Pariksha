import {useTranslations} from 'next-intl';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import styles from './BrandMark.module.css';

/**
 * Logo slot plus a two-line name, used at the top of the sign-in screens.
 * `md` is the 44px desktop lockup, `sm` the 36px one used on mobile and on
 * the super-admin page.
 */
export function BrandMark({
  title,
  subtitle,
  size = 'md',
  titleWeight = 'semibold',
}: {
  title: string;
  subtitle: string;
  size?: 'sm' | 'md';
  titleWeight?: 'semibold' | 'bold';
}) {
  const t = useTranslations('common');

  return (
    <HStack gap={size === 'md' ? 3 : 2} vAlign="center">
      <Text as="span" type="supporting" className={`${styles.slot} ${styles[size]}`}>
        {t('logoSlot')}
      </Text>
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
