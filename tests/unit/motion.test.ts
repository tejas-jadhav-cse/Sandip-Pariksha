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
    const decls = [
      ...css.matchAll(/--motion-(instant|fast|base|slow|exit|ease-[a-z]+):\s*([^;]+);/g),
    ];
    expect(decls.length).toBeGreaterThan(0);
    for (const [, , value] of decls) {
      expect(value).toMatch(/^(var\(--(duration|ease)-[a-z-]+\)|0ms)$/);
    }
  });

  it('reduces motion for the OS setting and the device choice', () => {
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
    expect(css).toContain(":root[data-motion='reduce']");
    expect(css).toContain(":root:not([data-motion='full'])");
  });
});

describe('app-wide transitions (D-154)', () => {
  it('every role area plays the page entrance; the exam routes do not', async () => {
    const {existsSync} = await import('node:fs');
    for (const area of ['app/s/(app)', 'app/f', 'app/sa/(admin)']) {
      expect(readFileSync(`${area}/template.tsx`, 'utf8')).toContain('PageEnter');
    }
    expect(existsSync('app/s/(exam)/template.tsx')).toBe(false);
    expect(existsSync('app/s/(exam)/exam/template.tsx')).toBe(false);
  });

  it('the page entrance and the skeleton swap move only opacity and transform', () => {
    const frame = readFileSync('components/shell/PageFrame.module.css', 'utf8');
    expect(frame).toContain('var(--motion-rise');
    const keyframes = frame.slice(frame.indexOf('@keyframes page-enter'));
    const block = keyframes.slice(0, keyframes.indexOf('\n}') + 2);
    expect(block).toContain('transform');
    expect(block).not.toMatch(/(width|height|top|left)\s*:/);
    const css = readFileSync('lib/motion/motion.css', 'utf8');
    expect(css).toContain(".motion-swap > :not([aria-busy='true'])");
  });
});

describe('student screen motion (D-156)', () => {
  it('celebrates the highest unseen streak milestone only', async () => {
    const {milestoneToCelebrate} = await import('@/lib/motion/extras/confetti');
    expect(milestoneToCelebrate(3, new Set())).toBeNull();
    expect(milestoneToCelebrate(7, new Set())).toBe(7);
    expect(milestoneToCelebrate(45, new Set())).toBe(30);
    expect(milestoneToCelebrate(45, new Set([7, 30]))).toBeNull();
    expect(milestoneToCelebrate(120, new Set([7, 30]))).toBe(100);
  });

  it('records once-per-session keys once', async () => {
    const {addSeenKey} = await import('@/lib/motion/preference');
    expect(addSeenKey(null, 'home')).toBe('home');
    expect(addSeenKey('home', 'activity')).toBe('home activity');
    expect(addSeenKey('home activity', 'home')).toBe('home activity');
  });

  it('switches once-per-session entrances off and draws charts only in view', () => {
    const css = readFileSync('lib/motion/motion.css', 'utf8');
    expect(css).toContain(":root[data-motion-seen~='home'] [data-motion-once='home']");
    expect(css).toContain('[data-motion-inview]:not([data-inview]) [data-motion-draw]');
  });
});

describe('exam screen stays calm (D-157)', () => {
  it('uses no decorative motion classes and no looping animation', async () => {
    const {readdirSync} = await import('node:fs');
    const files = readdirSync('components/exam').filter(
      (f) => /\.(tsx|css)$/.test(f) && f !== 'ResultScreen.tsx' && f !== 'ReviewScreen.tsx',
    );
    for (const file of files) {
      const text = readFileSync(`components/exam/${file}`, 'utf8');
      expect(text, file).not.toMatch(
        /motion-(stagger|fade|scale|slide|step|breathe|swap)|CountUp|confetti|data-motion-(once|draw)/,
      );
      expect(text, file).not.toMatch(/infinite/);
    }
  });
});
