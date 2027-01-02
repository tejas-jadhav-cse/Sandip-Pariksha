'use client';

import {useState} from 'react';
import {useTranslations} from 'next-intl';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {Switch} from '@astryxdesign/core/Switch';
import {Text} from '@astryxdesign/core/Text';
import {
  DEFAULT_MIX,
  DIFFICULTIES,
  type DifficultyMix,
  type MixDraft,
  questionsPerLevel,
  setShare,
} from '@/lib/engine/difficulty';

/**
 * Easy, medium and hard as percentages that always add up to 100 (D-171).
 *
 * Setting one splits what is left between the other two; setting a second
 * leaves the third what remains (`setShare`). Off, a paper takes whatever
 * difficulty the bank gives it, and the value is null.
 */
export function DifficultyMixField({
  value,
  onChange,
  questions,
  isDisabled,
}: {
  value: DifficultyMix | null;
  onChange: (mix: DifficultyMix | null) => void;
  /** Questions in the paper, to say what the percentages come to. */
  questions: number;
  isDisabled?: boolean;
}) {
  const t = useTranslations('difficultyMix');
  const [draft, setDraft] = useState<MixDraft>({mix: value ?? DEFAULT_MIX, set: []});
  const counts = value && questions > 0 ? questionsPerLevel(questions, value) : null;

  return (
    <VStack gap={3}>
      <Switch
        label={t('title')}
        description={t('help')}
        value={value !== null}
        isDisabled={isDisabled}
        onChange={(isOn) => onChange(isOn ? draft.mix : null)}
      />
      {value ? (
        <>
          <HStack gap={3} wrap="wrap" role="group" aria-label={t('title')}>
            {DIFFICULTIES.map((level) => (
              <NumberInput
                key={level}
                label={t(`level.${level}`)}
                value={value[level]}
                onChange={(share) => {
                  const next = setShare({mix: value, set: draft.set}, level, share);
                  setDraft(next);
                  onChange(next.mix);
                }}
                min={0}
                max={100}
                step={5}
                units="%"
                isIntegerOnly
                hasNumberSteppers
                isDisabled={isDisabled}
                width={108}
              />
            ))}
          </HStack>
          <Text type="supporting" color="secondary">
            {counts
              ? t('comesTo', {easy: counts.EASY, medium: counts.MEDIUM, hard: counts.HARD})
              : t('addsUp')}
          </Text>
        </>
      ) : null}
    </VStack>
  );
}
