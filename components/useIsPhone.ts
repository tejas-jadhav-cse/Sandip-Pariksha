'use client';

import {createContext, createElement, useContext, useSyncExternalStore} from 'react';

/**
 * Is this a phone-width viewport (spec §5.4's 768px breakpoint)?
 *
 * `useSyncExternalStore` rather than an effect, because the server has to
 * answer too. Its answer comes from the request (`lib/device.ts`, read by the
 * role layouts and passed down through `DeviceProvider`): a phone's server
 * render and first paint are already the phone layout, instead of the desktop
 * layout jumping to the phone one after hydration. After hydration the media
 * query is the truth, so a desktop browser narrowed to phone width still gets
 * the phone layout.
 *
 * Only for layouts that genuinely cannot be one tree — the concept panel is
 * tabs on a phone and stacked sections on a desktop. Anything that is only a
 * matter of size or arrangement stays a media query in CSS.
 */
export const PHONE_QUERY = '(max-width: 767px)';

const DeviceContext = createContext(false);

/** Gives `useIsPhone` the request's guess for the server render. */
export function DeviceProvider({isPhone, children}: {isPhone: boolean; children: React.ReactNode}) {
  return createElement(DeviceContext.Provider, {value: isPhone}, children);
}

function subscribe(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const list = window.matchMedia(PHONE_QUERY);
  list.addEventListener('change', onChange);
  return () => list.removeEventListener('change', onChange);
}

export function useIsPhone(): boolean {
  const guess = useContext(DeviceContext);
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(PHONE_QUERY).matches,
    () => guess,
  );
}
