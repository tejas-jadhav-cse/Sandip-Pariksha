import {Text} from '@astryxdesign/core/Text';
import {APP_ORIGIN} from '@landing/lib/config';

/**
 * Logo and name, from the branding (D-167). The logo is the LMS's own (its
 * generated monogram when none is set), served by the LMS.
 */
export function BrandLockup({appName, logoSrc}: {appName: string; logoSrc: string}) {
  const src = logoSrc.startsWith('/') ? `${APP_ORIGIN}${logoSrc}` : logoSrc;
  return (
    <span className="lp-brand">
      {/* A plain <img>: the logo may be an https URL; it is a few kilobytes. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="" width={32} height={32} className="lp-brand-logo" />
      <Text weight="semibold">{appName}</Text>
    </span>
  );
}
