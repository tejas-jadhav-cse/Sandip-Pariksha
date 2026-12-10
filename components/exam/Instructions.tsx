'use client';

import {useState} from 'react';
import {useTranslations} from 'next-intl';
import {Badge} from '@astryxdesign/core/Badge';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import styles from './Exam.module.css';
import {enterFullscreen} from './integrity';
import type {ExamPaperView} from './types';

/**
 * The instructions page, before the clock is looked at (spec §10.1).
 *
 * Two sets of rules, and the first set is the one that wins marks: the board's
 * answer-writing instructions (spec §2.2). They are reproduced here word for
 * word because they are exactly what the auto-marker enforces — a student who
 * writes "HTML" for "Hyper Text Markup Language" or "six" for "6" loses the
 * mark in this app for the same reason they lose it in February.
 *
 * Start enters full screen first. If the browser refuses the request the exam
 * still opens: a refused `requestFullscreen` is a browser policy, not a
 * student cheating, and locking them out of their own paper over it would be
 * the wrong trade.
 */

/**
 * The board's own notation, which is never translated (spec §0.7) and must
 * not go through the message as markup: `<form>` inside a rich-text string is
 * read as a tag, and escaping it printed `&lt;form&gt;` on the screen.
 */
const BOARD_RULES: {key: string; example: string | null}[] = [
  {key: 'rule1', example: 'HTML'},
  {key: 'rule2', example: '<form>'},
  {key: 'rule3', example: '6'},
  {key: 'rule4', example: '#'},
  {key: 'rule5', example: '.jpg'},
  {key: 'rule6', example: null},
  {key: 'rule7', example: 'alt+p'},
];

export function Instructions({
  paper,
  durationMin,
  onStart,
}: {
  paper: ExamPaperView;
  durationMin: number | null;
  onStart: () => void;
}) {
  const t = useTranslations('exam');
  const [agreed, setAgreed] = useState(false);
  const [starting, setStarting] = useState(false);

  const details: {label: string; value: string}[] = [
    {label: t('detailMarks'), value: String(paper.totalMarks)},
    {
      label: t('detailDuration'),
      value: durationMin === null ? t('untimed') : t('minutes', {minutes: durationMin}),
    },
    {label: t('detailSections'), value: String(paper.sections.length)},
    {
      label: t('detailQuestions'),
      value: String(paper.sections.reduce((total, s) => total + s.questions.length, 0)),
    },
  ];

  const start = () => {
    setStarting(true);
    void (async () => {
      await enterFullscreen();
      onStart();
    })();
  };

  return (
    <div className={styles.page}>
      <Card padding={6} className={styles.sheet}>
        <Stack gap={5}>
          <Stack gap={2}>
            <HStack gap={2} vAlign="center" wrap="wrap">
              <Badge variant="neutral" label={paper.subject} />
              {paper.settings.integrity ? (
                <Badge variant="warning" label={t('integrityOn')} />
              ) : null}
            </HStack>
            <Heading level={1}>{paper.title}</Heading>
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
              <li>
                <Text>{t('examRuleTimer')}</Text>
              </li>
              <li>
                <Text>{t('examRuleManual')}</Text>
              </li>
              {paper.settings.integrity ? (
                <li>
                  <Text>{t('examRuleWarnings', {limit: paper.settings.warningLimit})}</Text>
                </li>
              ) : null}
            </ul>
          </Stack>

          <CheckboxInput
            label={t('iHaveRead')}
            value={agreed}
            onChange={(value: boolean) => setAgreed(value)}
            isDisabled={starting}
          />

          <HStack gap={2}>
            <Button
              variant="primary"
              label={t('startPaper')}
              onClick={start}
              isDisabled={!agreed || starting}
              size="lg"
            />
          </HStack>
        </Stack>
      </Card>
    </div>
  );
}
