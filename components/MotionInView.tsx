'use client';

import {useEffect} from 'react';

/**
 * Charts draw in when they scroll into view, once (D-156). Mounted once in
 * the root layout: every `[data-motion-inview]` element on the page, now or
 * added later, gets `data-inview` the first time it is on screen, and
 * motion.css holds its `[data-motion-draw]` animations paused until then.
 * Without IntersectionObserver everything is marked at once.
 */
export function MotionInView() {
  useEffect(() => {
    const mark = (el: Element) => el.setAttribute('data-inview', '');
    if (typeof IntersectionObserver === 'undefined') {
      document.querySelectorAll('[data-motion-inview]').forEach(mark);
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          mark(entry.target);
          io.unobserve(entry.target);
        }
      },
      {threshold: 0.2},
    );
    const watched = new WeakSet<Element>();
    const scan = () => {
      document.querySelectorAll('[data-motion-inview]:not([data-inview])').forEach((el) => {
        if (watched.has(el)) return;
        watched.add(el);
        io.observe(el);
      });
    };
    scan();
    let frame = 0;
    const mo = new MutationObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        scan();
      });
    });
    mo.observe(document.body, {childList: true, subtree: true});
    return () => {
      io.disconnect();
      mo.disconnect();
      cancelAnimationFrame(frame);
    };
  }, []);
  return null;
}
