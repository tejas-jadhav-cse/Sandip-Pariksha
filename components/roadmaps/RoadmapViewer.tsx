'use client';

import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {Download, Maximize, Minus, Plus, Printer} from 'lucide-react';
import {SegmentedControl, SegmentedControlItem} from '@astryxdesign/core/SegmentedControl';
import {Text} from '@astryxdesign/core/Text';
import {TextInput} from '@astryxdesign/core/TextInput';
import {useTranslations} from 'next-intl';
import type {OutlineItem, SearchLine} from '@/lib/roadmaps/outline';
import styles from './RoadmapViewer.module.css';

/**
 * The whiteboard (M10A §5).
 *
 * The poster is the roadmap the teacher made, shown as it was made: the
 * uploaded HTML, at its own size, in a sandboxed frame from another origin
 * (§6). Nothing here redraws it, re-lays it out or restyles it (R-2), and
 * nothing is recorded about what a student opens or reads.
 *
 * Pan and zoom happen on the **frame element**, not inside it. The frame is
 * cross-origin and sandboxed, so its scroll position is not ours to set —
 * which turns out to be the simpler design anyway: the frame is sized to the
 * poster's full width and height and the whole thing is moved with a CSS
 * transform, so panning costs one style change and never a reflow.
 *
 * A transparent sheet sits over the frame to catch drags. Without it the
 * frame swallows every pointer event and the poster cannot be moved at all.
 */

export interface ViewerRoadmap {
  id: string;
  title: string;
  width: number;
  height: number;
  frameUrl: string;
  outline: OutlineItem[];
  searchText: SearchLine[];
}

interface Props {
  roadmap: ViewerRoadmap;
  /**
   * Where to open looking, from a search result's link.
   *
   * A student who searched from Home and picked a hit expects to arrive at
   * it, not at the top of a poster with a search box to type into again.
   */
  lookAt?: {x: number; y: number; w: number; h: number} | null;
}

interface Camera {
  /** Where the poster's top-left sits in the viewport, in screen pixels. */
  x: number;
  y: number;
  zoom: number;
}

const MIN_ZOOM = 0.1;
const MAX_ZOOM = 4;

/**
 * Below this, the List opens first.
 *
 * A poster is 1,700px wide at least. On a phone the whiteboard shows a
 * postage stamp of it, and the useful thing on a small screen is the concept
 * list — which is also how a student finds the part they want before zooming
 * into it. Matches the CSS breakpoint in the stylesheet.
 */
const LIST_FIRST_WIDTH = 768;

/** A hit, and where on the poster it is. */
interface Hit {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

function flatten(items: readonly OutlineItem[], into: OutlineItem[] = []): OutlineItem[] {
  for (const item of items) {
    into.push(item);
    flatten(item.children, into);
  }
  return into;
}

export function RoadmapViewer({roadmap, lookAt: opensAt = null}: Props) {
  const t = useTranslations('roadmap');
  const stage = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const [camera, setCamera] = useState<Camera>({x: 0, y: 0, zoom: 0.4});
  const [panel, setPanel] = useState<'map' | 'list'>('map');
  const [isNarrow, setIsNarrow] = useState(false);
  const [query, setQuery] = useState('');
  const [focused, setFocused] = useState<string | null>(null);
  const searchBox = useRef<HTMLInputElement>(null);

  /** The whole poster in the window, however small that makes it. */
  const fit = useCallback(() => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    const zoom = Math.min(box.width / roadmap.width, box.height / roadmap.height);
    setCamera({
      zoom,
      x: (box.width - roadmap.width * zoom) / 2,
      y: (box.height - roadmap.height * zoom) / 2,
    });
  }, [roadmap.width, roadmap.height]);

