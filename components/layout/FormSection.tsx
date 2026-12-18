import type {ReactNode} from 'react';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';

/**
 * One group of a settings form, as the Astryx settings template draws it
 * (D-137): the group's heading and a line on what it is for on the left, its
 * fields on the right, stacking on a narrow screen. Groups are separated by a
 * `Divider`.
 */
export function FormSection({
  title,
  description,
  children,
}: {
  title: ReactNode;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Grid columns={{minWidth: 320, max: 3}} gap={10}>
      <VStack gap={1}>
        <Heading level={3} accessibilityLevel={2}>
          {title}
        </Heading>
        {description ? (
          <Text type="supporting" color="secondary">
            {description}
          </Text>
        ) : null}
      </VStack>
      <VStack gap={4}>{children}</VStack>
    </Grid>
  );
}
