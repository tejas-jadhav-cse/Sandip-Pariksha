'use client';

import dynamic from 'next/dynamic';
import {useEffect, useRef, useState} from 'react';
import {hasHardwareWebGL2} from '@/components/backgrounds/webgl';
import {useReducedMotion} from '@/lib/motion';

/**
 * The grainy, slowly drifting colour field behind the final call to action
 * (owner, 22 Dec 2026, D-168): React Bits' Grainient
 * (components/backgrounds/Grainient.jsx).
 *
 * - Colours are Astryx tokens, not hex. The component reads colours through
 *   a 2D canvas, which cannot resolve `var(--…)`, so each token is resolved
 *   to its computed colour on a hidden probe first — and again when the
 *   device switches between light and dark.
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

function resolveTokens(probe: HTMLElement): string[] {
  return TOKENS.map((token) => {
    probe.style.color = `var(${token})`;
    return getComputedStyle(probe).color;
  });
}

export function CtaGrain() {
  const probeRef = useRef<HTMLSpanElement>(null);
  const [colors, setColors] = useState<string[] | null>(null);
  const isReduced = useReducedMotion();

  useEffect(() => {
    const probe = probeRef.current;
    if (!probe || !hasHardwareWebGL2()) return;
    const update = () => setColors(resolveTokens(probe));
    update();
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    scheme.addEventListener('change', update);
    return () => scheme.removeEventListener('change', update);
  }, []);

  return (
    <span className="lp-cta-grain" aria-hidden="true">
      <span ref={probeRef} className="lp-cta-grain-probe" />
      {colors ? (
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
