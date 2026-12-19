'use client';

import {useTranslations} from 'next-intl';
import {ClickableCard} from '@astryxdesign/core/ClickableCard';
import {Icon} from '@astryxdesign/core/Icon';
import {Kbd} from '@astryxdesign/core/Kbd';
import {HStack, StackItem} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {useIsPhone} from '@/components/useIsPhone';
import {openSearchPalette} from './SearchPalette';

/**
 * The search bar on Home (v2 §1.2). It looks like a field and opens the
 * pop-up; it does not navigate anywhere itself.
 *
 * An Astryx ClickableCard (D-137): a card surface with its own hover and
 * focus ring, named by a real button inside it, rather than a hand-styled
 * button. Its name is the visible words (WCAG 2.5.3); the Ctrl K hint is for
 * the eye, and a phone has no keyboard to press it on.
 */
export function HomeSearchBar() {
  const t = useTranslations('palette');
  const isPhone = useIsPhone();

  return (
    <ClickableCard
      label={t('placeholder')}
      onClick={openSearchPalette}
      aria-haspopup="dialog"
      padding={3}
      maxWidth={640}
    >
      <HStack gap={2} vAlign="center">
        <Icon icon="search" color="secondary" size="sm" />
        <StackItem size="fill">
          <Text color="secondary" maxLines={1}>
            {t('placeholder')}
          </Text>
        </StackItem>
        {isPhone ? null : <Kbd keys="Ctrl+K" aria-hidden="true" />}
      </HStack>
    </ClickableCard>
  );
}
