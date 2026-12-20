'use client';

import {useTranslations} from 'next-intl';
import {HStack} from '@astryxdesign/core/Stack';
import {Token} from '@astryxdesign/core/Token';
import {CalendarDays, Flame} from 'lucide-react';
import {useIsPhone} from '@/components/useIsPhone';
import {StreakCelebration} from './StreakCelebration';

/**
 * The two chips under Home's greeting: days to the board exam and the
 * streak. On a phone they share one line in the shorter wording ("67 days to
 * the board exam"); the full sentence wrapped them onto two ragged rows.
 */
export function HomeMeta({examDaysLeft, streak}: {examDaysLeft: number | null; streak: number}) {
  const t = useTranslations('home');
  const isPhone = useIsPhone();
  if (examDaysLeft === null && streak <= 0) return null;

  return (
    <HStack gap={2} vAlign="center" wrap={isPhone ? 'nowrap' : 'wrap'}>
      {examDaysLeft !== null ? (
        <Token
          icon={<CalendarDays size={16} aria-hidden="true" />}
          label={
            examDaysLeft === 0
              ? t('countdownToday')
              : isPhone
                ? t('countdownShort', {days: examDaysLeft})
                : t('countdown', {days: examDaysLeft})
          }
        />
      ) : null}
      {streak > 0 ? (
        <StreakCelebration streak={streak}>
          <Token
            icon={<Flame size={16} aria-hidden="true" />}
            label={t('streak', {days: streak})}
          />
        </StreakCelebration>
      ) : null}
    </HStack>
  );
}
