import type {CSSProperties, ReactNode} from 'react';
import {Card} from '@astryxdesign/core/Card';
import {Center} from '@astryxdesign/core/Center';
import {Heading} from '@astryxdesign/core/Heading';
import {VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';

/**
 * The frame every sign-in screen sits in — the Astryx `login-card` template
 * (`pnpm exec astryx template login-card`, D-119, D-137): one centred column
 * up to 400px with the college lockup on top, a card holding the heading and
 * the form, and whatever the page needs under the card (a language switch,
 * a footnote).
 *
 * The background is painted here rather than inherited, as the template
 * does, so a page wrapped in a dark `Theme` (the super-admin sign-in) comes
 * out dark edge to edge.
 */

const PAGE_STYLE: CSSProperties = {backgroundColor: 'var(--color-background-body)'};

export function AuthFrame({
  lockup,
  eyebrow,
  title,
  subtitle,
  children,
  footer,
  width = 400,
}: {
  /** Above the card: the college's `BrandMark`. */
  lockup?: ReactNode;
  /** Above the title, inside the card: a badge ("Super admin"). */
  eyebrow?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  /** Under the card. */
  footer?: ReactNode;
  width?: number;
}) {
  return (
    <Center role="main" axis="both" padding={6} minHeight="100dvh" style={PAGE_STYLE}>
      <VStack gap={5} hAlign="center" width="100%" maxWidth={width}>
        {lockup}

        <Card padding={8} width="100%">
          <VStack gap={5} hAlign="stretch">
            <VStack gap={1} hAlign="center">
              {eyebrow}
              <Heading level={1}>{title}</Heading>
              {subtitle ? (
                <Text color="secondary" size="sm" justify="center" display="block">
                  {subtitle}
                </Text>
              ) : null}
            </VStack>
            {children}
          </VStack>
        </Card>

        {footer}
      </VStack>
    </Center>
  );
}
