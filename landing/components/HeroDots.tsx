'use client';

import dynamic from 'next/dynamic';
import {useEffect, useState} from 'react';
import {hasHardwareWebGL2} from '@/components/backgrounds/webgl';
import {useReducedMotion} from '@/lib/motion';
import {useTokenColors} from '@landing/lib/token-colors';

/**
 * A faint, springy dot grid behind the hero (D-169): React Bits' DotGrid. The
 * dots are the border colour and light up in the text colour near the
 * cursor, like graph paper reacting to a pen.
 *
 * Desktop with a mouse only, on a real graphics card (the D-164 check), and
 * loaded after the page so the headline paints first. Under Reduce motion the
 * dots stay put (no intro, no cursor push, no click shock).
 */
const DotGrid = dynamic(() => import('@landing/components/reactbits/DotGrid'), {ssr: false});

const TOKENS = ['--color-border-emphasized', '--color-text-primary'] as const;

export function HeroDots() {
  const {probeRef, colors} = useTokenColors(TOKENS, 'hex');
  const [canDraw, setCanDraw] = useState(false);
  const isReduced = useReducedMotion();

  useEffect(() => {
    setCanDraw(
      window.matchMedia('(min-width: 1024px) and (pointer: fine)').matches && hasHardwareWebGL2(),
    );
  }, []);

  return (
    <span className="lp-hero-dots" aria-hidden="true">
      <span ref={probeRef} hidden />
      {canDraw && colors ? (
        <DotGrid
          dotSize={3}
          gap={26}
          baseColor={colors[0]}
          activeColor={colors[1]}
          proximity={150}
          strength={0.8}
          swell={0.6}
          glow={0}
          fade={0.6}
          opacity={0.9}
          intro={!isReduced}
          mouseInteraction={!isReduced}
          clickShock={!isReduced}
          dpr={1}
        />
      ) : null}
    </span>
  );
}
