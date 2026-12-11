'use client';

import {useCallback, useEffect, useRef} from 'react';
import type OpenSeadragonNS from 'openseadragon';
import styles from './StudentRoadmap.module.css';

/**
 * The poster itself, deep-zoomable, with a hotspot over each card
 * (M10A §7.1, §7.3).
 *
 * OpenSeadragon over the DZI pyramid the ingest job cut. The poster is close
 * to sixteen thousand pixels tall, so there is no version of this that serves
 * one image: the browser only ever fetches the few hundred tiles it can
 * actually show.
 *
 * Loaded on demand rather than imported at the top, because it is a
 * three-hundred-kilobyte library and a student who only wants the outline
 * should never pay for it.
 *
 * The hotspots are real `<button>`s rather than painted rectangles, so the
 * poster can be worked through with a keyboard — which a picture cannot.
 */

export interface ViewerBox {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ViewerOverlay {
  key: string;
  box: ViewerBox;
  /** Classes from the stylesheet; recomputed when a status changes. */
  className: string;
  /** "✓" or "◐" — colour is never the only signal (§12). */
  mark: string;
  label: string;
}

export interface PosterViewerProps {
  documentId: string;
  /** What the viewer is showing, for anyone who cannot see it. */
  label: string;
  /** The document's own coordinate space, which the boxes are in. */
  space?: {width: number; height: number};
  overlays?: readonly ViewerOverlay[];
  onOverlayClick?: (key: string) => void;
  /** Changing `nonce` flies the viewer to `box`. */
  focus?: {box: ViewerBox; nonce: number} | null;
  /** Called once the first tiles have arrived, for the first-paint check. */
  onReady?: () => void;
}

export function PosterViewer({
  documentId,
  label,
  space,
  overlays,
  onOverlayClick,
  focus,
  onReady,
}: PosterViewerProps) {
  const host = useRef<HTMLDivElement>(null);
  const viewer = useRef<OpenSeadragonNS.Viewer | null>(null);
  const library = useRef<typeof OpenSeadragonNS | null>(null);
  const elements = useRef(new Map<string, HTMLButtonElement>());
  const opened = useRef(false);

  // Latest callbacks without tearing the viewer down to pick them up.
  const ready = useRef(onReady);
  ready.current = onReady;
  const click = useRef(onOverlayClick);
  click.current = onOverlayClick;

  useEffect(() => {
    let cancelled = false;
    opened.current = false;

    void import('openseadragon').then(({default: OpenSeadragon}) => {
      if (cancelled || !host.current) return;
      library.current = OpenSeadragon;

      const instance = OpenSeadragon({
        element: host.current,
        tileSources: `/api/roadmaps/${documentId}/tiles/poster.dzi`,
        // Our own buttons sit outside the canvas, so OSD's sprite sheet is
        // never fetched.
        showNavigationControl: false,
        showNavigator: true,
        navigatorAutoFade: false,
        // The posters are tall and thin; a navigator sized by width would be
        // most of the screen, so it is pinned by height and the width follows.
        navigatorHeight: '200px',
        navigatorPosition: 'TOP_RIGHT',
        // Set as CSS values rather than hex so the navigator follows the
        // theme like everything else.
        navigatorBackground: 'var(--color-background-card)',
        navigatorBorderColor: 'var(--color-border-emphasized)',
        navigatorDisplayRegionColor: 'var(--color-accent)',
        // The posters are ten times taller than they are wide. Fitting all of
        // one into the frame makes a thread nobody can read, so home is "as
        // wide as the frame, starting at the top" — which is how you read a
        // poster anyway.
        homeFillsViewer: true,
        // Clicking is for hotspots, never for zoom.
        gestureSettingsMouse: {clickToZoom: false, dblClickToZoom: true},
        gestureSettingsTouch: {clickToZoom: false, dblClickToZoom: true},
        maxZoomPixelRatio: 2,
        minZoomImageRatio: 0.6,
        visibilityRatio: 0.5,
        constrainDuringPan: true,
        animationTime: prefersReducedMotion() ? 0 : 0.8,
        springStiffness: 8,
      });

      viewer.current = instance;
      instance.addOnceHandler('open', () => {
        opened.current = true;
        draw.current();
      });
      // `tile-loaded`, not `tile-drawn`: the WebGL drawer OSD picks by
      // default never raises `tile-drawn`, and asking for it only logs an
      // error.
      instance.addOnceHandler('tile-loaded', () => ready.current?.());
    });

    const placed = elements.current;
    return () => {
      cancelled = true;
      placed.clear();
      viewer.current?.destroy();
      viewer.current = null;
      opened.current = false;
    };
  }, [documentId]);

  /** Places or restyles the hotspots. */
  const drawOverlays = useCallback((): void => {
    const instance = viewer.current;
    const OpenSeadragon = library.current;
    if (!instance || !OpenSeadragon || !opened.current || !space || !overlays) return;

    const tiled = instance.world.getItemAt(0);
    if (!tiled) return;
    const scale = tiled.getContentSize().x / space.width;

    const wanted = new Set(overlays.map((overlay) => overlay.key));
    for (const [key, element] of elements.current) {
      if (wanted.has(key)) continue;
      instance.removeOverlay(element);
      elements.current.delete(key);
    }

    for (const overlay of overlays) {
      let element = elements.current.get(overlay.key);
      const rect = instance.viewport.imageToViewportRectangle(
        new OpenSeadragon.Rect(
          overlay.box.x * scale,
          overlay.box.y * scale,
          overlay.box.w * scale,
          overlay.box.h * scale,
        ),
      );

      if (!element) {
        element = document.createElement('button');
        element.type = 'button';
        element.addEventListener('click', () => click.current?.(overlay.key));
        elements.current.set(overlay.key, element);
        instance.addOverlay({element, location: rect});
      } else {
        instance.updateOverlay(element, rect);
      }

      element.className = overlay.className;
      element.textContent = overlay.mark;
      element.setAttribute('aria-label', overlay.label);
    }
  }, [overlays, space]);

  // The viewer's own "open" handler fires before React has run this effect,
  // so it reaches the latest version through a ref rather than closing over
  // whichever one existed when the viewer was built.
  const draw = useRef(drawOverlays);
  draw.current = drawOverlays;

  useEffect(() => {
    drawOverlays();
  }, [drawOverlays]);

  useEffect(() => {
    const instance = viewer.current;
    const OpenSeadragon = library.current;
    if (!focus || !instance || !OpenSeadragon || !opened.current || !space) return;

    const tiled = instance.world.getItemAt(0);
    if (!tiled) return;
    const scale = tiled.getContentSize().x / space.width;

    // Padded, so the card lands with some of the poster around it rather
    // than filling the frame edge to edge.
    const pad = 24;
    instance.viewport.fitBounds(
      instance.viewport.imageToViewportRectangle(
        new OpenSeadragon.Rect(
          Math.max(0, (focus.box.x - pad) * scale),
          Math.max(0, (focus.box.y - pad) * scale),
          (focus.box.w + pad * 2) * scale,
          (focus.box.h + pad * 2) * scale,
        ),
      ),
      prefersReducedMotion(),
    );
  }, [focus, space]);

  return <div ref={host} className={styles.viewer} role="img" aria-label={label} />;
}

/** No fly animations for anyone who has asked for none (§12). */
function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
