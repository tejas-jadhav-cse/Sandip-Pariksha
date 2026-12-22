/**
 * A small activity map, drawn from tokens (D-167). Decoration only: the
 * pattern is fixed, not anyone's data.
 */
const WEEKS = 14;
const DAYS = 7;

function level(week: number, day: number): 0 | 1 | 2 | 3 {
  // A fixed, natural-looking pattern: busier later in the term, quieter on Sundays.
  const n = (week * 7 + day * 13 + week * day) % 11;
  if (day === 6 && n % 3 !== 0) return 0;
  const ramp = week / WEEKS;
  if (n < 3 - ramp * 2) return 0;
  if (n < 6) return 1;
  if (n < 9) return 2;
  return 3;
}

export function ActivityMapArt({label}: {label: string}) {
  const cells = [];
  for (let week = 0; week < WEEKS; week++) {
    for (let day = 0; day < DAYS; day++) {
      cells.push(
        <span key={`${week}-${day}`} className="lp-map-cell" data-level={level(week, day)} />,
      );
    }
  }
  return (
    <span className="lp-map" role="img" aria-label={label}>
      {cells}
    </span>
  );
}
