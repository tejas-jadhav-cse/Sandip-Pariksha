'use client';

import {useEffect, useState} from 'react';
import {Button} from '@astryxdesign/core/Button';
import {isStickyBarVisible} from '@landing/lib/sticky';

/**
 * Phones only (CSS, under 768 px): Sign in and Join exam stay at hand after
 * the hero, and step aside for the final call to action (D-167).
 */
export function StickyBar({
  heroId,
  ctaId,
  strings,
  signInHref,
  joinHref,
}: {
  heroId: string;
  ctaId: string;
  strings: {signIn: string; joinExam: string};
  signInHref: string;
  joinHref: string;
}) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const hero = document.getElementById(heroId);
    const cta = document.getElementById(ctaId);
    if (!hero || !cta) return;
    let frame = 0;
    const update = () => {
      frame = 0;
      setIsVisible(
        isStickyBarVisible({
          heroBottom: hero.getBoundingClientRect().bottom,
          ctaTop: cta.getBoundingClientRect().top,
          viewportHeight: window.innerHeight,
        }),
      );
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener('scroll', schedule, {passive: true});
    window.addEventListener('resize', schedule);
    return () => {
      window.removeEventListener('scroll', schedule);
      window.removeEventListener('resize', schedule);
      cancelAnimationFrame(frame);
    };
  }, [heroId, ctaId]);

  return (
    <aside
      className="lp-sticky-bar lp-touch"
      data-visible={isVisible ? '' : undefined}
      aria-hidden={!isVisible}
      inert={!isVisible}
      data-testid="sticky-bar"
    >
      <Button href={joinHref} label={strings.joinExam} variant="secondary" size="lg" width="100%" />
      <Button href={signInHref} label={strings.signIn} variant="primary" size="lg" width="100%" />
    </aside>
  );
}
