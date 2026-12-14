'use client';

import {useEffect, useState} from 'react';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {acknowledgeInstructionsAction} from '@/app/s/(app)/live/actions';
import {DesktopOnly} from '@/components/exam/DesktopOnly';
import {EXAM_LAYOUT} from '@/components/exam/layout';
import styles from './Live.module.css';

/**
 * The live exam's instructions (v2 §5.2.3). "Go to lobby" stays disabled
 * until the student ticks the box; on a phone the page explains the device
 * rule with the same desktop-only guard the exam screen uses.
 */

const RULES = [
  'fullscreen',
  'tabSwitch',
  'copyPaste',
  'devtools',
  'late',
  'autoSubmit',
  'autosave',
] as const;

export function LiveInstructionsScreen({
  code,
  title,
  facts,
  sections,
  marks,
}: {
  code: string;
  title: string;
  facts: {label: string; value: string}[];
  sections: {label: string; questions: number; marks: number}[];
  marks: number;
}) {
  const t = useTranslations('liveInstructions');
  const [agreed, setAgreed] = useState(false);
  const [fit, setFit] = useState<'unknown' | 'ok' | 'tooSmall'>('unknown');

  useEffect(() => {
    const measure = () => {
      const big =
        window.innerWidth >= EXAM_LAYOUT.minWidth && window.innerHeight >= EXAM_LAYOUT.minHeight;
      const touch = window.matchMedia?.('(pointer: coarse)').matches ?? false;
      setFit(big && !touch ? 'ok' : 'tooSmall');
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);

  if (fit === 'tooSmall') {
    return (
      <DesktopOnly
        title={`${title} · ${code}`}
        marks={marks}
        minWidth={EXAM_LAYOUT.minWidth}
        minHeight={EXAM_LAYOUT.minHeight}
      />
    );
  }

  return (
    <Stack gap={5} className={styles.instructions}>
      <Stack gap={1}>
        <Text type="code" color="secondary">
          {code}
        </Text>
        <Heading level={1} type="display-3">
          {title}
        </Heading>
      </Stack>

      <div className={styles.instructionFacts}>
        {facts.map((fact) => (
          <Card key={fact.label} padding={4}>
            <Stack gap={1}>
              <Text type="supporting" color="secondary">
                {fact.label}
              </Text>
              <Text weight="semibold">{fact.value}</Text>
            </Stack>
          </Card>
        ))}
      </div>

      <Card padding={5}>
        <Stack gap={3}>
          <Heading level={2}>{t('sections')}</Heading>
          <table className={styles.instructionTable}>
            <thead>
              <tr>
                <th>{t('colSection')}</th>
                <th>{t('colQuestions')}</th>
                <th>{t('colMarks')}</th>
              </tr>
            </thead>
            <tbody>
              {sections.map((section) => (
                <tr key={section.label}>
                  <td>{section.label}</td>
                  <td>{section.questions}</td>
                  <td>{section.marks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Stack>
      </Card>

      <Card padding={5}>
        <Stack gap={3}>
          <Heading level={2}>{t('rulesTitle')}</Heading>
          <ol className={styles.instructionList}>
            {RULES.map((rule) => (
              <li key={rule}>
                <Text>{t(`rule.${rule}`)}</Text>
              </li>
            ))}
          </ol>
          <Heading level={3}>{t('needTitle')}</Heading>
          <ul className={styles.instructionList}>
            <li>
              <Text>{t('need.device')}</Text>
            </li>
            <li>
              <Text>{t('need.network')}</Text>
            </li>
          </ul>
        </Stack>
      </Card>

      <form action={acknowledgeInstructionsAction}>
        <input type="hidden" name="code" value={code} />
        <input type="hidden" name="agree" value={agreed ? 'on' : ''} />
        <HStack gap={4} vAlign="center" hAlign="between" wrap="wrap">
          <CheckboxInput label={t('agree')} value={agreed} onChange={setAgreed} />
          <Button type="submit" variant="primary" label={t('goToLobby')} isDisabled={!agreed} />
        </HStack>
      </form>
    </Stack>
  );
}
