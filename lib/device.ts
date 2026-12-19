import {headers} from 'next/headers';

/**
 * Is this request from a phone? Read once per request in the role layouts and
 * handed to the client as the first answer of `useIsPhone`, so a phone's very
 * first paint is already the phone layout instead of the desktop one jumping
 * to it after hydration.
 *
 * Client hints first (`Sec-CH-UA-Mobile`, sent by Chromium browsers), then the
 * user agent. Tablets are not phones: they get the desktop layout, as the
 * 768px breakpoint gives them. The browser's media query stays the source of
 * truth after hydration — this is only the opening guess.
 */
export async function isPhoneRequest(): Promise<boolean> {
  const list = await headers();
  const hint = list.get('sec-ch-ua-mobile');
  if (hint === '?1') return true;
  if (hint === '?0') return false;
  const agent = list.get('user-agent') ?? '';
  return /iPhone|iPod|Android.+Mobile|Mobile.+Firefox|Windows Phone|Opera Mini/i.test(agent);
}
