import {describe, expect, it} from 'vitest';
import {
  TOKEN_TTL_SECONDS,
  assetObjectKey,
  maskToken,
  mintToken,
  verifyToken,
} from '../../lib/roadmaps/token';

/**
 * The ticket that lets a sandboxed frame read a roadmap (M10A §6).
 *
 * This is the whole access check for the roadmap origin — there is no session
 * cookie there and no database — so it is tested as a security boundary
 * rather than as a helper: a ticket for one asset must be useless for
 * another, a tampered one must fail, and an expired one must stop working.
 */

const SECRET = 'a-secret-long-enough-to-pass-the-env-check';
const NOW = 1_700_000_000_000;

describe('mintToken / verifyToken', () => {
  it('accepts a fresh ticket for the asset it was made for', () => {
    const token = mintToken(SECRET, 'asset-1', 3, NOW);
    expect(verifyToken(SECRET, token, 'asset-1', 3, NOW)).toEqual({ok: true});
  });

  it('is useless for a different asset', () => {
    const token = mintToken(SECRET, 'asset-1', 3, NOW);
    expect(verifyToken(SECRET, token, 'asset-2', 3, NOW)).toEqual({ok: false, reason: 'bad'});
  });

  it('is useless for a different revision of the same asset', () => {
    const token = mintToken(SECRET, 'asset-1', 3, NOW);
    expect(verifyToken(SECRET, token, 'asset-1', 4, NOW)).toEqual({ok: false, reason: 'bad'});
  });

  it('is useless under a different secret', () => {
    const token = mintToken(SECRET, 'asset-1', 3, NOW);
    expect(verifyToken(`${SECRET}x`, token, 'asset-1', 3, NOW)).toEqual({
      ok: false,
      reason: 'bad',
    });
  });

  it('cannot have its expiry pushed out', () => {
    const token = mintToken(SECRET, 'asset-1', 3, NOW);
    const [, signature] = [token.slice(0, token.indexOf('-')), token.slice(token.indexOf('-') + 1)];
    const forged = `${Math.floor(NOW / 1000) + 99_999}-${signature}`;
    expect(verifyToken(SECRET, forged, 'asset-1', 3, NOW)).toEqual({ok: false, reason: 'bad'});
  });

  it('stops working once it is old', () => {
    const token = mintToken(SECRET, 'asset-1', 3, NOW);
    const later = NOW + (TOKEN_TTL_SECONDS + 1) * 1000;
    expect(verifyToken(SECRET, token, 'asset-1', 3, later)).toEqual({
      ok: false,
      reason: 'expired',
    });
  });

  it('still works a minute before it expires', () => {
    const token = mintToken(SECRET, 'asset-1', 3, NOW);
    expect(verifyToken(SECRET, token, 'asset-1', 3, NOW + (TOKEN_TTL_SECONDS - 60) * 1000)).toEqual(
      {ok: true},
    );
  });

  it('refuses rubbish without pretending it was nearly right', () => {
    for (const bad of ['', '-', 'abc', '123', '0-x', '-sig', 'x-sig']) {
      expect(verifyToken(SECRET, bad, 'asset-1', 3, NOW).ok).toBe(false);
    }
  });

  it('carries safely in a URL path', () => {
    const token = mintToken(SECRET, 'asset-1', 3, NOW);
    expect(token).toMatch(/^\d+-[A-Za-z0-9_-]+$/);
    expect(encodeURIComponent(token)).toBe(token);
  });
});

describe('assetObjectKey', () => {
  it('maps a file to its revision', () => {
    expect(assetObjectKey('a1', 2, 'index.html')).toBe('roadmaps/a1/2/index.html');
    expect(assetObjectKey('a1', 2, 'assets/logo.png')).toBe('roadmaps/a1/2/assets/logo.png');
  });

  it('refuses anything that could climb out of its own folder', () => {
    for (const path of [
      '../other/index.html',
      'assets/../../secret',
      './index.html',
      'a//b',
      '',
      '/',
      'a\\b',
      'a?b',
      'a b',
    ]) {
      expect(assetObjectKey('a1', 2, path), path).toBeNull();
    }
  });

  it('refuses a path long enough to be an attack rather than a file', () => {
    expect(assetObjectKey('a1', 2, `${'a'.repeat(600)}.png`)).toBeNull();
  });
});

describe('maskToken', () => {
  it('hides the ticket wherever a URL is written down', () => {
    expect(maskToken('/r/asset-1/2/1700000900-AbCd_eF/index.html')).toBe(
      '/r/asset-1/2/<token>/index.html',
    );
  });

  it('hides whatever was sent, not only a well-formed ticket', () => {
    // A refusal is the line that always gets logged, so the malformed case
    // is the one that matters most.
    expect(maskToken('/r/asset-1/2/nonsense/index.html')).toBe('/r/asset-1/2/<token>/index.html');
  });

  it('leaves a path with no ticket in it alone', () => {
    expect(maskToken('/health')).toBe('/health');
  });
});
