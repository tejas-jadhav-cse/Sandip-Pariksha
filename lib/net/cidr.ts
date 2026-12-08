/**
 * IP address and CIDR matching, for the trusted-networks setting (spec §16).
 *
 * Hand-written rather than pulled from a package because the whole job is
 * "does this address fall inside one of these ranges", it has to be exactly
 * right, and a parser that disagrees with the one an admin had in mind is a
 * silent hole in a rate limit. Everything here is pure and total: a malformed
 * address or range never throws and never matches.
 *
 * IPv4 and IPv6 are both supported, including the IPv4-mapped form
 * (`::ffff:10.0.0.5`) that a dual-stack listener reports for an IPv4 client —
 * that address matches an IPv4 range as well as an IPv6 one.
 */

export interface IpAddress {
  /** 32 for IPv4, 128 for IPv6. */
  bits: 32 | 128;
  value: bigint;
}

const V4_GROUP = /^(0|[1-9]\d{0,2})$/;
const V6_GROUP = /^[0-9a-fA-F]{1,4}$/;
const PREFIX = /^\d{1,3}$/;

/** Parses an address. Returns null for anything it does not fully understand. */
export function parseIp(input: string): IpAddress | null {
  const text = input.trim();
  if (text === '') return null;

  // `[::1]` from a URL, `fe80::1%eth0` from a link-local interface.
  const bare = text.replace(/^\[/, '').replace(/\]$/, '').split('%')[0] ?? '';
  return bare.includes(':') ? parseIpv6(bare) : parseIpv4(bare);
}

function parseIpv4(text: string): IpAddress | null {
  const parts = text.split('.');
  if (parts.length !== 4) return null;

  let value = 0n;
  for (const part of parts) {
    // Leading zeros are refused on purpose: "010.0.0.1" means different
    // things to different parsers, and an admin's range must mean one thing.
    if (!V4_GROUP.test(part)) return null;
    const octet = Number(part);
    if (octet > 255) return null;
    value = (value << 8n) | BigInt(octet);
  }
  return {bits: 32, value};
}

function parseIpv6(text: string): IpAddress | null {
  let body = text;

  // A trailing IPv4 part (`::ffff:192.168.0.1`) becomes two hex groups.
  const tail = /(\d{1,3}(?:\.\d{1,3}){3})$/.exec(body);
  if (tail) {
    const v4 = parseIpv4(tail[1] ?? '');
    if (!v4) return null;
    const high = (v4.value >> 16n) & 0xffffn;
    const low = v4.value & 0xffffn;
    body = `${body.slice(0, tail.index)}${high.toString(16)}:${low.toString(16)}`;
  }

  const halves = body.split('::');
  if (halves.length > 2) return null;

  const split = (part: string): string[] => (part === '' ? [] : part.split(':'));
  const head = split(halves[0] ?? '');
  const rest = halves.length === 2 ? split(halves[1] ?? '') : [];

  let groups: string[];
  if (halves.length === 2) {
    const fill = 8 - head.length - rest.length;
    if (fill < 0) return null;
    groups = [...head, ...Array<string>(fill).fill('0'), ...rest];
  } else {
    groups = head;
  }
  if (groups.length !== 8) return null;

  let value = 0n;
  for (const group of groups) {
    if (!V6_GROUP.test(group)) return null;
    value = (value << 16n) | BigInt(parseInt(group, 16));
  }
  return {bits: 128, value};
}

/** `::ffff:a.b.c.d` read as the IPv4 address it carries, else unchanged. */
function asIpv4IfMapped(address: IpAddress): IpAddress | null {
  if (address.bits !== 128) return null;
  if (address.value >> 32n !== 0xffffn) return null;
  return {bits: 32, value: address.value & 0xffffffffn};
}

/**
 * Does `ip` fall inside `cidr`?
 *
 * `cidr` may be a range (`10.0.0.0/8`) or a single address, which is treated
 * as a full-length prefix. An IPv4-mapped IPv6 address is tried both as itself
 * and as its IPv4 form, so `::ffff:10.0.0.5` matches `10.0.0.0/8`.
 */
export function matchesCidr(ip: string, cidr: string): boolean {
  const address = parseIp(ip);
  if (!address) return false;

  const candidates: IpAddress[] = [address];
  const mapped = asIpv4IfMapped(address);
  if (mapped) candidates.push(mapped);

  return candidates.some((candidate) => covers(candidate, cidr));
}

function covers(address: IpAddress, range: string): boolean {
  const cidr = range.trim();
  const slash = cidr.lastIndexOf('/');
  const network = parseIp(slash === -1 ? cidr : cidr.slice(0, slash));
  if (!network || network.bits !== address.bits) return false;

  let prefix: number = network.bits;
  if (slash !== -1) {
    const text = cidr.slice(slash + 1);
    if (!PREFIX.test(text)) return false;
    prefix = Number(text);
    if (prefix > network.bits) return false;
  }

  const shift = BigInt(network.bits - prefix);
  return address.value >> shift === network.value >> shift;
}

/** True when the address falls inside any of the ranges. Empty list: false. */
export function inAnyNetwork(ip: string | null | undefined, networks: readonly string[]): boolean {
  if (!ip) return false;
  return networks.some(
    (network) => typeof network === 'string' && network.trim() !== '' && matchesCidr(ip, network),
  );
}
