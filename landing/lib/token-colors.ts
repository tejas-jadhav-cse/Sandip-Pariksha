'use client';

import {type RefObject, useEffect, useRef, useState} from 'react';

/**
 * Astryx colour tokens as plain colours, for the React Bits components on the
 * landing page (D-168, D-169). Those components paint on a canvas or in
 * WebGL, which cannot read `var(--…)`, and some accept only hex. Each token
 * is resolved on a hidden probe element (so the theme decides the colour, in
 * light and dark alike) and re-read when the device switches scheme. No hex
 * is written in the source.
 */

/** `rgb(…)` / `rgba(…)` as `#rrggbb` (alpha dropped). Pure, for tests. */
export function rgbToHex(value: string): string | null {
  const parts = value.match(/[\d.]+/g);
  if (!parts || parts.length < 3) return null;
  return `#${parts
    .slice(0, 3)
    .map((n) =>
      Math.round(Math.min(255, Math.max(0, Number(n))))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

export function resolveTokens(
  probe: HTMLElement,
  tokens: readonly string[],
  format: 'rgb' | 'hex',
): string[] {
  return tokens.map((token) => {
    probe.style.color = `var(${token})`;
    const rgb = getComputedStyle(probe).color;
    return format === 'hex' ? (rgbToHex(rgb) ?? rgb) : rgb;
  });
}

/**
 * The tokens' colours, or null before the first read (server render, first
 * frame). Render `<span ref={probeRef} hidden />` somewhere inside the theme.
 */
export function useTokenColors(
  tokens: readonly string[],
  format: 'rgb' | 'hex' = 'rgb',
): {probeRef: RefObject<HTMLSpanElement | null>; colors: string[] | null} {
  const probeRef = useRef<HTMLSpanElement>(null);
  const [colors, setColors] = useState<string[] | null>(null);
  const key = tokens.join(',');

  useEffect(() => {
    const probe = probeRef.current;
    if (!probe) return;
    const list = key.split(',');
    const update = () => setColors(resolveTokens(probe, list, format));
    update();
    const scheme = window.matchMedia('(prefers-color-scheme: dark)');
    scheme.addEventListener('change', update);
    return () => scheme.removeEventListener('change', update);
  }, [key, format]);

  return {probeRef, colors};
}
