'use client';

import {useEffect, useRef, useState} from 'react';
import {useTranslations} from 'next-intl';
import {Icon} from '@astryxdesign/core/Icon';
import {VStack} from '@astryxdesign/core/Stack';
import {Text} from '@astryxdesign/core/Text';
import {Map as MapIcon} from 'lucide-react';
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
 *
 * Until there is something to show it is a placeholder, not a blank box: a
 * map icon while the frame loads, and "Preview not ready yet" when the
 * roadmap has not been measured — the render worker has not got to it.
 */
export function RoadmapThumbnail({src, posterWidth}: {src: string; posterWidth: number}) {
  const t = useTranslations('roadmap');
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState<{width: number; height: number} | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);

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

  const isMeasured = posterWidth > 0;
  const scale = size && isMeasured ? size.width / posterWidth : 0;

  return (
    <div ref={box} className={styles.box} aria-hidden="true">
      {isLoaded ? null : (
        <VStack
          gap={2}
          hAlign="center"
          vAlign="center"
          height="100%"
          className={styles.placeholder}
        >
          <Icon icon={MapIcon} color="secondary" size="lg" />
          {isMeasured ? null : (
            <Text type="supporting" color="secondary">
              {t('previewNotReady')}
            </Text>
          )}
        </VStack>
      )}
      {size && scale > 0 ? (
        <iframe
          className={styles.frame}
          data-loaded={isLoaded ? 'true' : undefined}
          src={src}
          title=""
          tabIndex={-1}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          loading="lazy"
          onLoad={() => setIsLoaded(true)}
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
