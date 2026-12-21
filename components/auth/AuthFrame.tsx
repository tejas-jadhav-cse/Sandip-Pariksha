'use client';

import {type CSSProperties, type ReactNode, createContext, useContext} from 'react';
import {Card} from '@astryxdesign/core/Card';
import {Center} from '@astryxdesign/core/Center';
import {Grid} from '@astryxdesign/core/Grid';
import {Heading} from '@astryxdesign/core/Heading';
import {StackItem, VStack} from '@astryxdesign/core/Layout';
import {Section} from '@astryxdesign/core/Section';
import {Text} from '@astryxdesign/core/Text';
import {useIsPhone} from '@/components/useIsPhone';
import {AuthBackdrop} from './AuthBackdrop';

/**
 * The frame every sign-in screen sits in.
 *
 * With a `cover` photo it is the Astryx `login-split` template (`pnpm exec
 * astryx template login-split`, owner 21 Dec 2026, D-161): one card, the
 * form on the left — the college lockup at the top, the title and form in
 * the middle — and the photo on the right, filling its half — on a desktop
 * or tablet. On a phone, and without a cover, it is the `login-card`
 * template (D-119, D-137): one centred column up to `width` with the
 * lockup above the card (owner: phones keep the earlier sign-in).
 *
 * The background is painted here rather than inherited, so a page wrapped in
 * a dark `Theme` (the super-admin sign-in) comes out dark edge to edge.
 */

const PAGE_STYLE: CSSProperties = {backgroundColor: 'var(--color-background-body)'};
// The card and footer stack above the fixed backdrop layer (D-164).
const ABOVE_BACKDROP: CSSProperties = {position: 'relative', zIndex: 1};

// The template's numbers. Grid emits minmax(MIN, 1fr); 240 still fits a
// 320px phone (320 − 2×24 page − 2×16 inset). Two columns collapse to one
// below 2×240 + 32 gap = 512px of card, which is where the container query
// moves the photo up and tightens the inset.
const COLUMN_MIN_WIDTH = 240;
const CARD_WRAP: CSSProperties = {width: '100%', maxWidth: 1000, marginInline: 'auto'};
const COVER_STYLE: CSSProperties = {
  display: 'block',
  width: '100%',
  height: '100%',
  minHeight: 220,
  objectFit: 'cover',
  // Whatever the crop, keep the signboard (60% down the photo) in view.
  objectPosition: '50% 60%',
};
const SPLIT_CSS = `
.auth-split-grid {
  container-type: inline-size;
  container-name: auth-split;
  padding: var(--spacing-8);
}
.auth-split-image {
  width: 100%;
  order: 0;
}
/* Fit a laptop's window without scrolling (owner, 21 Dec 2026, D-165). At
 * full size the card and footer need about 786px of height. On shorter
 * windows the card's inset tightens first, then the card and footer scale
 * down in steps; each step fits down to the next breakpoint (measured).
 * Under about 635px (rare on a desktop) the page scrolls rather than shrink
 * the text further. */
@media (max-height: 800px) {
  .auth-split-grid {
    padding: var(--spacing-6);
  }
}
@media (max-height: 779px) {
  .auth-split-stack {
    zoom: 0.94;
  }
}
@media (max-height: 735px) {
  .auth-split-stack {
    zoom: 0.88;
  }
}
@media (max-height: 691px) {
  .auth-split-stack {
    zoom: 0.82;
  }
}
@media (max-height: 648px) {
  .auth-split-stack {
    zoom: 0.8;
  }
}
@container auth-split (max-width: 511px) {
  .auth-split-grid {
    padding: var(--spacing-4);
  }
  .auth-split-image {
    order: -1;
  }
}
`;

/** Which of the two frames is showing, for content that aligns with it. */
const SplitContext = createContext(false);

/** The lockup's stack: left-aligned beside a photo, centred above a card. */
export function AuthLockup({children}: {children: ReactNode}) {
  const split = useContext(SplitContext);
  return (
    <VStack gap={3} hAlign={split ? 'start' : 'center'}>
      {children}
    </VStack>
  );
}

/** A line of supporting text, aligned with the frame. */
export function AuthNote({
  children,
  type = 'supporting',
}: {
  children: ReactNode;
  type?: 'supporting' | 'body';
}) {
  const split = useContext(SplitContext);
  return (
    <Text
      type={type}
      color="secondary"
      justify={split ? undefined : 'center'}
      display="block"
    >
      {children}
    </Text>
  );
}

export interface AuthCover {
  src: string;
  alt: string;
}

export function AuthFrame({
  lockup,
  eyebrow,
  title,
  subtitle,
  children,
  footer,
  cover,
  width = 400,
  backdropTone = 'light',
}: {
  /** The desktop backdrop's colouring: `dark` on a page in dark mode. */
  backdropTone?: 'light' | 'dark';
  /** The college's `BrandMark`: above the card, or atop the form when split. */
  lockup?: ReactNode;
  /** Above the title: a badge ("Super admin"). */
  eyebrow?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  children: ReactNode;
  /** Under the card. */
  footer?: ReactNode;
  /** The photo beside the form: turns the frame into `login-split`. */
  cover?: AuthCover;
  /** The single column's width, without a cover. */
  width?: number;
}) {
  const isPhone = useIsPhone();

  if (cover && !isPhone) {
    return (
      <SplitContext.Provider value={true}>
        <Center
          role="main"
          axis="both"
          padding={isPhone ? 4 : 6}
          minHeight="100dvh"
          style={PAGE_STYLE}
        >
          <style>{SPLIT_CSS}</style>
          <AuthBackdrop tone={backdropTone} />
          <VStack gap={4} width="100%" style={ABOVE_BACKDROP} className="auth-split-stack">
            <div style={CARD_WRAP}>
              <Card padding={0} width="100%">
                <Grid
                  columns={{minWidth: COLUMN_MIN_WIDTH, repeat: 'fit'}}
                  gap={8}
                  align="stretch"
                  className="auth-split-grid"
                >
                  <Section variant="transparent" padding={0} height="100%">
                    <VStack gap={6} height="100%">
                      {lockup}
                      <StackItem size="fill">
                        <Center axis="vertical" height="100%">
                          <VStack gap={5} hAlign="stretch" width="100%">
                            <VStack gap={1}>
                              {eyebrow}
                              <Text type="display-1" as="h1">
                                {title}
                              </Text>
                              {subtitle ? (
                                <Text type="body" color="secondary" size="sm">
                                  {subtitle}
                                </Text>
                              ) : null}
                            </VStack>
                            {children}
                          </VStack>
                        </Center>
                      </StackItem>
                    </VStack>
                  </Section>

                  {/* The transparent Card clips the photo to its rounded corners. */}
                  <div className="auth-split-image">
                    <Card variant="transparent" padding={0} width="100%" height="100%">
                      {/* A plain <img>: a fixed local photo, cropped by CSS to
                        whatever height the form takes. */}
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img style={COVER_STYLE} src={cover.src} alt={cover.alt} />
                    </Card>
                  </div>
                </Grid>
              </Card>
            </div>

            {footer ? <VStack hAlign="center">{footer}</VStack> : null}
          </VStack>
        </Center>
      </SplitContext.Provider>
    );
  }

  return (
    <Center role="main" axis="both" padding={isPhone ? 4 : 6} minHeight="100dvh" style={PAGE_STYLE}>
      <VStack gap={5} hAlign="center" width="100%" maxWidth={width}>
        {lockup}

        <Card padding={isPhone ? 5 : 8} width="100%">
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
