'use client';

import {forwardRef, type AnchorHTMLAttributes} from 'react';
import NextLink from 'next/link';
import {LinkProvider} from '@astryxdesign/core/Link';
import {LinkPendingReporter} from './NavProgress';

/**
 * Every Astryx link — `ClickableCard href`, `Button href`, `SideNavItem
 * href`, `Link` — navigates client-side through Next's `Link` (D-137),
 * the way the Astryx templates expect a framework app to wire them.
 *
 * Two kinds of address stay plain anchors:
 * - `/api/…`: slips, exports and templates are file downloads from route
 *   handlers. Next's `Link` would prefetch them and try to render them as a
 *   page before falling back.
 * - anything with a scheme (`https:`, `mailto:`) or a `#` fragment, which
 *   Next has nothing to route.
 *
 * A page link also tells the page-loading bar when its navigation is pending
 * (NavProgress.tsx). Use `AppLink` for any hand-built link to a page so the
 * bar covers it too.
 */
export const AppLink = forwardRef<HTMLAnchorElement, AnchorHTMLAttributes<HTMLAnchorElement>>(
  function AppLink({href, children, ...props}, ref) {
    const isPage =
      typeof href === 'string' &&
      href.startsWith('/') &&
      !href.startsWith('//') &&
      !href.startsWith('/api/') &&
      props.download === undefined;
    if (!isPage)
      return (
        <a ref={ref} href={href} {...props}>
          {children}
        </a>
      );
    return (
      <NextLink ref={ref} href={href} {...props}>
        {children}
        <LinkPendingReporter />
      </NextLink>
    );
  },
);

export function AppLinkProvider({children}: {children: React.ReactNode}) {
  return <LinkProvider component={AppLink}>{children}</LinkProvider>;
}
