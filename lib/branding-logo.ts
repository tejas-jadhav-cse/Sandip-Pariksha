/**
 * The college logo, uploaded from Settings (spec §12.4 "logo upload").
 *
 * Stored privately in object storage under `branding/`, served by
 * `/branding/logo/<version>` (app/branding/logo/[version]/route.ts). The
 * version is the upload time, so the address changes with every new logo and
 * browsers may cache each one for good.
 *
 * Only PNG, JPEG and WebP, checked by their first bytes rather than the name
 * or the browser's claim. SVG is refused on purpose: it is served from our
 * own origin, and an SVG can carry script.
 */

export const LOGO_MAX_BYTES = 1024 * 1024;

export type LogoType = {ext: 'png' | 'jpg' | 'webp'; mime: string};

const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];

function startsWith(bytes: Uint8Array, signature: number[], offset = 0): boolean {
  return signature.every((byte, index) => bytes[offset + index] === byte);
}

/** The image type from its magic bytes, or null when it is not one we take. */
export function sniffLogo(bytes: Uint8Array): LogoType | null {
  if (startsWith(bytes, PNG)) return {ext: 'png', mime: 'image/png'};
  if (startsWith(bytes, JPEG)) return {ext: 'jpg', mime: 'image/jpeg'};
  // RIFF....WEBP
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(bytes, [0x57, 0x45, 0x42, 0x50], 8)
  ) {
    return {ext: 'webp', mime: 'image/webp'};
  }
  return null;
}

export type LogoCheck = {ok: true; type: LogoType} | {ok: false; reason: 'empty' | 'tooBig' | 'type'};

export function checkLogo(bytes: Uint8Array): LogoCheck {
  if (bytes.byteLength === 0) return {ok: false, reason: 'empty'};
  if (bytes.byteLength > LOGO_MAX_BYTES) return {ok: false, reason: 'tooBig'};
  const type = sniffLogo(bytes);
  return type ? {ok: true, type} : {ok: false, reason: 'type'};
}

export function logoKey(version: string, type: LogoType): string {
  return `branding/logo-${version}.${type.ext}`;
}

export function logoPathFor(version: string): string {
  return `/branding/logo/${version}`;
}

export function mimeForLogoKey(key: string): string {
  if (key.endsWith('.png')) return 'image/png';
  if (key.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}
