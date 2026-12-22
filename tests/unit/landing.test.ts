import {readFileSync} from 'node:fs';
import {describe, expect, it} from 'vitest';
import {DEFAULT_BRANDING} from '@/lib/branding';
import {
  DEFAULT_LOGO_SRC,
  LANDING_DEFAULT_BRANDING,
  brandingFromEnv,
  brandingFromManifest,
  safeLogoSrc,
} from '@landing/lib/branding';
import {testedStudentsFromReport} from '@landing/lib/claims';
import {getMessages} from '@landing/lib/i18n';
import {format, localePath, resolveLandingLocale} from '@landing/lib/locale';
import {isStickyBarVisible} from '@landing/lib/sticky';
import {rgbToHex} from '@landing/lib/token-colors';
import {faqJsonLd, jsonLdString, organizationJsonLd} from '@landing/lib/structured-data';

/** The public landing page's pure parts (D-167). */

describe('landing locale', () => {
  it('takes ?lang= first, then the cookie, then English', () => {
    expect(resolveLandingLocale('mr', 'en')).toBe('mr');
    expect(resolveLandingLocale(null, 'mr')).toBe('mr');
    expect(resolveLandingLocale('xx', undefined)).toBe('en');
    expect(resolveLandingLocale(null, 'de')).toBe('en');
  });

  it('gives each language its public address', () => {
    expect(localePath('en')).toBe('/');
    expect(localePath('mr')).toBe('/?lang=mr');
  });

  it('fills {placeholders} and leaves unknown ones alone', () => {
    expect(format('{appName} home', {appName: 'IT Practice'})).toBe('IT Practice home');
    expect(format('Step {n} of {total}', {n: 2})).toBe('Step 2 of {total}');
  });
});

describe('landing strings', () => {
  type Tree = {[key: string]: unknown};
  const shape = (value: unknown, path = ''): string[] => {
    if (Array.isArray(value))
      return [`${path}[${value.length}]`, ...value.flatMap((v, i) => shape(v, `${path}[${i}]`))];
    if (value && typeof value === 'object') {
      return Object.entries(value as Tree).flatMap(([k, v]) => [
        `${path}.${k}`,
        ...shape(v, `${path}.${k}`),
      ]);
    }
    return [];
  };

  it('has every English string in Marathi too, with the same structure', () => {
    expect(shape(getMessages('mr'))).toEqual(shape(getMessages('en')));
  });

  it('keeps the same placeholders in both languages', () => {
    const placeholders = (value: unknown): string[] =>
      typeof value === 'string'
        ? (value.match(/\{\w+\}/g) ?? [])
        : value && typeof value === 'object'
          ? Object.values(value as Tree).flatMap(placeholders)
          : [];
    expect(placeholders(getMessages('mr'))).toEqual(placeholders(getMessages('en')));
  });

  it('has the six FAQ questions', () => {
    expect(getMessages('en').faq.items).toHaveLength(6);
  });
});

describe('landing branding', () => {
  it('uses the same defaults as the LMS', () => {
    expect(LANDING_DEFAULT_BRANDING).toEqual(DEFAULT_BRANDING);
  });

  it('reads the environment like the LMS does with no setting', () => {
    expect(brandingFromEnv({})).toEqual({...DEFAULT_BRANDING, logoSrc: DEFAULT_LOGO_SRC});
    expect(
      brandingFromEnv({APP_NAME: ' SU Pariksha ', APP_LOGO_PATH: '/branding/logo.png'}),
    ).toEqual({
      appName: 'SU Pariksha',
      shortName: 'SU Pariksha',
      tagline: DEFAULT_BRANDING.tagline,
      logoSrc: '/branding/logo.png',
    });
  });

  it("takes the LMS manifest's names and first icon", () => {
    const fallback = brandingFromEnv({});
    expect(
      brandingFromManifest(
        {
          name: 'SU Pariksha',
          short_name: 'Pariksha',
          description: 'Tagline',
          icons: [{src: '/brand-icon?size=192'}],
        },
        fallback,
      ),
    ).toEqual({
      appName: 'SU Pariksha',
      shortName: 'Pariksha',
      tagline: 'Tagline',
      logoSrc: '/brand-icon?size=192',
    });
  });

  it('falls back field by field on a broken manifest', () => {
    const fallback = brandingFromEnv({APP_NAME: 'Env Name'});
    expect(brandingFromManifest(null, fallback)).toEqual(fallback);
    expect(
      brandingFromManifest({name: '  ', icons: [{src: 'javascript:alert(1)'}]}, fallback),
    ).toEqual(fallback);
  });

  it('accepts only a root-relative path or an https logo', () => {
    expect(safeLogoSrc('/branding/logo.png')).toBe('/branding/logo.png');
    expect(safeLogoSrc('https://cdn.example.com/logo.png')).toBe(
      'https://cdn.example.com/logo.png',
    );
    expect(safeLogoSrc('//evil.example/logo.png')).toBeNull();
    expect(safeLogoSrc('/../etc/passwd')).toBeNull();
    expect(safeLogoSrc('http://example.com/logo.png')).toBeNull();
  });
});

