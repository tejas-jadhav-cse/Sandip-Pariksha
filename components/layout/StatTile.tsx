import type {ReactNode} from 'react';
import {Card} from '@astryxdesign/core/Card';
import {Heading} from '@astryxdesign/core/Heading';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';

/**
 * A KPI tile, the Astryx scorecard template's (D-137): a small secondary
 * label, the number large, then one supporting line. Tiles go in
 * `<Grid columns={{minWidth: 220, max: 4}} gap={4}>`.
 */
export function StatTile({
  label,
  value,
  unit,
  hint,
  media,
}: {
  label: ReactNode;
  value: ReactNode;
  /** After the number, smaller: "/ 80". */
  unit?: ReactNode;
  hint?: ReactNode;
  /** A small picture of the number at the tile's end: a ring. */
  media?: ReactNode;
}) {
  return (
    <Card padding={5}>
      <HStack gap={4} vAlign="center">
        <StackItem size="fill">
          <VStack gap={1}>
            <Text type="label" color="secondary">
              {label}
            </Text>
            <HStack gap={1} vAlign="end">
              <Heading level={2} accessibilityLevel={3}>
                {value}
              </Heading>
              {unit ? <Text color="secondary">{unit}</Text> : null}
            </HStack>
            {hint ? (
              <Text type="supporting" color="secondary">
                {hint}
              </Text>
            ) : null}
          </VStack>
        </StackItem>
        {media}
      </HStack>
    </Card>
  );
}
