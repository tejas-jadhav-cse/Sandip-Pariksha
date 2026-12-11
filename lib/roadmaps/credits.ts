import type {Box, SearchLine} from './outline';
import {CREDITS_BAND, CREDIT_PATTERNS} from './outline-config';

/**
 * The credits strip, found again from the stored lines (R-1).
 *
 * The extractor works this out while the page is open, inside the browser,
 * where it cannot import anything. Printing a region needs the same answer
 * later, from the database — so this is the server-side copy, and it reads
 * the **same** patterns and the same band height from the config, because two
 * definitions of "the credits" is one too many.
 *
 * Anchored to the foot of the poster, not unioned over the whole page: the
 * same words appear in the body — Chapter 1 cites ebalbharati.in a sixth of
 * the way down — and taking that as part of the credits crops three quarters
 * of the map onto every sheet. It did, once.
 */
export function creditsBoxFrom(lines: readonly SearchLine[]): Box | null {
  const credits = lines.filter((line) =>
    CREDIT_PATTERNS.some((pattern) => pattern.test(line.text)),
  );
  if (credits.length === 0) return null;

  const foot = Math.max(...credits.map((line) => line.y + line.h));
  const band = credits.filter((line) => line.y + line.h >= foot - CREDITS_BAND);

  const left = Math.min(...band.map((line) => line.x));
  const top = Math.min(...band.map((line) => line.y));
  const right = Math.max(...band.map((line) => line.x + line.w));

  return {x: left, y: top, w: right - left, h: foot - top};
}

/** The same, from whatever `RoadmapAsset.searchText` happens to hold. */
export function creditsBoxFromJson(searchText: unknown): Box | null {
  if (!Array.isArray(searchText)) return null;
  return creditsBoxFrom(searchText as SearchLine[]);
}