describe('landing claims', () => {
  const report = (submitted: string) => `# Load test report

## 1. Live exam: 350 students

| Measure | Budget | Result | Pass? |
| --- | --- | --- | --- |
| Failed saves | 0 | 0 | yes |
${submitted}

## 2. Practice rush

| Submitted | 300/300 | 300/300 | yes |
`;

  it('says nothing while the real report is blank', () => {
    expect(
      testedStudentsFromReport(readFileSync('docs/runbook/load-test-report.md', 'utf8')),
    ).toBeNull();
  });

  it('gives N only when the live-exam run is recorded as passed', () => {
    expect(testedStudentsFromReport(report('| Submitted | 350/350 | 350/350 | yes |'))).toBe(350);
    expect(testedStudentsFromReport(report('| Submitted | 350/350 | 350/350 | ✅ |'))).toBe(350);
  });

  it('gives nothing for a failed, partial or unmarked run', () => {
    expect(testedStudentsFromReport(report('| Submitted | 350/350 | 350/350 | no |'))).toBeNull();
    expect(testedStudentsFromReport(report('| Submitted | 350/350 | 349/350 | yes |'))).toBeNull();
    expect(testedStudentsFromReport(report('| Submitted | 350/350 | 350/350 | |'))).toBeNull();
    expect(testedStudentsFromReport(report(''))).toBeNull();
  });
});

describe('landing sticky bar', () => {
  const vh = 800;
  it('hides while the hero is on screen', () => {
    expect(isStickyBarVisible({heroBottom: 200, ctaTop: 5000, viewportHeight: vh})).toBe(false);
  });
  it('shows once the hero has scrolled away', () => {
    expect(isStickyBarVisible({heroBottom: -10, ctaTop: 3000, viewportHeight: vh})).toBe(true);
  });
  it('hides again near the final call to action', () => {
    expect(isStickyBarVisible({heroBottom: -4000, ctaTop: 600, viewportHeight: vh})).toBe(false);
  });
});

describe('landing structured data', () => {
  it('describes the college by name and address only', () => {
    expect(
      organizationJsonLd({
        name: 'College',
        url: 'https://x.test',
        locality: 'Nashik',
        region: 'Maharashtra',
      }),
    ).toEqual({
      '@context': 'https://schema.org',
      '@type': 'EducationalOrganization',
      name: 'College',
      url: 'https://x.test',
      address: {
        '@type': 'PostalAddress',
        addressLocality: 'Nashik',
        addressRegion: 'Maharashtra',
        addressCountry: 'IN',
      },
    });
  });

  it('lists the FAQ exactly as shown', () => {
    const data = faqJsonLd([{question: 'Q?', answer: 'A.'}]);
    expect(data.mainEntity).toEqual([
      {'@type': 'Question', name: 'Q?', acceptedAnswer: {'@type': 'Answer', text: 'A.'}},
    ]);
  });

  it('cannot close its own script tag', () => {
    expect(jsonLdString({a: '</script><script>alert(1)</script>'})).not.toContain('</script>');
  });
});

describe('landing token colours', () => {
  it('turns a computed rgb() colour into hex for the WebGL components', () => {
    expect(rgbToHex('rgb(212, 212, 212)')).toBe('#d4d4d4');
    expect(rgbToHex('rgba(0, 0, 0, 0.08)')).toBe('#000000');
    expect(rgbToHex('rgb(27 27 27)')).toBe('#1b1b1b');
    expect(rgbToHex('transparent')).toBeNull();
  });
});
