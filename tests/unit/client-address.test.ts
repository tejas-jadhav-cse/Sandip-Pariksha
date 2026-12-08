import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';

/**
 * Who the app is willing to believe about the caller's address (SECURITY.md).
 *
 * `X-Forwarded-For` is an ordinary request header, so this is a trust
 * boundary, not a parsing detail: believing a forged one would put the rate
 * limiter and the audit log under the control of whoever is being limited.
 */

vi.mock('next/headers', () => ({cookies: vi.fn(), headers: vi.fn()}));
vi.mock('../../lib/prisma', () => ({prisma: {}}));

const {clientAddress} = await import('../../lib/auth/session');

const SECRET = 'edge-secret-for-tests';
const original = process.env.TRUSTED_PROXY_SECRET;

beforeEach(() => {
  process.env.TRUSTED_PROXY_SECRET = SECRET;
});

afterEach(() => {
  if (original === undefined) delete process.env.TRUSTED_PROXY_SECRET;
  else process.env.TRUSTED_PROXY_SECRET = original;
});

const request = (init: Record<string, string>): Headers => new Headers(init);

describe('with a trusted edge in front', () => {
  it('believes the forwarded address', () => {
    const headers = request({'x-edge-token': SECRET, 'x-forwarded-for': '203.0.113.9'});
    expect(clientAddress(headers)).toBe('203.0.113.9');
  });

  it('takes the last hop, which is the one the proxy itself saw', () => {
    // If the replace rule in the Caddyfile were ever dropped, Caddy would
    // append the real peer to whatever the client sent. The last value is the
    // real one either way; the first would be the client's own invention.
    const headers = request({
      'x-edge-token': SECRET,
      'x-forwarded-for': '10.0.0.1, 198.51.100.4, 203.0.113.9',
    });
    expect(clientAddress(headers)).toBe('203.0.113.9');
  });

  it('falls back to x-real-ip when there is no forwarded header', () => {
    const headers = request({'x-edge-token': SECRET, 'x-real-ip': '203.0.113.9'});
    expect(clientAddress(headers)).toBe('203.0.113.9');
  });

  it('reports nothing when the proxy sent no address at all', () => {
    expect(clientAddress(request({'x-edge-token': SECRET}))).toBeNull();
  });
});

describe('without a trusted edge', () => {
  it('ignores a forwarded address that carries no token', () => {
    const headers = request({'x-forwarded-for': '203.0.113.9'});
    expect(clientAddress(headers)).toBeNull();
  });

  it('ignores a forged token', () => {
    const headers = request({'x-edge-token': 'not-the-secret', 'x-forwarded-for': '203.0.113.9'});
    expect(clientAddress(headers)).toBeNull();
  });

  it('ignores a token of the wrong length, without leaking that through timing', () => {
    const headers = request({'x-edge-token': 'short', 'x-forwarded-for': '203.0.113.9'});
    expect(clientAddress(headers)).toBeNull();
  });

  it('believes nothing at all when no secret is configured', () => {
    delete process.env.TRUSTED_PROXY_SECRET;
    const headers = request({'x-edge-token': SECRET, 'x-forwarded-for': '203.0.113.9'});
    expect(clientAddress(headers)).toBeNull();
  });
});
