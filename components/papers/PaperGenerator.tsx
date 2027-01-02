'use client';

import {useState, useTransition} from 'react';
import {useTranslations} from 'next-intl';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {CheckboxList, CheckboxListItem} from '@astryxdesign/core/CheckboxList';
import {Collapsible} from '@astryxdesign/core/Collapsible';
import {Grid} from '@astryxdesign/core/Grid';
import {List, ListItem} from '@astryxdesign/core/List';
import {NumberInput} from '@astryxdesign/core/NumberInput';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {HStack, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {type GenerateResult, generatePaperAction} from '@/app/f/papers/actions';
import type {SectionCode} from '@/lib/engine/blueprint';
import {
  DEFAULT_MIX,
  DIFFICULTIES,
  type DifficultyCounts,
  type DifficultyMix,
  noQuestions,
  questionsPerLevel,
} from '@/lib/engine/difficulty';
import {
  COUNT_LIMIT,
  type SectionCounts,
  marksPerQuestion,
  summariseRecipe,
} from '@/lib/engine/paper';
import type {SharedKind} from '@/lib/papers/built';
import type {GeneratedPaperView, GeneratorCourse} from '@/lib/papers/generate';
import {DifficultyMixField} from './DifficultyMixField';

/**
 * Asking for a paper from the question bank (D-171, D-172): how hard, which
 * chapters, how long — and either the board's own pattern or exactly as many
 * questions of each type as the teacher types. It starts as the whole board
 * paper, so one press makes one.
 *
 * Used on Papers and inside Create live exam. What the paper comes to is
 * worked out by the engine's own arithmetic as the boxes change.
 */
export function PaperGenerator({
  course,
  kind,
  title,
  replaces,
  isDisabled,
  onGenerated,
}: {
  course: GeneratorCourse;
  kind: SharedKind;
  /** Blank gets a name with the course and the date. */
  title: string;
  /** The unused paper "Generate again" takes the place of. */
  replaces?: string | null;
  isDisabled?: boolean;
  onGenerated: (paper: GeneratedPaperView) => void;
}) {
  const t = useTranslations('generate');
  const section = useTranslations('papers');
  const level = useTranslations('difficultyMix');
  const allChapters = course.chapters.map((chapter) => chapter.code);

  const [chapterCodes, setChapterCodes] = useState<string[]>(allChapters);
  const [pattern, setPattern] = useState<'board' | 'own'>('board');
  const [counts, setCounts] = useState<SectionCounts>({});
  // Null until typed: all the Q7s printed, and the board's time for the marks.
  const [toAnswer, setToAnswer] = useState<number | null>(null);
  const [minutes, setMinutes] = useState<number | null>(null);
  const [mix, setMix] = useState<DifficultyMix | null>(DEFAULT_MIX);
  const [failure, setFailure] = useState<Exclude<GenerateResult, {ok: true}> | null>(null);
  const [pending, startTransition] = useTransition();

  const shortCount = counts.Q7 ?? 0;
  const recipe = {
    chapterCodes,
    counts: pattern === 'own' ? counts : null,
    shortAttempt:
      pattern === 'own' && shortCount > 0 ? Math.min(toAnswer ?? shortCount, shortCount) : null,
  };
  const summary = summariseRecipe(course.blueprint, recipe);
  const isBusy = isDisabled || pending;

  /** What the chosen chapters hold, of one question type or of all of them. */
  const available = (code?: SectionCode): DifficultyCounts => {
    const total = noQuestions();
    for (const chapter of chapterCodes) {
      const bySection = course.bank[chapter] ?? {};
      // Commerce's two Q8 parts share their questions: count them once.
      const seen = new Set<string>();
      for (const entry of course.blueprint.sections) {
        if (code && entry.code !== code) continue;
        const key = entry.type === 'CODE' ? entry.language : entry.type;
        if (seen.has(key)) continue;
        seen.add(key);
        for (const level of DIFFICULTIES) total[level] += bySection[entry.code]?.[level] ?? 0;
      }
    }
    return total;
  };
  const inBank = available();

  const generate = () =>
    startTransition(async () => {
      setFailure(null);
      let result: GenerateResult;
      try {
        result = await generatePaperAction({
          courseId: course.id,
          kind,
          title,
          ...recipe,
          mix,
          durationMin: minutes,
          replaces: replaces ?? null,
        });
      } catch {
        result = {ok: false, error: 'failed'};
      }
      if (result.ok) onGenerated(result.paper);
      else setFailure(result);
    });

  return (
    <VStack gap={5}>
      <Text type="supporting" color="secondary">
        {t('bank', {easy: inBank.EASY, medium: inBank.MEDIUM, hard: inBank.HARD})}
      </Text>

      <VStack gap={3}>
        <SegmentedControl
          label={t('pattern')}
          value={pattern}
          onChange={(value) => {
            setPattern(value === 'own' ? 'own' : 'board');
            setFailure(null);
          }}
        >
          <SegmentedControlItem value="board" label={t('patternBoard')} isDisabled={isBusy} />
          <SegmentedControlItem value="own" label={t('patternOwn')} isDisabled={isBusy} />
        </SegmentedControl>
        <Text type="supporting" color="secondary">
          {pattern === 'own' ? t('patternOwnHelp') : t('patternBoardHelp')}
        </Text>
        {pattern === 'own' ? (
          <Grid columns={{minWidth: 160, max: 2}} gap={4} align="end">
            {course.blueprint.sections.map((entry) => {
              const levels = available(entry.code);
              return (
                <NumberInput
                  key={entry.code}
                  label={section(`section.${entry.code}`)}
                  description={t(entry.type === 'CODE' ? 'codeHelp' : 'typeHelp', {
                    marks: marksPerQuestion(entry),
                    count: DIFFICULTIES.reduce((sum, level) => sum + levels[level], 0),
                  })}
                  value={counts[entry.code] ?? 0}
                  onChange={(count) => setCounts((all) => ({...all, [entry.code]: count}))}
                  min={0}
                  max={COUNT_LIMIT[entry.code]}
                  isIntegerOnly
                  hasNumberSteppers
                  isDisabled={isBusy}
                  width="100%"
                />
              );
            })}
            {shortCount > 1 ? (
              <NumberInput
                label={t('toAnswer')}
                description={t('toAnswerHelp', {count: shortCount})}
                value={recipe.shortAttempt}
                onChange={setToAnswer}
                min={1}
                max={shortCount}
                isIntegerOnly
                hasNumberSteppers
                isDisabled={isBusy}
                width="100%"
              />
            ) : null}
          </Grid>
        ) : null}
      </VStack>

      <DifficultyMixField
        value={mix}
        onChange={setMix}
        questions={summary.questions}
        isDisabled={isBusy}
      />

      <NumberInput
        label={t('duration')}
        description={t('durationHelp', {minutes: summary.durationMin})}
        value={minutes ?? summary.durationMin}
        onChange={setMinutes}
        min={summary.questions === 0 ? 0 : 5}
        max={600}
        step={5}
        units={t('minutesUnit')}
        isIntegerOnly
        hasNumberSteppers
        isDisabled={isBusy || summary.questions === 0}
        width={200}
      />

      <Collapsible
        defaultIsOpen={false}
        trigger={
          <VStack as="span" gap={0}>
            <Text weight="semibold">{t('scopeTitle')}</Text>
            <Text type="supporting" color="secondary">
              {t('scopeNow', {
                chapters: chapterCodes.length,
                allChapters: allChapters.length,
              })}
            </Text>
          </VStack>
        }
      >
        <CheckboxList
          label={t('chapters')}
          value={chapterCodes}
          onChange={setChapterCodes}
          isDisabled={isBusy}
        >
          {course.chapters.map((chapter) => (
            <CheckboxListItem
              key={chapter.code}
              value={chapter.code}
              label={`${chapter.number} ${chapter.name}`}
            />
          ))}
        </CheckboxList>
      </Collapsible>

      {failure && 'shortCells' in failure ? (
        <Banner status="error" collapsible={false} title={t('shortTitle')}>
          <List density="compact">
            {failure.shortCells.map((cell) => (
              <ListItem
                key={`${cell.section}:${cell.chapterCode}`}
                label={[cell.chapterName, section(`section.${cell.section}`)]
                  .filter(Boolean)
                  .join(' · ')}
                description={t('shortCell', {have: cell.have, need: cell.need})}
              />
            ))}
          </List>
        </Banner>
      ) : failure ? (
        <Banner
          status="error"
          collapsible={false}
          title={section(`error.${failure.error}`, failure.values ?? {})}
        />
      ) : null}

      <HStack gap={3} vAlign="center" wrap="wrap">
        <Button
          variant={replaces ? 'secondary' : 'primary'}
          label={replaces ? t('again') : t('submit')}
          isLoading={pending}
          isDisabled={isBusy || summary.questions === 0}
          onClick={generate}
        />
        <Text type="supporting" color="secondary">
          {summary.questions === 0
            ? t(pattern === 'own' ? 'nothingOwn' : 'nothing')
            : t(summary.isFull ? 'fullPaper' : 'partPaper', {
                marks: summary.marks,
                questions: summary.questions,
                minutes: minutes ?? summary.durationMin,
              })}
        </Text>
      </HStack>
      {mix ? (
        <Text type="supporting" color="secondary">
          {level('shortNote')}
        </Text>
      ) : null}
    </VStack>
  );
}

/**
 * What a generated paper came to, level by level — and, when the bank did not
 * have enough of one, what was asked for instead of a quiet difference.
 */
export function DifficultyResult({
  mix,
  difficulty,
}: {
  mix: DifficultyMix | null;
  difficulty: DifficultyCounts;
}) {
  const t = useTranslations('difficultyMix');
  const values = {easy: difficulty.EASY, medium: difficulty.MEDIUM, hard: difficulty.HARD};
  const total = DIFFICULTIES.reduce((sum, level) => sum + difficulty[level], 0);
  const wanted = mix ? questionsPerLevel(total, mix) : null;

  if (wanted && DIFFICULTIES.some((level) => wanted[level] !== difficulty[level])) {
    return (
      <Banner
        status="warning"
        collapsible={false}
        title={t('offTitle', values)}
        description={t('offBody', {easy: wanted.EASY, medium: wanted.MEDIUM, hard: wanted.HARD})}
      />
    );
  }
  return (
    <Text type="supporting" color="secondary">
      {t('result', values)}
    </Text>
  );
}
