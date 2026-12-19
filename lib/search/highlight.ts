/**
 * The searched words to pick out of a result (components/search/Highlight):
 * one case-blind pattern for the query's words of two letters or more,
 * longest first, taken literally. Pure.
 */
export function matcher(query: string): RegExp | null {
  const words = query
    .trim()
    .split(/\s+/)
    .filter((word) => word.length >= 2)
    .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
    .sort((a, b) => b.length - a.length);
  return words.length > 0 ? new RegExp(`(${words.join('|')})`, 'gi') : null;
}
