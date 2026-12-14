'use client';

import {useTranslations} from 'next-intl';
import {Icon} from '@astryxdesign/core/Icon';
import {Kbd} from '@astryxdesign/core/Kbd';
import {Text} from '@astryxdesign/core/Text';
import {openSearchPalette} from './SearchPalette';
import styles from './HomeSearchBar.module.css';

/**
 * The search bar on Home (v2 §1.2). It looks like a field and opens the
 * pop-up; it does not navigate anywhere itself.
 */
export function HomeSearchBar() {
  const t = useTranslations('palette');

  return (
    <button
      type="button"
      className={styles.bar}
      onClick={openSearchPalette}
      aria-haspopup="dialog"
      aria-label={t('open')}
    >
      <Icon icon="search" color="secondary" size="sm" />
      <Text color="secondary" maxLines={1}>
        {t('placeholder')}
      </Text>
      <Kbd keys="Ctrl+K" className={styles.kbd} />
    </button>
  );
}
