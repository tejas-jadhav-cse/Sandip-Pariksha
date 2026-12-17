/**
 * An academic year's label (spec §12.4 `/sa/years`): "2027-28" — four
 * digits, a dash, and the next year's last two. "2099-00" is accepted.
 */
export function isYearLabel(label: string): boolean {
  const match = /^(\d{4})-(\d{2})$/.exec(label);
  if (!match) return false;
  return (Number(match[1]) + 1) % 100 === Number(match[2]);
}
