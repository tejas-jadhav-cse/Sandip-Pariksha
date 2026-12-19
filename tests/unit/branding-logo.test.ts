import {describe, expect, it} from 'vitest';
import {
  LOGO_MAX_BYTES,
  checkLogo,
  logoKey,
  logoPathFor,
  mimeForLogoKey,
  sniffLogo,
} from '../../lib/branding-logo';
import {safeLogoPath} from '../../lib/branding';

const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0]);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0]);
const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0x57, 0x45, 0x42, 0x50]);
const svg = new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>');

describe('logo upload (spec §12.4)', () => {
  it('recognises PNG, JPEG and WebP by their first bytes', () => {
    expect(sniffLogo(png)?.ext).toBe('png');
    expect(sniffLogo(jpeg)?.ext).toBe('jpg');
    expect(sniffLogo(webp)?.ext).toBe('webp');
  });

  it('refuses SVG and anything else, whatever the file is called', () => {
    expect(checkLogo(svg)).toEqual({ok: false, reason: 'type'});
    expect(checkLogo(new TextEncoder().encode('GIF89a'))).toEqual({ok: false, reason: 'type'});
  });

  it('refuses empty and oversized files', () => {
    expect(checkLogo(new Uint8Array())).toEqual({ok: false, reason: 'empty'});
    const big = new Uint8Array(LOGO_MAX_BYTES + 1);
    big.set(png);
    expect(checkLogo(big)).toEqual({ok: false, reason: 'tooBig'});
  });

  it('serves each upload at its own address, which the branding accepts', () => {
    const check = checkLogo(png);
    if (!check.ok) throw new Error('png refused');
    expect(logoKey('1766000000000', check.type)).toBe('branding/logo-1766000000000.png');
    const path = logoPathFor('1766000000000');
    expect(path).toBe('/branding/logo/1766000000000');
    expect(safeLogoPath(path)).toBe(path);
    expect(mimeForLogoKey('branding/logo-1.webp')).toBe('image/webp');
  });
});
