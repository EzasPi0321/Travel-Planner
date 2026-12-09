// Which days a stop's "move" menu lists first. A 25-day trip made the menu a long scroll on a
// phone, so the menu shows the days next to the stop's day and the days in the stop's city, at
// most `max` of them, and puts every other day under "Other days".
import type { ISODate } from '../types';

export function moveTargets(
  days: ISODate[],
  here: ISODate | 'wish',
  cityOf: (d: ISODate) => string | undefined,
  city: string | undefined,
  max = 6,
): { near: ISODate[]; rest: ISODate[] } {
  if (days.length <= max + 1) return { near: days, rest: [] };
  const at = here === 'wish' ? -1 : days.indexOf(here);
  const picked = days
    .map((d, i) => ({ d, i, gap: at < 0 ? i : Math.abs(i - at) }))
    .filter(({ d, gap }) => d !== here && ((at >= 0 && gap === 1) ||(!!city && cityOf(d) === city)))
    .sort((a, b) => a.gap - b.gap || a.i - b.i)
    .slice(0, max);
  // a stop on the wishlist whose city has no day yet still gets somewhere to go
  const near = picked.length ? picked.map((p) => p.d) : days.slice(0, max);
  const set = new Set(near);
  return { near: days.filter((d) => set.has(d)), rest: days.filter((d) => !set.has(d) && d !== here) };
}
