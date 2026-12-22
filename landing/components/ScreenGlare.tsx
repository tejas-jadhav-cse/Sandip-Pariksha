'use client';

import type {ReactNode} from 'react';
import GlareHover from '@landing/components/reactbits/GlareHover';

/**
 * A light streak across a screenshot when the pointer passes over it (D-169):
 * React Bits' GlareHover. The colour is `--lp-glare-color` (landing.css), a
 * light-on-light, light-on-dark pair of Astryx tokens. Nothing happens on a
 * touch screen; under Reduce motion the component does not sweep.
 */
export function ScreenGlare({children, radius}: {children: ReactNode; radius: string}) {
  return (
    <GlareHover
      width="100%"
      borderRadius={radius}
      glareColor="var(--lp-glare-color)"
      glareOpacity={0.45}
      glareAngle={-35}
      glareSize={45}
      softness={0.8}
      blendMode="screen"
      rimGlint={false}
      transitionDuration={900}
      style={{display: 'block'}}
    >
      {children}
    </GlareHover>
  );
}
