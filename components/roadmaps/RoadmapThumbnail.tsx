'use client';

import {useEffect, useRef, useState} from 'react';
import styles from './RoadmapThumbnail.module.css';

/**
 * A roadmap card's picture: the poster itself, at the view the viewer opens
 * on — fitted to the width, from the top (RoadmapViewer's `fitWidth`).
 *
 * The same sandboxed, cross-origin frame the viewer uses, so a teacher's
 * HTML still never reaches our page. It is drawn at the poster's own width
 * and scaled down to the card, and the card cuts off everything below its
 * opening view. It is a picture only: no pointer, no focus, hidden from
 * screen readers (the card's heading names it).
 */
export function RoadmapThumbnail({src, posterWidth}: {src: string; posterWidth: number}) {
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{width: number; height: number} | null>(null);

  useEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => {
      if (!entry) return;
      setSize({width: entry.contentRect.width, height: entry.contentRect.height});
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const scale = size && posterWidth > 0 ? size.width / posterWidth : 0;

  return (
    <div ref={box} className={styles.box} aria-hidden="true">
      {size && scale > 0 ? (
        <iframe
          className={styles.frame}
          src={src}
          title=""
          tabIndex={-1}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          loading="lazy"
          style={{
            width: posterWidth,
            // Only as tall as the part the card shows.
            height: Math.ceil(size.height / scale),
            transform: `scale(${scale})`,
          }}
        />
      ) : null}
    </div>
  );
}
