'use client';

import {useState} from 'react';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import {Card} from '@astryxdesign/core/Card';
import {CheckboxInput} from '@astryxdesign/core/CheckboxInput';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, Stack} from '@astryxdesign/core/Stack';
import {
  Table,
  TableBody,
  TableCell,
  TableHeader,
  TableHeaderCell,
  TableRow,
} from '@astryxdesign/core/Table';
import {Text} from '@astryxdesign/core/Text';
import {acknowledgeInstructionsAction} from '@/app/s/(app)/live/actions';
import {DesktopOnly} from '@/components/exam/DesktopOnly';
import {EXAM_LAYOUT} from '@/components/exam/layout';
import {integrityRule} from '@/components/exam/rules-copy';
import {useExamFit} from '@/components/exam/useExamFit';
import styles from './Live.module.css';

/**
 * The live exam's instructions (v2 §5.2.3). "Go to lobby" stays disabled
 * until the student ticks the box; on a phone the page explains the device
 * rule with the same desktop-only guard the exam screen uses.
 *
 * What leaving the paper costs comes from this exam's own rules — its warning
 * limit and whether the paper then submits itself — the same sentence the
 * lobby and the exam screen use (`integrityRule`).
 */

const RULES_BEFORE = ['fullscreen'] as const;
const RULES_AFTER = ['copyPaste', 'devtools', 'late', 'autoSubmit', 'autosave'] as const;

export function LiveInstructionsScreen({
  code,
  title,
  facts,
  sections,
  marks,
  rules,
}: {
  code: string;
  title: string;
  facts: {label: string; value: string}[];
  sections: {label: string; questions: number; marks: number}[];
  marks: number;
  rules: {warningLimit: number; autoSubmitOnLimit: boolean};
}) {
  const t = useTranslations('liveInstructions');
  const exam = useTranslations('exam');
  const [agreed, setAgreed] = useState(false);
  const fit = useExamFit();

  // Nothing until the device is known: the page used to render in full and
  // then flash to "open on a desktop".
  if (fit === 'unknown') return null;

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
          <Table density="compact" dividers="rows">
            <TableHeader>
              <TableRow>
                <TableHeaderCell>{t('colSection')}</TableHeaderCell>
                <TableHeaderCell>{t('colQuestions')}</TableHeaderCell>
                <TableHeaderCell>{t('colMarks')}</TableHeaderCell>
              </TableRow>
            </TableHeader>
            <TableBody>
              {sections.map((section) => (
                <TableRow key={section.label}>
                  <TableCell>
                    <Text>{section.label}</Text>
                  </TableCell>
                  <TableCell>
                    <Text hasTabularNumbers>{section.questions}</Text>
                  </TableCell>
                  <TableCell>
                    <Text hasTabularNumbers>{section.marks}</Text>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </Stack>
      </Card>

      <Card padding={5}>
        <Stack gap={3}>
          <Heading level={2}>{t('rulesTitle')}</Heading>
          <ol className={styles.instructionList}>
            {RULES_BEFORE.map((rule) => (
              <li key={rule}>
                <Text>{t(`rule.${rule}`)}</Text>
              </li>
            ))}
            <li>
              <Text>{integrityRule(exam, rules)}</Text>
            </li>
            {RULES_AFTER.map((rule) => (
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
