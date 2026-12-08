import {describe, expect, it} from 'vitest';
import {inAnyNetwork, matchesCidr, parseIp} from '../../lib/net/cidr';

/**
 * Address and range matching behind the trusted-networks setting.
 *
 * This decides who skips the per-address sign-in limit, so the tests care as
 * much about what must NOT match as about what must.
 */

describe('parseIp', () => {
  it('reads IPv4', () => {
    expect(parseIp('0.0.0.0')?.value).toBe(0n);
    expect(parseIp('255.255.255.255')?.value).toBe(0xffffffffn);
    expect(parseIp('10.0.0.5')?.value).toBe(0x0a000005n);
    expect(parseIp('10.0.0.5')?.bits).toBe(32);
  });

  it('reads IPv6, compressed or not', () => {
    expect(parseIp('::')?.value).toBe(0n);
    expect(parseIp('::1')?.value).toBe(1n);
    expect(parseIp('2001:db8::1')?.bits).toBe(128);
    expect(parseIp('2001:0db8:0000:0000:0000:0000:0000:0001')?.value).toBe(
      parseIp('2001:db8::1')?.value,
    );
  });

  it('reads the IPv4-mapped form a dual-stack listener reports', () => {
    expect(parseIp('::ffff:10.0.0.5')?.bits).toBe(128);
    expect(parseIp('::ffff:10.0.0.5')?.value).toBe(0xffff0a000005n);
  });

  it('ignores a zone id and URL brackets', () => {
    expect(parseIp('[::1]')?.value).toBe(1n);
    expect(parseIp('fe80::1%eth0')?.bits).toBe(128);
  });

  it('refuses leading zeros, which different parsers read differently', () => {
    expect(parseIp('010.0.0.1')).toBeNull();
  });

  it('refuses anything malformed', () => {
    for (const bad of [
      '',
      '   ',
      '10.0.0',
      '10.0.0.256',
      '10.0.0.1.1',
      'ten.zero.zero.one',
      '2001:db8::1::2',
      '2001:db8:0:0:0:0:0:0:1',
      'gggg::1',
      '-1.0.0.1',
    ]) {
      expect(parseIp(bad), bad).toBeNull();
    }
  });
});

describe('matchesCidr', () => {
  it('matches inside an IPv4 range and not outside it', () => {
    expect(matchesCidr('10.1.2.3', '10.0.0.0/8')).toBe(true);
    expect(matchesCidr('10.255.255.255', '10.0.0.0/8')).toBe(true);
    expect(matchesCidr('11.0.0.1', '10.0.0.0/8')).toBe(false);
    expect(matchesCidr('192.168.1.5', '192.168.1.0/24')).toBe(true);
    expect(matchesCidr('192.168.2.5', '192.168.1.0/24')).toBe(false);
  });

  it('gets the awkward prefix lengths right', () => {
    // /12 covers 172.16 through 172.31 and stops there.
    expect(matchesCidr('172.16.0.1', '172.16.0.0/12')).toBe(true);
    expect(matchesCidr('172.31.255.254', '172.16.0.0/12')).toBe(true);
    expect(matchesCidr('172.32.0.1', '172.16.0.0/12')).toBe(false);
    expect(matchesCidr('172.15.255.255', '172.16.0.0/12')).toBe(false);

    // /31 is two addresses.
    expect(matchesCidr('203.0.113.4', '203.0.113.4/31')).toBe(true);
    expect(matchesCidr('203.0.113.5', '203.0.113.4/31')).toBe(true);
    expect(matchesCidr('203.0.113.6', '203.0.113.4/31')).toBe(false);
  });

  it('treats a bare address as one address', () => {
    expect(matchesCidr('203.0.113.7', '203.0.113.7')).toBe(true);
    expect(matchesCidr('203.0.113.8', '203.0.113.7')).toBe(false);
    expect(matchesCidr('::1', '::1')).toBe(true);
  });

  it('matches IPv6 ranges', () => {
    expect(matchesCidr('2001:db8::5', '2001:db8::/32')).toBe(true);
    expect(matchesCidr('2001:db9::5', '2001:db8::/32')).toBe(false);
    expect(matchesCidr('::1', '::/0')).toBe(true);
  });

  it('matches an IPv4-mapped address against an IPv4 range', () => {
    // This is the form the college lab arrives as on a dual-stack listener.
    expect(matchesCidr('::ffff:10.0.0.5', '10.0.0.0/8')).toBe(true);
    expect(matchesCidr('::ffff:11.0.0.5', '10.0.0.0/8')).toBe(false);
    expect(matchesCidr('::ffff:10.0.0.5', '::ffff:0:0/96')).toBe(true);
  });

  it('never mixes the two families up', () => {
    expect(matchesCidr('10.0.0.5', '::/0')).toBe(false);
    expect(matchesCidr('2001:db8::1', '0.0.0.0/0')).toBe(false);
  });

  it('refuses a malformed range rather than matching it', () => {
    for (const bad of ['', '/8', '10.0.0.0/', '10.0.0.0/33', '10.0.0.0/8/8', 'not-a-range']) {
      expect(matchesCidr('10.0.0.1', bad), bad).toBe(false);
    }
    // A prefix wider than the family allows must not silently become /128.
    expect(matchesCidr('2001:db8::1', '2001:db8::/129')).toBe(false);
  });
});

describe('inAnyNetwork', () => {
  const networks = ['10.0.0.0/8', '203.0.113.0/24', '2001:db8::/32'];

  it('is true for any one of the ranges', () => {
    expect(inAnyNetwork('10.4.5.6', networks)).toBe(true);
    expect(inAnyNetwork('203.0.113.9', networks)).toBe(true);
    expect(inAnyNetwork('2001:db8::9', networks)).toBe(true);
  });

  it('is false for an address outside all of them', () => {
    expect(inAnyNetwork('8.8.8.8', networks)).toBe(false);
  });

  it('trusts nothing when the list is empty — the default', () => {
    expect(inAnyNetwork('10.0.0.1', [])).toBe(false);
  });

  it('is false when there is no address to check', () => {
    expect(inAnyNetwork(null, networks)).toBe(false);
    expect(inAnyNetwork(undefined, networks)).toBe(false);
    expect(inAnyNetwork('', networks)).toBe(false);
  });

  it('skips blank and malformed entries instead of failing the whole list', () => {
    expect(inAnyNetwork('10.0.0.1', ['', '  ', 'rubbish', '10.0.0.0/8'])).toBe(true);
    expect(inAnyNetwork('8.8.8.8', ['', 'rubbish'])).toBe(false);
  });

  it('tolerates spaces around an entry, as a pasted list has', () => {
    expect(inAnyNetwork('10.0.0.1', [' 10.0.0.0/8 '])).toBe(true);
  });
});
