import {ScreenGlare} from '@landing/components/ScreenGlare';

/**
 * A real screen of the app (D-167), in a laptop or a browser window drawn
 * with Neutral tokens. Light and dark files follow the device's theme
 * (`pnpm landing:screenshots` makes both). Width and height are fixed so the
 * page never shifts while it loads.
 */
export const SHOT_WIDTH = 1280;
export const SHOT_HEIGHT = 800;
/** Phones get the half-size file (the script writes both). */
export const SHOT_SMALL_WIDTH = 640;
const SIZES = '(min-width: 1280px) 600px, (min-width: 768px) 720px, 100vw';

export function Screenshot({
  name,
  alt,
  frame,
  isPriority = false,
}: {
  name: string;
  alt: string;
  frame: 'laptop' | 'window';
  isPriority?: boolean;
}) {
  const base = `/lp/shots/${name}`;
  const set = (scheme: 'light' | 'dark', ext: 'avif' | 'webp') =>
    `${base}-${scheme}-${SHOT_SMALL_WIDTH}.${ext} ${SHOT_SMALL_WIDTH}w, ${base}-${scheme}.${ext} ${SHOT_WIDTH}w`;
  const picture = (
    <picture>
      <source
        srcSet={set('dark', 'avif')}
        sizes={SIZES}
        type="image/avif"
        media="(prefers-color-scheme: dark)"
      />
      <source
        srcSet={set('dark', 'webp')}
        sizes={SIZES}
        type="image/webp"
        media="(prefers-color-scheme: dark)"
      />
      <source srcSet={set('light', 'avif')} sizes={SIZES} type="image/avif" />
      <img
        src={`${base}-light.webp`}
        srcSet={set('light', 'webp')}
        sizes={SIZES}
        alt={alt}
        width={SHOT_WIDTH}
        height={SHOT_HEIGHT}
        className="lp-shot-img"
        loading={isPriority ? 'eager' : 'lazy'}
        fetchPriority={isPriority ? 'high' : 'auto'}
        decoding={isPriority ? 'sync' : 'async'}
      />
    </picture>
  );

  if (frame === 'window') {
    return (
      <figure className="lp-window">
        <span className="lp-window-bar" aria-hidden="true">
          <span className="lp-window-dot" />
          <span className="lp-window-dot" />
          <span className="lp-window-dot" />
        </span>
        <ScreenGlare radius="0">{picture}</ScreenGlare>
      </figure>
    );
  }

  return (
    <figure className="lp-laptop">
      <span className="lp-laptop-screen">
        <ScreenGlare radius="var(--radius-inner)">{picture}</ScreenGlare>
      </span>
      <span className="lp-laptop-base" aria-hidden="true" />
    </figure>
  );
}
