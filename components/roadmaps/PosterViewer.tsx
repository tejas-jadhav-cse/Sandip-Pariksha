'use client';

import {useEffect, useRef} from 'react';
import type OpenSeadragonNS from 'openseadragon';
import styles from './StudentRoadmap.module.css';

/**
 * The poster itself, deep-zoomable (M10A §7.1, §7.3).
 *
 * OpenSeadragon over the DZI pyramid the ingest job cut. The poster is close
 * to sixteen thousand pixels tall, so there is no version of this that serves
 * one image: the browser only ever fetches the few hundred tiles it can
 * actually show.
 *
 * Loaded on demand rather than imported at the top, because it is a
 * three-hundred-kilobyte library and most students open the map, not the
 * poster.
 */

export interface PosterViewerProps {
  documentId: string;
  /** What the viewer is showing, for anyone who cannot see it. */
  label: string;
  /** Called once the first tiles are on screen, for the first-paint check. */
  onReady?: () => void;
}

export function PosterViewer({documentId, label, onReady}: PosterViewerProps) {
  const host = useRef<HTMLDivElement>(null);
  const ready = useRef(onReady);
  ready.current = onReady;

  useEffect(() => {
    let viewer: OpenSeadragonNS.Viewer | null = null;
    let cancelled = false;

    void import('openseadragon').then(({default: OpenSeadragon}) => {
      if (cancelled || !host.current) return;

      viewer = OpenSeadragon({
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
        // Clicking is for hotspots (R6), never for zoom.
        gestureSettingsMouse: {clickToZoom: false, dblClickToZoom: true},
        maxZoomPixelRatio: 2,
        minZoomImageRatio: 0.6,
        visibilityRatio: 0.8,
        constrainDuringPan: true,
        animationTime: prefersReducedMotion() ? 0 : 0.8,
        springStiffness: 8,
      });

      // `tile-loaded`, not `tile-drawn`: the WebGL drawer OSD picks by default
      // never raises `tile-drawn`, and asking for it only logs an error.
      viewer.addOnceHandler('tile-loaded', () => ready.current?.());
    });

    return () => {
      cancelled = true;
      viewer?.destroy();
    };
  }, [documentId]);

  return <div ref={host} className={styles.viewer} role="img" aria-label={label} />;
}

/** No fly animations for anyone who has asked for none (§12). */
function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
