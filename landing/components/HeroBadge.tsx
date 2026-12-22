'use client';

import ShinyText from '@landing/components/reactbits/ShinyText';
import {useReducedMotion} from '@/lib/motion';
import {useTokenColors} from '@landing/lib/token-colors';

/**
 * The small "HSC · Information Technology" pill above the headline (D-169),
 * with React Bits' ShinyText: a slow sheen from the secondary to the primary
 * text colour every few seconds. Until the colours are read (server render,
 * first frame) and under Reduce motion it is plain secondary text.
 */
const TOKENS = ['--color-text-secondary', '--color-text-primary'] as const;

export function HeroBadge({label}: {label: string}) {
  const {probeRef, colors} = useTokenColors(TOKENS);
  const isReduced = useReducedMotion();
  return (
    <span className="lp-hero-badge">
      <span ref={probeRef} hidden />
      {colors && !isReduced ? (
        <ShinyText
          text={label}
          color={colors[0]}
          shineColor={colors[1]}
          speed={2.4}
          delay={2.5}
          shineWidth={36}
          softness={0.9}
        />
      ) : (
        label
      )}
    </span>
  );
}
