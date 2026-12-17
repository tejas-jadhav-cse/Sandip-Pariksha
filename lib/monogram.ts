/**
 * Two letters standing in for a logo: "IT Practice" → "IP" (Phase 2 §G1.3).
 * Its own module so client components can use it without pulling in the
 * server-only branding lookup.
 */
export function monogram(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  const letters =
    words.length >= 2 ? `${words[0]![0]}${words[1]![0]}` : (words[0] ?? '?').slice(0, 2);
  return letters.toUpperCase();
}
