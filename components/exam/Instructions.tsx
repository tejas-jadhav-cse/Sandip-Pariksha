'use client';

import {useState} from 'react';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Banner} from '@astryxdesign/core/Banner';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import styles from './Exam.module.css';
import {enterFullscreen} from './integrity';
import {BOARD_RULES, integrityRule} from './rules-copy';
import type {ExamIntroView} from './types';

/**
 * The instructions page, before the clock starts (spec §10.1).
 *
 * Two sets of rules, and the first set is the one that wins marks: the board's
 * answer-writing instructions (spec §2.2). They are reproduced here word for
 * word because they are exactly what the auto-marker enforces — a student who
 * writes "HTML" for "Hyper Text Markup Language" or "six" for "6" loses the
 * mark in this app for the same reason they lose it in February.
 *
 * The clock starts when Start is pressed, not when the paper was opened from
 * Tests, and the page says so: reading this is not exam time.
 *
 * Start enters full screen first, inside the click, because the browser only
 * grants it to a gesture. If it refuses, the exam still opens: a refused
 * `requestFullscreen` is a browser policy, not a student cheating.
 */

export function Instructions({
  intro,
  onStart,
  isStarting,
  problem,
}: {
  intro: ExamIntroView;
  onStart: () => Promise<void>;
  /** The clock has been started and the paper is on its way. */
  isStarting: boolean;
  problem: 'window' | 'failed' | null;
}) {
  const t = useTranslations('exam');
  const [agreed, setAgreed] = useState(false);
  const [pressed, setPressed] = useState(false);

  const busy = pressed || isStarting;

  const details: {label: string; value: string}[] = [
    {label: t('detailMarks'), value: String(intro.totalMarks)},
    {
      label: t('detailDuration'),
      value:
        intro.durationMin === null ? t('untimed') : t('minutes', {minutes: intro.durationMin}),
    },
    {label: t('detailSections'), value: String(intro.sectionCount)},
    {label: t('detailQuestions'), value: String(intro.questionCount)},
  ];

  const start = () => {
    // Before any await: full screen needs the click's own gesture.
    void enterFullscreen();
    setPressed(true);
    void onStart().finally(() => setPressed(false));
  };

  return (
    <div className={styles.page}>
      <Card padding={6} className={styles.sheet}>
        <Stack gap={5}>
          <Stack gap={2}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Badge variant="neutral" label={intro.subject} />
              {intro.settings.integrity ? (
                <Badge variant="warning" label={t('integrityOn')} />
              ) : null}
            </HStack>
            <Heading level={1}>{intro.title}</Heading>
            <Text color="secondary">{t('instructionsBlurb')}</Text>
          </Stack>

          <div className={styles.detailGrid}>
            {details.map((detail) => (
              <Stack key={detail.label} gap={0} className={styles.detail}>
                <Heading level={3}>{detail.value}</Heading>
                <Text type="supporting" color="secondary">
                  {detail.label}
                </Text>
              </Stack>
            ))}
          </div>

          {intro.durationMin !== null ? (
            <Banner
              status="info"
              collapsible={false}
              title={t('clockStartsOnStart', {minutes: intro.durationMin})}
            />
          ) : null}

          <Stack gap={2}>
            <Heading level={2}>{t('answerRulesTitle')}</Heading>
            <Text color="secondary">{t('answerRulesBlurb')}</Text>
            <ol className={styles.rules}>
              {BOARD_RULES.map((rule) => (
                <li key={rule.key}>
                  <Text>
                    {rule.example === null
                      ? t(`boardRules.${rule.key}`)
                      : t.rich(`boardRules.${rule.key}`, {
                          example: () => <code>{rule.example}</code>,
                        })}
                  </Text>
                </li>
              ))}
            </ol>
          </Stack>

          <Stack gap={2}>
            <Heading level={2}>{t('examRulesTitle')}</Heading>
            <ul className={styles.rules}>
              <li>
                <Text>{t('examRuleFullScreen')}</Text>
              </li>
              <li>
                <Text>{t('examRuleAutosave')}</Text>
              </li>
              {intro.durationMin !== null ? (
                <li>
                  <Text>{t('examRuleTimer')}</Text>
                </li>
              ) : null}
              {intro.hasManual ? (
                <li>
                  <Text>{t('examRuleManual', {total: intro.totalMarks})}</Text>
                </li>
              ) : null}
              {intro.settings.integrity ? (
                <li>
                  <Text>{integrityRule(t, intro.settings)}</Text>
                </li>
              ) : null}
            </ul>
          </Stack>

          {problem ? (
            <Banner
              status="error"
              collapsible={false}
              title={problem === 'window' ? t('beginWindowClosed') : t('beginFailed')}
            />
          ) : null}

          <CheckboxInput
            label={t('iHaveRead')}
            value={agreed}
            onChange={(value: boolean) => setAgreed(value)}
            isDisabled={busy}
          />

          <HStack gap={2}>
            <Button
              variant="primary"
              label={t('startPaper')}
              onClick={start}
              isDisabled={!agreed}
              isLoading={busy}
              size="lg"
            />
          </HStack>
        </Stack>
      </Card>
    </div>
  );
}
