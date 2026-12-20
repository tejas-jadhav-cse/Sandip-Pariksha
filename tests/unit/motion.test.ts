import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {
  MOTION_INIT_SCRIPT,
  parseMotionPreference,
  resolveReducedMotion,
} from '@/lib/motion/preference';
import {STAGGER_CAP, staggerIndex} from '@/lib/motion/stagger';
import {countUpValue, easeOutCubic} from '@/lib/motion/extras/countUp';

describe('motion preference (D-153)', () => {
  it('parses stored values and falls back to system', () => {
    expect(parseMotionPreference('reduce')).toBe('reduce');
    expect(parseMotionPreference('full')).toBe('full');
    expect(parseMotionPreference('system')).toBe('system');
    expect(parseMotionPreference(null)).toBe('system');
    expect(parseMotionPreference('on')).toBe('system');
  });

  it('resolves against the OS setting', () => {
    expect(resolveReducedMotion('system', true)).toBe(true);
    expect(resolveReducedMotion('system', false)).toBe(false);
    expect(resolveReducedMotion('reduce', false)).toBe(true);
    expect(resolveReducedMotion('full', true)).toBe(false);
  });

  it('init script sets both attributes for reduce', () => {
    const attrs = new Map<string, string>();
    const root = {setAttribute: (k: string, v: string) => attrs.set(k, v)};
    const run = new Function('localStorage', 'document', MOTION_INIT_SCRIPT);
    run({getItem: () => 'reduce'}, {documentElement: root});
    expect(attrs.get('data-motion')).toBe('reduce');
    expect(attrs.has('data-astryx-reduced-motion')).toBe(true);

    attrs.clear();
    run({getItem: () => 'full'}, {documentElement: root});
    expect(attrs.get('data-motion')).toBe('full');
    expect(attrs.has('data-astryx-reduced-motion')).toBe(false);

    attrs.clear();
    run({getItem: () => null}, {documentElement: root});
    expect(attrs.size).toBe(0);
  });
});

describe('stagger', () => {
  it('caps at 8 items', () => {
    expect(staggerIndex(0)).toBe(0);
    expect(staggerIndex(3)).toBe(3);
    expect(staggerIndex(50)).toBe(STAGGER_CAP - 1);
    expect(staggerIndex(-1)).toBe(0);
  });
});

describe('count-up', () => {
  it('eases from start to target', () => {
    expect(easeOutCubic(0)).toBe(0);
    expect(easeOutCubic(1)).toBe(1);
    expect(countUpValue(0, 80, 0)).toBe(0);
    expect(countUpValue(0, 80, 1)).toBe(80);
    expect(countUpValue(70, 74, 1)).toBe(74);
    expect(countUpValue(0, 10, 0.5, 1)).toBeCloseTo(8.8, 1);
  });
});

describe('motion.css', () => {
  const css = readFileSync('lib/motion/motion.css', 'utf8');

  it('takes every duration and curve from an Astryx token', () => {
    const decls = [...css.matchAll(/--motion-(instant|fast|base|slow|exit|ease-[a-z]+):\s*([^;]+);/g)];
    expect(decls.length).toBeGreaterThan(0);
    for (const [, , value] of decls) {
      expect(value).toMatch(/^(var\(--(duration|ease)-[a-z-]+\)|0ms)$/);
    }
  });

  it('reduces motion for the OS setting and the device choice', () => {
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
    expect(css).toContain(":root[data-motion='reduce']");
    expect(css).toContain(":root:not([data-motion='full'])");
  });
});
