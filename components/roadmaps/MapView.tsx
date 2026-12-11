'use client';

import {useCallback, useEffect, useRef, useState} from 'react';
import {useTranslations} from 'next-intl';
import {Button} from '@astryxdesign/core/Button';
import styles from './StudentRoadmap.module.css';
import type {MapEdgeView, MapNodeView, NodeStatusCode} from './types';

/**
 * The complete map, drawn natively (M10A §7.1).
 *
 * Not the poster image. Every node is a real `<button>`, so the map is
 * reachable by keyboard, announced by a screen reader and ticked off without
 * a mouse — none of which a picture can be. The poster is still one click
 * away on the "Original poster" tab for anyone who wants the artwork.
 *
 * Five or six hundred buttons is well inside what a browser draws happily, so
 * there is no virtualisation here: the whole tree stays in the DOM and
 * Ctrl+F finds any topic on it.
 */

const MIN_SCALE = 0.3;
const MAX_SCALE = 2.5;

export const STATUS_MARK: Record<NodeStatusCode, string> = {
  DONE: '✓',
  LEARNING: '◐',
  SKIPPED: '–',
};

export interface MapViewProps {
  nodes: readonly MapNodeView[];
  edges: readonly MapEdgeView[];
  width: number;
  height: number;
  spineX: number;
  statuses: Record<string, NodeStatusCode>;
  selected: string | null;
  onSelect: (key: string) => void;
}

export function MapView({
  nodes,
  edges,
  width,
  height,
  spineX,
  statuses,
  selected,
  onSelect,
}: MapViewProps) {
  const t = useTranslations('roadmap');
  const frame = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({x: 0, y: 0, scale: 1});
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{pointerId: number; x: number; y: number} | null>(null);
  const fitted = useRef(false);

  /**
   * Fits the width and starts at the top.
   *
   * Not the whole map: six chapters of four hundred topics is twelve thousand
   * pixels tall, and fitting all of it means a wall of unreadable specks. A
   * student opens this to read chapter one, so chapter one is what they get,
   * at a size they can read.
   */
  const fit = useCallback(() => {
    const box = frame.current?.getBoundingClientRect();
    if (!box) return;
    const scale = clamp((box.width - 32) / width, MIN_SCALE, MAX_SCALE);
    setView({x: (box.width - width * scale) / 2, y: 16, scale});
  }, [width]);

  // Fit once on first paint. After that the view is the student's: a resize
  // must not throw away where they had panned to.
  useEffect(() => {
    if (fitted.current) return;
    fitted.current = true;
    fit();
  }, [fit]);

  const zoomBy = (factor: number, originX?: number, originY?: number) => {
    const box = frame.current?.getBoundingClientRect();
    if (!box) return;
    const cx = originX ?? box.width / 2;
    const cy = originY ?? box.height / 2;

    setView((current) => {
      const scale = clamp(current.scale * factor, MIN_SCALE, MAX_SCALE);
      const ratio = scale / current.scale;
      return {scale, x: cx - (cx - current.x) * ratio, y: cy - (cy - current.y) * ratio};
    });
  };

  /** Brings a node into view without changing the zoom the student chose. */
  const centreOn = useCallback(
    (key: string) => {
      const node = nodes.find((candidate) => candidate.key === key);
      const box = frame.current?.getBoundingClientRect();
      if (!node || !box) return;

      setView((current) => {
        const left = node.x * current.scale + current.x;
        const top = node.y * current.scale + current.y;
        const inside =
          left > 16 &&
          top > 16 &&
          left + node.w * current.scale < box.width - 16 &&
          top + node.h * current.scale < box.height - 16;
        if (inside) return current;

        return {
          ...current,
          x: box.width / 2 - (node.x + node.w / 2) * current.scale,
          y: box.height / 2 - (node.y + node.h / 2) * current.scale,
        };
      });
    },
    [nodes],
  );

  useEffect(() => {
    if (selected) centreOn(selected);
  }, [selected, centreOn]);

  return (
    <div
      ref={frame}
      className={styles.mapFrame}
      data-dragging={dragging ? 'true' : 'false'}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        if ((event.target as HTMLElement).closest('button')) return;
        drag.current = {pointerId: event.pointerId, x: event.clientX, y: event.clientY};
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(true);
      }}
      onPointerMove={(event) => {
        const start = drag.current;
        if (!start || start.pointerId !== event.pointerId) return;
        const dx = event.clientX - start.x;
        const dy = event.clientY - start.y;
        drag.current = {...start, x: event.clientX, y: event.clientY};
        setView((current) => ({...current, x: current.x + dx, y: current.y + dy}));
      }}
      onPointerUp={() => {
        drag.current = null;
        setDragging(false);
      }}
      onPointerCancel={() => {
        drag.current = null;
        setDragging(false);
      }}
      onWheel={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        zoomBy(
          event.deltaY < 0 ? 1.12 : 1 / 1.12,
          event.clientX - box.left,
          event.clientY - box.top,
        );
      }}
    >
      <div
        className={styles.mapCanvas}
        style={{
          width,
          height,
          transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})`,
        }}
      >
        <span className={styles.spine} style={{left: spineX - 2, height}} aria-hidden="true" />

        <svg className={styles.edges} width={width} height={height} aria-hidden="true">
          {edges.map((edge) => (
            <path key={`${edge.from}>${edge.to}`} className={styles.edge} d={edge.path} />
          ))}
        </svg>

        {nodes.map((node) => {
          const status = statuses[node.key];
          return (
            <button
              key={node.key}
              type="button"
              id={`map-${cssId(node.key)}`}
              className={[
                styles.node,
                styles[`level${node.level}`],
                status ? styles[`status${status}`] : '',
                selected === node.key ? styles.selected : '',
              ]
                .filter(Boolean)
                .join(' ')}
              style={{left: node.x, top: node.y, width: node.w, minHeight: node.h}}
              aria-label={`${node.label}, ${t(`status.${status ?? 'NONE'}`)}`}
              aria-pressed={selected === node.key}
              onClick={() => onSelect(node.key)}
            >
              {status ? (
                <span className={styles.mark} aria-hidden="true">
                  {STATUS_MARK[status]}
                </span>
              ) : null}
              {node.lines.map((line, index) => (
                <span key={`${node.key}-${index}`}>{line}</span>
              ))}
            </button>
          );
        })}
      </div>

      <div className={styles.mapControls}>
        <Button size="sm" variant="secondary" label="−" onClick={() => zoomBy(1 / 1.25)} />
        <Button size="sm" variant="secondary" label="+" onClick={() => zoomBy(1.25)} />
        <Button size="sm" variant="secondary" label={t('fit')} onClick={fit} />
      </div>

      <span className={styles.hint}>{t('shortcuts')}</span>
    </div>
  );
}

/** A key is a slug path; a DOM id may not hold the slashes. */
export function cssId(key: string): string {
  return key.replace(/[^a-zA-Z0-9-]/g, '_');
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}
