/**
 * When the phone's bottom bar shows (D-167): once the hero has scrolled up
 * out of view, and not while the final call to action — which has the same
 * two buttons — is on screen.
 */
export function isStickyBarVisible(state: {
  heroBottom: number;
  ctaTop: number;
  viewportHeight: number;
}): boolean {
  const pastHero = state.heroBottom <= 0;
  const ctaInView = state.ctaTop < state.viewportHeight;
  return pastHero && !ctaInView;
}
