'use client';

import type {ReactNode} from 'react';
import {Heading} from '@astryxdesign/core/Heading';
import {Layout, LayoutContent, LayoutHeader} from '@astryxdesign/core/Layout';
import {HStack, StackItem, VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {useIsPhone} from '@/components/useIsPhone';
import {FeedbackButton} from '@/components/feedback/FeedbackButton';

/**
 * The page frame every role screen sits in (D-137), taken from the Astryx page
 * templates (astryx.atmeta.com/templates): a pinned `LayoutHeader` with the
 * title on the left and the page's actions on the right, then a scrolling
 * `LayoutContent` that stacks the page's sections 24px apart.
 *
 * Width follows the templates' budgets: dashboards run wide, mixed content
 * sits in a 1200px column, forms and reading pages in 720px. A side panel
 * (notes, a record's detail) goes in `end` as a `LayoutPanel`.
 *
 * Padding is the templates' 24px on desktop and 16px on a phone, where 24px
 * either side of a 390px screen costs a card an eighth of its width. On a
 * phone the header is not pinned: it scrolls away with the content.
 */

export const PAGE_WIDTH = {
  wide: 1440,
  default: 1200,
  narrow: 720,
} as const;

export type PageWidth = keyof typeof PAGE_WIDTH | 'full';

export interface PageFrameProps {
  title: ReactNode;
  /** One line under the title, in the secondary colour. */
  subtitle?: ReactNode;
  /** Under the subtitle: status chips (a countdown, a streak) — not actions. */
  meta?: ReactNode;
  /** Above the title: a back link, or a short label for where the page sits. */
  before?: ReactNode;
  /** Right of the title: the page's actions, primary last. */
  actions?: ReactNode;
  /**
   * One small control kept on the title's own line at every width (Home's
   * notes button). `actions` wrap under a long title on a phone; this does
   * not, so it never ends up alone on a row of its own.
   */
  titleEnd?: ReactNode;
  /** Under the title row, flush with the header's divider: a `TabList`. */
  tabs?: ReactNode;
  /** A display size for the title, for the one page that greets (Home). */
  titleType?: 'display-2' | 'display-3';
  width?: PageWidth;
  /** A `LayoutPanel` for the end slot. */
  end?: ReactNode;
  children: ReactNode;
}

export function PageFrame({
  title,
  subtitle,
  meta,
  before,
  actions,
  titleEnd,
  tabs,
  titleType,
  width = 'default',
  end,
  children,
}: PageFrameProps) {
  const isPhone = useIsPhone();
  const padding = isPhone ? 4 : 6;

  return (
    <Layout
      // On a phone the header scrolls away with the page: pinned, a greeting
      // with its chips and actions held 40% of a 390px screen for good.
      height={isPhone ? 'auto' : 'fill'}
      contentWidth={width === 'full' ? undefined : PAGE_WIDTH[width]}
      header={
        <LayoutHeader padding={padding} paddingBlockEnd={tabs ? 0 : padding} hasDivider>
          <VStack gap={tabs ? 4 : 0}>
            <VStack gap={2}>
              {before}
              <HStack gap={3} vAlign="start" wrap="wrap">
                <StackItem size="fill">
                  <VStack gap={1}>
                    {titleEnd ? (
                      <HStack gap={3} vAlign="start" wrap="nowrap">
                        <StackItem size="fill">
                          <Heading level={1} type={titleType}>
                            {title}
                          </Heading>
                        </StackItem>
                        {titleEnd}
                      </HStack>
                    ) : (
                      <Heading level={1} type={titleType}>
                        {title}
                      </Heading>
                    )}
                    {subtitle ? <Text color="secondary">{subtitle}</Text> : null}
                    {meta ? (
                      <HStack gap={2} vAlign="center" wrap="wrap" padding={0}>
                        {meta}
                      </HStack>
                    ) : null}
                  </VStack>
                </StackItem>
                {/* The page's actions, then the pilot Feedback button, which
                    renders nothing outside the pilot (Phase 2 G7, D-140). */}
                <HStack gap={2} vAlign="center" wrap="wrap">
                  {actions}
                  <FeedbackButton />
                </HStack>
              </HStack>
            </VStack>
            {tabs}
          </VStack>
        </LayoutHeader>
      }
      content={
        <LayoutContent padding={padding}>
          <VStack gap={6}>{children}</VStack>
        </LayoutContent>
      }
      end={end}
    />
  );
}

/**
 * A titled block inside a page: the templates' section heading (H2 with an
 * optional supporting line, actions on the right) over its content.
 */
export function PageSection({
  title,
  description,
  actions,
  children,
  headingLevel = 2,
}: {
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  headingLevel?: 2 | 3;
}) {
  return (
    <VStack gap={4} as="section">
      <HStack gap={3} hAlign="between" vAlign="center" wrap="wrap">
        <VStack gap={1}>
          <Heading level={headingLevel}>{title}</Heading>
          {description ? (
            <Text type="supporting" color="secondary">
              {description}
            </Text>
          ) : null}
        </VStack>
        {actions ? (
          <HStack gap={2} vAlign="center">
            {actions}
          </HStack>
        ) : null}
      </HStack>
      {children}
    </VStack>
  );
}