  /**
   * The opening view: as wide as the window, starting at the top.
   *
   * Not "fit everything". A chapter poster is about one unit wide and four
   * and a half tall, so fitting all of it into a landscape window lands at
   * roughly 10% — a grey smear nobody can read, which is a poor first
   * impression of a roadmap. Fitting the width starts a student at the top
   * of the map at a size where the branch headings are legible, and the Fit
   * button is right there for the overview.
   */
  const fitWidth = useCallback(() => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    const zoom = box.width / roadmap.width;
    setCamera({zoom, x: 0, y: 0});
  }, [roadmap.width]);

  useEffect(() => {
    // A link from search wins over the default view; otherwise the whole
    // width, from the top.
    if (opensAt) lookAt({text: '', ...opensAt});
    else fitWidth();
    // Only on load: a student who then pans away keeps where they went.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitWidth]);

  /**
   * On a phone, open on the List.
   *
   * Decided after mount rather than during render: the server has no window
   * to measure, and guessing would make the first paint disagree with the
   * second. It only moves the tab on load — a student who then chooses Map
   * keeps it, including through a rotation.
   */
  useEffect(() => {
    const narrow = window.matchMedia(`(max-width: ${LIST_FIRST_WIDTH - 1}px)`);
    setIsNarrow(narrow.matches);
    if (narrow.matches) setPanel('list');

    const onChange = (event: MediaQueryListEvent) => setIsNarrow(event.matches);
    narrow.addEventListener('change', onChange);
    return () => narrow.removeEventListener('change', onChange);
  }, []);

  /** Puts a point of the poster in the middle of the window, at a given zoom. */
  const lookAt = useCallback((box: Hit, zoom?: number) => {
    const stageBox = stage.current?.getBoundingClientRect();
    if (!stageBox) return;
    setCamera((was) => {
      // Enough zoom to read it, but never a jump past what the student had.
      const next = zoom ?? Math.max(was.zoom, 0.9);
      return {
        zoom: next,
        x: stageBox.width / 2 - (box.x + box.w / 2) * next,
        y: stageBox.height / 2 - (box.y + box.h / 2) * next,
      };
    });
  }, []);

  /**
   * Pan and pinch.
   *
   * Every pointer currently down is tracked, because that is the only way to
   * tell the two gestures apart: one finger drags the poster, two pinch it.
   * Pointer capture rather than window listeners, so a finger that leaves the
   * element mid-gesture still reports and the gesture ends where the student
   * lifted rather than wherever it was last seen.
   *
   * The maths is the same for both, and it is the same as the wheel's: hold
   * the midpoint of the pointers still on the poster while the scale changes.
   * With one pointer the scale is 1, which is just a pan — so there is one
   * code path and no gesture mode to get stuck in.
   */
  const pointers = useRef(new Map<number, {x: number; y: number}>());
  const gesture = useRef<{x: number; y: number; spread: number} | null>(null);

  /** Where the fingers are, together: their midpoint and how far apart. */
  const centroid = () => {
    const points = [...pointers.current.values()];
    const x = points.reduce((sum, p) => sum + p.x, 0) / points.length;
    const y = points.reduce((sum, p) => sum + p.y, 0) / points.length;
    const spread =
      points.length < 2 ? 0 : Math.hypot(points[0]!.x - points[1]!.x, points[0]!.y - points[1]!.y);
    return {x, y, spread};
  };

  const onPointerDown = (event: React.PointerEvent) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    pointers.current.set(event.pointerId, {x: event.clientX, y: event.clientY});
    gesture.current = centroid();
    // Capture keeps a finger that slides off the element reporting to it.
    // It throws for a pointer the browser does not consider active, which is
    // every synthetic one — and a gesture that works is worth more than a
    // capture that does not.
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Nothing to do: the gesture still tracks through the usual bubbling.
    }
  };

  const onPointerMove = (event: React.PointerEvent) => {
    if (!pointers.current.has(event.pointerId)) return;
    pointers.current.set(event.pointerId, {x: event.clientX, y: event.clientY});

    const now = centroid();
    const before = gesture.current;
    gesture.current = now;
    if (!before) return;

    const box = stage.current?.getBoundingClientRect();
    if (!box) return;

    // Only a real two-finger pinch scales; a single pointer keeps the zoom.
    const scale = before.spread > 0 && now.spread > 0 ? now.spread / before.spread : 1;

    setCamera((was) => {
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, was.zoom * scale));
      const ratio = zoom / was.zoom;
      // The point under the fingers before the move must stay under them
      // after it: scale about the old midpoint, then follow its travel.
      const anchorX = before.x - box.left;
      const anchorY = before.y - box.top;
      return {
        zoom,
        x: anchorX - (anchorX - was.x) * ratio + (now.x - before.x),
        y: anchorY - (anchorY - was.y) * ratio + (now.y - before.y),
      };
    });
  };

  const endDrag = (event: React.PointerEvent) => {
    if (!pointers.current.delete(event.pointerId)) return;
    // Lifting one finger of two must not jump: the remaining finger becomes
    // the new reference rather than carrying the old midpoint forward.
    gesture.current = pointers.current.size > 0 ? centroid() : null;
    try {
      event.currentTarget.releasePointerCapture(event.pointerId);
    } catch {
      // It was never captured.
    }
  };

  /**
   * Scales the poster about a point, holding that point still.
   *
   * The one place zoom happens. Ctrl+wheel, a trackpad pinch, a Safari
   * gesture, the keyboard and the toolbar buttons all arrive here, so there
   * is one definition of what a zoom does and one clamp.
   *
   * A point outside the whiteboard — the keyboard, a wheel over the panel —
   * falls back to the middle of it, which is where somebody not pointing at
   * anything is looking.
   */
  const zoomAbout = useCallback((factor: number, clientX?: number, clientY?: number) => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;

    const inside =
      clientX !== undefined &&
      clientY !== undefined &&
      clientX >= box.left &&
      clientX <= box.right &&
      clientY >= box.top &&
      clientY <= box.bottom;

    const anchorX = inside ? clientX - box.left : box.width / 2;
    const anchorY = inside ? clientY - box.top : box.height / 2;

    setCamera((was) => {
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, was.zoom * factor));
      const ratio = zoom / was.zoom;
      return {
        zoom,
        x: anchorX - (anchorX - was.x) * ratio,
        y: anchorY - (anchorY - was.y) * ratio,
      };
    });
  }, []);

  /** Moves the poster under a plain scroll. */
  const panBy = useCallback((dx: number, dy: number) => {
    setCamera((was) => ({...was, x: was.x - dx, y: was.y - dy}));
  }, []);

  const zoomBy = (factor: number) => zoomAbout(factor);

  /**
   * Put focus on the whiteboard when the viewer opens.
   *
   * Without it the first Ctrl+ of a visit can land on the document with the
   * iframe focused, and the browser zooms the page instead. `preventScroll`
   * because focusing must not move the page under the poster.
   */
  useEffect(() => {
    sheet.current?.focus({preventScroll: true});
  }, []);

  /**
   * On a roadmap page, a zoom gesture zooms the **roadmap**, not the page.
   *
   * A poster is the content here. Enlarging the window around it — header,
   * sidebar, toolbar and all — is never what somebody pressing Ctrl+ wants,
   * and on a phone the browser's own pinch leaves a student looking at a
   * magnified toolbar with the map still too small to read.
   *
   * On `window` and only while a viewer is mounted. Browser zoom is an
   * accessibility feature and every other page in the app keeps it; this is
   * the one screen where the gesture means something else.
   *
   * It has to be `window`, and it has to be `passive: false`. The poster is
   * a cross-origin sandboxed iframe, so a wheel or a touch over it is the
   * iframe's event and never reaches a handler on our side of the frame —
   * which is why browser zoom happened there even with the overlay catching
   * pointers. A listener that cannot call `preventDefault` cannot stop it.
   */
  useEffect(() => {
    const onWheel = (event: WheelEvent) => {
      // Ctrl is the wheel-zoom convention; a trackpad pinch arrives as a
      // wheel with ctrlKey set, which is how Chrome and Edge report it.
      if (event.ctrlKey || event.metaKey) {
        event.preventDefault();
        zoomAbout(Math.exp(-event.deltaY * 0.01), event.clientX, event.clientY);
        return;
      }

      // A plain scroll over the whiteboard moves the poster. Elsewhere on
      // the page — the concept list — it scrolls as usual.
      const box = stage.current?.getBoundingClientRect();
      if (!box) return;
      const over =
        event.clientX >= box.left &&
        event.clientX <= box.right &&
        event.clientY >= box.top &&
        event.clientY <= box.bottom;
      if (!over) return;

      event.preventDefault();
      panBy(event.deltaX, event.deltaY);
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;

      if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        zoomAbout(1.3);
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        zoomAbout(1 / 1.3);
      } else if (event.key === '0') {
        event.preventDefault();
        fitWidth();
      }
    };

    /**
     * Safari's own pinch, which it reports as gesture events rather than as
     * a wheel. Without this the page zooms on a Mac trackpad and on iPad.
     */
    let gestureScale = 1;
    const onGestureStart = (event: Event) => {
      event.preventDefault();
      gestureScale = 1;
    };
    const onGestureChange = (event: Event) => {
      event.preventDefault();
      const {scale} = event as Event & {scale?: number};
      if (typeof scale !== 'number' || scale <= 0) return;
      zoomAbout(scale / gestureScale);
      gestureScale = scale;
    };

    window.addEventListener('wheel', onWheel, {passive: false});
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('gesturestart', onGestureStart as EventListener, {passive: false});
    window.addEventListener('gesturechange', onGestureChange as EventListener, {passive: false});

    return () => {
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('gesturestart', onGestureStart as EventListener);
      window.removeEventListener('gesturechange', onGestureChange as EventListener);
    };
  }, [zoomAbout, panBy, fitWidth]);

  const flat = useMemo(() => flatten(roadmap.outline), [roadmap.outline]);

  /**
   * Search runs over the concept list first, then every line on the poster.
   *
   * A student searching "onclick" wants the node called onclick, not the
   * sentence that mentions it — so list labels rank above body text, and an
   * exact label beats a label that merely contains the words.
   */
  const hits = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle.length < 2) return [];

    const scored: {hit: Hit; score: number; where: string}[] = [];

    for (const item of flat) {
      const label = item.label.toLowerCase();
      if (!label.includes(needle)) continue;
      scored.push({
        hit: {text: item.label, x: item.x, y: item.y, w: item.w, h: item.h},
        score: label === needle ? 0 : label.startsWith(needle) ? 1 : 2,
        where: t('inTheList'),
      });
    }

    const seen = new Set(scored.map((row) => row.hit.text.toLowerCase()));
    for (const line of roadmap.searchText) {
      const text = line.text.toLowerCase();
      if (!text.includes(needle) || seen.has(text)) continue;
      scored.push({
        hit: {text: line.text, x: line.x, y: line.y, w: line.w, h: line.h},
        score: 3,
        where: t('onThePoster'),
      });
    }

    return scored.sort((a, b) => a.score - b.score).slice(0, 40);
  }, [query, flat, roadmap.searchText, t]);

  // Ctrl/Cmd+K puts the cursor in the search box, wherever the student is.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPanel('list');
        searchBox.current?.focus();
        searchBox.current?.select();
      }
      if (event.key === 'Escape') setFocused(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const goTo = (item: OutlineItem) => {
    setFocused(item.id);
    lookAt({text: item.label, x: item.x, y: item.y, w: item.w, h: item.h});
  };

  const zoomPercent = Math.round(camera.zoom * 100);

  /**
   * Prints exactly what is on the whiteboard.
   *
   * The rectangle is worked out here, because only the client knows where
   * the student has panned to; the sheet is made on the server, because the
   * frame is cross-origin and nothing on this side can read its pixels.
   */
  const printThisView = () => {
    const box = stage.current?.getBoundingClientRect();
    if (!box) return;
    const region = {
      x: Math.max(0, -camera.x / camera.zoom),
      y: Math.max(0, -camera.y / camera.zoom),
      w: Math.min(box.width / camera.zoom, roadmap.width),
      h: Math.min(box.height / camera.zoom, roadmap.height),
    };
    const query = new URLSearchParams({
      x: String(Math.round(region.x)),
      y: String(Math.round(region.y)),
      w: String(Math.round(region.w)),
      h: String(Math.round(region.h)),
    });
    window.open(`/api/roadmaps/${roadmap.id}/print?${query}`, '_blank', 'noopener');
  };

  return (
    <section className={styles.viewer} aria-label={roadmap.title} data-testid="roadmap-viewer">
      <div className={styles.stageWrap}>
        <div
          ref={stage}
          className={styles.stage}
          data-testid="roadmap-stage"
          data-zoom={zoomPercent}
          data-camera={`${Math.round(camera.x)},${Math.round(camera.y)}`}
        >
          <div
            className={styles.canvas}
            style={{
              width: `${roadmap.width}px`,
              height: `${roadmap.height}px`,
              transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.zoom})`,
            }}
          >
            <iframe
              className={styles.frame}
              src={roadmap.frameUrl}
              title={roadmap.title}
              width={roadmap.width}
              height={roadmap.height}
              // Scripts only. Never allow-same-origin: with it the frame
              // could reach back into this document, which is the whole
              // reason the poster is on another origin (§6).
              sandbox="allow-scripts"
              referrerPolicy="no-referrer"
              loading="eager"
              // Out of the tab order: focus landing inside the frame would
              // send Ctrl+ to the frame, where we cannot stop it zooming.
              tabIndex={-1}
            />
            {/*
             * The sheet over the poster.
             *
             * It catches **everything**, not only drags, and that is the
             * change from the first design: the frame is cross-origin, so
             * any event that reaches it is gone, and "let clicks through
             * when not dragging" meant wheel and touch reached the frame and
             * zoomed the page (D-107). The posters are static — there is
             * nothing inside to click.
             *
             * It is also what holds keyboard focus, so Ctrl+ and Ctrl+0
             * arrive on our side.
             */}
            <div
              ref={sheet}
              className={styles.sheet}
              onPointerDown={onPointerDown}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              tabIndex={0}
              role="application"
              aria-label={t('canvas')}
            />
            {focusedBox(flat, focused) ? (
              <div
                className={styles.highlight}
                style={boxStyle(focusedBox(flat, focused)!)}
                role="presentation"
              />
            ) : null}
          </div>
        </div>

        <div className={styles.controls}>
          <Button
            variant="secondary"
            size={isNarrow ? 'lg' : 'sm'}
            label={t('zoomOut')}
            isIconOnly
            icon={<Minus size={16} />}
            onClick={() => zoomBy(1 / 1.3)}
          />
          <Text className={styles.zoomLabel} type="supporting">
            {zoomPercent}%
          </Text>
          <Button
            variant="secondary"
            size={isNarrow ? 'lg' : 'sm'}
            label={t('zoomIn')}
            isIconOnly
            icon={<Plus size={16} />}
            onClick={() => zoomBy(1.3)}
          />
          <Button variant="secondary" size="sm" label={t('fitWidth')} onClick={fitWidth} />
          <Button
            variant="secondary"
            size={isNarrow ? 'lg' : 'sm'}
            icon={<Maximize size={14} />}
            label={t('fit')}
            onClick={fit}
          />
        </div>
      </div>

      <aside className={styles.panel}>
        <div className={styles.actions}>
          <Button
            variant="primary"
            size={isNarrow ? 'lg' : 'sm'}
            icon={<Printer size={14} />}
            label={t('printThisView')}
            onClick={printThisView}
          />
          <Button
            variant="secondary"
            size={isNarrow ? 'lg' : 'sm'}
            label={t('printWhole')}
            onClick={() =>
              window.open(`/api/roadmaps/${roadmap.id}/file?as=print`, '_blank', 'noopener')
            }
          />
          <Button
            variant="secondary"
            size={isNarrow ? 'lg' : 'sm'}
            isIconOnly
            icon={<Download size={14} />}
            label={t('download')}
            onClick={() => {
              window.location.href = `/api/roadmaps/${roadmap.id}/file?as=download`;
            }}
          />
        </div>

        <SegmentedControl
          value={panel}
          onChange={(value) => setPanel(value as 'map' | 'list')}
          label={t('panel')}
        >
          <SegmentedControlItem value="map" label={t('map')} />
          <SegmentedControlItem value="list" label={t('list')} />
        </SegmentedControl>

        {panel === 'map' ? (
          <MiniMap roadmap={roadmap} camera={camera} stage={stage} onJump={lookAt} />
        ) : (
          <div className={styles.listPane}>
            <TextInput
              ref={searchBox}
              value={query}
              onChange={setQuery}
              placeholder={t('searchPlaceholder')}
              label={t('search')}
              isLabelHidden
              type="search"
            />
            {query.trim().length >= 2 ? (
              <ol className={styles.hits}>
                {hits.length === 0 ? (
                  <li className={styles.empty}>
                    <Text type="supporting">{t('noHits')}</Text>
                  </li>
                ) : null}
                {hits.map((row, index) => (
                  <li key={`${row.hit.text}-${index}`}>
                    <button type="button" className={styles.hit} onClick={() => lookAt(row.hit)}>
                      <span className={styles.hitText}>{row.hit.text}</span>
                      <span className={styles.hitWhere}>{row.where}</span>
                    </button>
                  </li>
                ))}
              </ol>
            ) : (
              <Outline items={roadmap.outline} focused={focused} onPick={goTo} />
            )}
          </div>
        )}
      </aside>
    </section>
  );
}

function boxStyle(box: Hit): React.CSSProperties {
  return {left: `${box.x}px`, top: `${box.y}px`, width: `${box.w}px`, height: `${box.h}px`};
}

function focusedBox(flat: readonly OutlineItem[], id: string | null): Hit | null {
  if (!id) return null;
  const item = flat.find((row) => row.id === id);
  return item ? {text: item.label, x: item.x, y: item.y, w: item.w, h: item.h} : null;
}

/** The concept list, as the poster nests it. Clicking moves the map. */
function Outline({
  items,
  focused,
  onPick,
}: {
  items: readonly OutlineItem[];
  focused: string | null;
  onPick: (item: OutlineItem) => void;
}) {
  return (
    <ul className={styles.outline}>
      {items.map((item) => (
        <li key={item.id}>
          <button
            type="button"
            className={styles.node}
            data-level={item.level}
            data-focused={item.id === focused ? 'true' : undefined}
            onClick={() => onPick(item)}
          >
            {item.label}
          </button>
          {item.children.length > 0 ? (
            <Outline items={item.children} focused={focused} onPick={onPick} />
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * The whole poster, small, with a box showing what is on screen.
 *
 * Drawn from the concept list rather than a picture of the poster: it is the
 * shape of the thing that matters at this size, and the boxes come free with
 * the outline we already have.
 */
function MiniMap({
  roadmap,
  camera,
  stage,
  onJump,
}: {
  roadmap: ViewerRoadmap;
  camera: Camera;
  stage: React.RefObject<HTMLDivElement | null>;
  onJump: (box: Hit, zoom?: number) => void;
}) {
  const box = stage.current?.getBoundingClientRect();
  const viewW = box ? box.width / camera.zoom : roadmap.width;
  const viewH = box ? box.height / camera.zoom : roadmap.height;
  const viewX = box ? -camera.x / camera.zoom : 0;
  const viewY = box ? -camera.y / camera.zoom : 0;

  return (
    <svg
      className={styles.minimap}
      viewBox={`0 0 ${roadmap.width} ${roadmap.height}`}
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label={roadmap.title}
      onClick={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const scale = Math.min(rect.width / roadmap.width, rect.height / roadmap.height);
        const offsetX = (rect.width - roadmap.width * scale) / 2;
        const offsetY = (rect.height - roadmap.height * scale) / 2;
        onJump(
          {
            text: '',
            x: (event.clientX - rect.left - offsetX) / scale,
            y: (event.clientY - rect.top - offsetY) / scale,
            w: 0,
            h: 0,
          },
          camera.zoom,
        );
      }}
    >
      <rect x={0} y={0} width={roadmap.width} height={roadmap.height} className={styles.mapPaper} />
      {flatten(roadmap.outline).map((item) => (
        <rect
          key={item.id}
          x={item.x}
          y={item.y}
          width={item.w}
          height={item.h}
          className={styles.mapNode}
          data-level={item.level}
        />
      ))}
      <rect
        x={viewX}
        y={viewY}
        width={viewW}
        height={viewH}
        className={styles.mapViewport}
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}
