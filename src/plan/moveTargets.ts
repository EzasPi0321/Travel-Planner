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
  today?: ISODate,
): { near: ISODate[]; rest: ISODate[] } {
  // during the trip, the days already lived are no place to move a stop to: they go last, under "Other days"
  if (today && days.some((d) => d < today) && days.some((d) => d >= today)) {
    const r = moveTargets(days.filter((d) => d >= today), here, cityOf, city, max);
    return { near: r.near, rest: [...r.rest, ...days.filter((d) => d < today && d !== here)] };
  }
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
