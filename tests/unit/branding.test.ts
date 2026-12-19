import {describe, expect, it} from 'vitest';
import {isYearLabel} from '../../lib/academic-year';
import {
  CREATOR,
  DEFAULT_BRANDING,
  displayCollegeName,
  resolveBranding,
  safeLogoPath,
} from '../../lib/branding';
import {monogram} from '../../lib/monogram';
import {SETTING_DEFAULTS} from '../../lib/settings';
import {DEFAULT_SETTINGS} from '../../prisma/seed/settings';

const noSettings = {appName: '', shortName: '', tagline: '', logoPath: '', collegeName: 'SUJC'};

describe('branding (Phase 2 §G1.3)', () => {
  it('falls back to the built-in names with nothing set', () => {
    expect(resolveBranding(noSettings, {})).toEqual({
      appName: DEFAULT_BRANDING.appName,
      shortName: DEFAULT_BRANDING.appName,
      tagline: DEFAULT_BRANDING.tagline,
      logoPath: null,
      collegeName: 'SUJC',
    });
  });

  it('takes the environment over the default, and a setting over both', () => {
    const env = {
      APP_NAME: 'Pariksha',
      APP_SHORT_NAME: 'Pariksha',
      APP_LOGO_PATH: '/branding/l.png',
    };
    expect(resolveBranding(noSettings, env)).toMatchObject({
      appName: 'Pariksha',
      logoPath: '/branding/l.png',
    });
    expect(resolveBranding({...noSettings, appName: 'Sandip Pariksha'}, env).appName).toBe(
      'Sandip Pariksha',
    );
  });

  it('uses the full name as the short name when only the name is renamed', () => {
    expect(resolveBranding({...noSettings, appName: 'Pariksha'}, {}).shortName).toBe('Pariksha');
  });

  it('accepts only a served path or an https logo', () => {
    expect(safeLogoPath('/branding/logo.png')).toBe('/branding/logo.png');
    expect(safeLogoPath('https://cdn.example.org/logo.svg')).toBe(
      'https://cdn.example.org/logo.svg',
    );
    for (const bad of [
      'javascript:alert(1)',
      'http://x/y.png',
      '//evil/x.png',
      '/a/../b.png',
      'x.png',
    ]) {
      expect(safeLogoPath(bad), bad).toBeNull();
    }
  });

  it('keeps the creator credit out of settings', () => {
    expect(CREATOR).toBe('Tejas Jadhav');
    expect(Object.keys(SETTING_DEFAULTS).some((key) => /creator|crafted/i.test(key))).toBe(false);
  });

  it('draws two letters for the icon', () => {
    expect(monogram('IT Practice')).toBe('IP');
    expect(monogram('Pariksha')).toBe('PA');
  });
});

describe('seeded settings (D-132)', () => {
  it('are exactly the keys the app reads', () => {
    expect(DEFAULT_SETTINGS.map((row) => row.key).sort()).toEqual(
      Object.keys(SETTING_DEFAULTS).sort(),
    );
  });
});

describe('academic year labels', () => {
  it('want the start year and the next', () => {
    expect(isYearLabel('2027-28')).toBe(true);
    expect(isYearLabel('2099-00')).toBe(true);
    expect(isYearLabel('2027-29')).toBe(false);
    expect(isYearLabel('2027')).toBe(false);
    expect(isYearLabel('27-28')).toBe(false);
  });
});

describe('displayCollegeName (UI review)', () => {
  const translated = 'संदीप युनिव्हर्सिटी · ज्युनिअर कॉलेज, नाशिक';

  it('shows the translation while the setting is empty or the default', () => {
    expect(displayCollegeName({collegeName: ''}, translated)).toBe(translated);
    expect(displayCollegeName({collegeName: '  '}, translated)).toBe(translated);
    expect(
      displayCollegeName({collegeName: SETTING_DEFAULTS['branding.collegeName']}, translated),
    ).toBe(translated);
  });

  it('shows the name the super admin typed, in every language', () => {
    expect(displayCollegeName({collegeName: ' New College, Pune '}, translated)).toBe(
      'New College, Pune',
    );
  });
});
