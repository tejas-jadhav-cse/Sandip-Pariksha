'use client';

import dynamic from 'next/dynamic';
import {type CSSProperties, useEffect, useState} from 'react';

/**
 * The animated backdrop behind the desktop sign-in card (owner, 21 Dec 2026,
 * D-164): React Bits' GradientASCII, a WebGL gradient drawn in ASCII
 * characters, filling the window behind the card. Phones never render it
 * (AuthFrame only uses it in the split, desktop frame).
 *
 * It loads in the browser only (WebGL), after the form, so it never delays
 * sign-in; until then the plain page colour shows. It sits under everything
 * and never takes clicks. With reduced motion the component holds still.
 *
 * It is skipped where the graphics card cannot draw it: no WebGL2, or WebGL
 * drawn in software (SwiftShader, llvmpipe, Microsoft Basic Render Driver —
 * a lab PC without a graphics driver, or headless Chrome). There the shaders
 * run on the CPU and starve the page: typing in the sign-in form lagged badly
 * enough that the e2e lockout test submitted half-typed forms. The canvas is
 * also held to 1× pixel density, which costs a quarter of 2× on a sharp
 * screen and looks the same in a soft background.
 *
 * The colours are hex — a canvas reads them through a 2D context, so Astryx
 * CSS variables cannot be passed.
 */
const GradientASCII = dynamic(() => import('@/components/backgrounds/GradientASCII'), {
  ssr: false,
});

// Dark page: the component's own ramp glows on the dark background. Light
// page: the pale end of that ramp vanishes on the light grey, so the light
// page uses deeper blues from the same family.
const COLORS = {
  dark: ['#1e3fd8', '#f6f8ff', '#a5d8ff', '#38bdf8'],
  light: ['#1e3fd8', '#2f6fe8', '#38bdf8', '#7cc4ff'],
};

const LAYER: CSSProperties = {
  position: 'fixed',
  inset: 0,
  zIndex: 0,
  pointerEvents: 'none',
};

const SOFTWARE_RENDERER = /swiftshader|llvmpipe|softpipe|basic render|software/i;

/** True when this browser draws WebGL2 on a real graphics card. */
function hasHardwareWebGL2(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {failIfMajorPerformanceCaveat: true});
    if (!gl) return false;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const renderer = String(
      gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '',
    );
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return !SOFTWARE_RENDERER.test(renderer);
  } catch {
    return false;
  }
}

export function AuthBackdrop({tone = 'light'}: {tone?: 'light' | 'dark'}) {
  const [canAnimate, setCanAnimate] = useState(false);

  useEffect(() => {
    setCanAnimate(hasHardwareWebGL2());
  }, []);

  if (!canAnimate) return null;

  return (
    <div style={LAYER} aria-hidden="true">
      <GradientASCII
        colors={COLORS[tone]}
        shape="horizon"
        characters=" =+xX0S8#@"
        cellSize={18}
        density={0.8}
        lightMode={tone === 'light'}
        clickEffect="none"
        dpr={1}
      />
    </div>
  );
}
