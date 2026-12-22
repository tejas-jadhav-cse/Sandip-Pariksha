'use client';

import dynamic from 'next/dynamic';
import {useEffect, useState} from 'react';
import {hasHardwareWebGL2} from '@/components/backgrounds/webgl';
import {useReducedMotion} from '@/lib/motion';
import {useTokenColors} from '@landing/lib/token-colors';

/**
 * The grainy, slowly drifting colour field behind the final call to action
 * (owner, 22 Dec 2026, D-168): React Bits' Grainient
 * (components/backgrounds/Grainient.jsx).
 *
 * - Colours are Astryx tokens, not hex, read through landing/lib/token-colors.ts
 *   (a 2D canvas cannot resolve `var(--…)`), again when light/dark changes.
 * - It loads in the browser only, after the page (`next/dynamic`), and only
 *   draws while the band is on screen (the component's own observer). It is
 *   skipped where WebGL2 is missing or drawn in software, as on the sign-in
 *   page (D-164); the band's plain surface colour shows instead.
 * - Under Reduce motion (the device's or the app's own setting) it holds
 *   still: no drift, no grain flicker, no cursor stirring, no intro bloom.
 * - The content sits on a Card above it, so text contrast never depends on
 *   the colours underneath.
 */
const Grainient = dynamic(() => import('@/components/backgrounds/Grainient'), {ssr: false});

/** Base first (it blends into the band's edges), then the tints. */
const TOKENS = [
  '--color-background-body',
  '--color-background-blue',
  '--color-background-purple',
  '--color-background-green',
  '--color-background-surface',
] as const;

export function CtaGrain() {
  const {probeRef, colors} = useTokenColors(TOKENS);
  const [canDraw, setCanDraw] = useState(false);
  const isReduced = useReducedMotion();

  useEffect(() => {
    setCanDraw(hasHardwareWebGL2());
  }, []);

  return (
    <span className="lp-cta-grain" aria-hidden="true">
      <span ref={probeRef} hidden />
      {canDraw && colors ? (
        <Grainient
          colors={colors}
          angle={55}
          flow={0.9}
          silk={0.3}
          grainAmount={0.06}
          grainSize={1.2}
          speed={isReduced ? 0 : 0.8}
          grainAnimated={!isReduced}
          interactive={!isReduced}
          clickSwirl={!isReduced}
          intro={!isReduced}
          dpr={1}
        />
      ) : null}
    </span>
  );
}
