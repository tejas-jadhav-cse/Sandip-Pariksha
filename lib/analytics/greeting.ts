/**
 * Which greeting Home opens with (v2 §1.1), by the clock in Kolkata: morning
 * before 12:00, afternoon until 17:00, evening after that. The server's own
 * zone never matters — a VM in UTC would otherwise greet a student at 10 am
 * with "Good morning" until 5:30 in the afternoon.
 */
export type PartOfDay = 'morning' | 'afternoon' | 'evening';

export function partOfDay(now: Date = new Date()): PartOfDay {
  const hour = Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      hourCycle: 'h23',
    }).format(now),
  );
  if (hour < 12) return 'morning';
  if (hour < 17) return 'afternoon';
  return 'evening';
}
