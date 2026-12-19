import type {ReactNode} from 'react';
import {ClickableCard} from '@astryxdesign/core/ClickableCard';
import {Heading} from '@astryxdesign/core/Heading';
import {VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';

/**
 * A KPI tile that opens the page behind its number — the scorecard
 * template's tile (`components/layout/StatTile.tsx`) on an Astryx
 * `ClickableCard`, so "Pending checks 14" takes a teacher to the 14.
 *
 * The same three lines as StatTile, in the same order, so a row can mix
 * the two without looking different.
 */
export function LinkedStatTile({
  label,
  value,
  hint,
  href,
  linkLabel,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  href: string;
  /** The card's accessible name: where it goes, not just the number. */
  linkLabel: string;
}) {
  return (
    <ClickableCard href={href} label={linkLabel} padding={5}>
      <VStack gap={1}>
        <Text type="label" color="secondary">
          {label}
        </Text>
        <Heading level={2} accessibilityLevel={3}>
          {value}
        </Heading>
        {hint ? (
          <Text type="supporting" color="secondary">
            {hint}
          </Text>
        ) : null}
      </VStack>
    </ClickableCard>
  );
}
