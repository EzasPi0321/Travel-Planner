// Taking back an Auto-Plan after other things were done to the trip. Only what Auto-Plan itself moved goes back: a stop
// that you or a friend moved, added or removed since stays as it is now.
import type { ISODate, Trip } from '../types';
import { whereIs } from './trip';

/** The trip just before an Auto-Plan and just after it. */
export interface PlanRun { before: Trip; after: Trip }

export interface PlanUndo { trip: Trip; /** stops moved by hand since the plan, which stay where they are */ kept: number }

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

/** The trip with that Auto-Plan taken back, or null when there is nothing left to take back (or it is no longer safe). */
export function undoPlanRun(now: Trip, { before, after }: PlanRun): PlanUndo | null {
  // the days themselves changed since: "before" is about other dates
  if (now.start !== after.start || now.end !== after.end) return null;
  const known = new Set(now.places.map((p) => p.id));
  const moved = (id: string) => whereIs(now, id) !== whereIs(after, id);
  // planned again since (a friend did, in a group): these days are that plan's work, not this one's
  if (now.planned && now.places.some((p) => whereIs(after, p.id) && moved(p.id))) return null;
  // moved, added or put back since, or never part of that plan: it stays where it is now
  const stays = new Set(now.places.filter((p) => moved(p.id) || !whereIs(before, p.id)).map((p) => p.id));

  const back = (was: string[], ran: string[], is: string[]): string[] => {
    // the plan left this list alone and someone put it in another order since: that order stays
    if (sameList(was, ran) && is.length === was.length && is.every((id) => was.includes(id))) return is;
    const list = was.filter((id) => known.has(id) && !stays.has(id));
    // a stop that stays goes back in right after the stop it follows now
    is.forEach((id, i) => {
      if (!stays.has(id)) return;
      const prev = is.slice(0, i).reverse().find((x) => list.includes(x));
      list.splice(prev ? list.indexOf(prev) + 1 : 0, 0, id);
    });
    return list;
  };
  const dates = [...new Set([...Object.keys(before.days), ...Object.keys(now.days)])].sort() as ISODate[];
  const days = Object.fromEntries(dates.map((d) => [d, back(before.days[d] ?? [], after.days[d] ?? [], now.days[d] ?? [])]));
  const wishlist = back(before.wishlist, after.wishlist, now.wishlist);
  const unplaced = back(before.unplaced, after.unplaced, now.unplaced);
  const changes = dates.some((d) => !sameList(days[d], now.days[d] ?? [])) || !sameList(wishlist, now.wishlist) || !sameList(unplaced, now.unplaced);
  if (!changes) return null;

  const kept = now.places.filter((p) => whereIs(after, p.id) && moved(p.id)).length;
  const { before: _b, unplacedWhy: _w, ...rest } = now; void _b; void _w;
  return {
    kept,
    trip: {
      ...rest, days, wishlist, unplaced,
      weight: now.weight === after.weight ? before.weight : now.weight,
      planned: now.planned && before.planned,
      // it was itself a plan: that one can still be taken back
      ...(before.before ? { before: before.before } : {}),
      ...(before.unplacedWhy ? { unplacedWhy: before.unplacedWhy } : {}),
    },
  };
}

const sameDays = (a: Trip, b: Trip) => [...new Set([...Object.keys(a.days), ...Object.keys(b.days)])].every((d) => sameList(a.days[d] ?? [], b.days[d] ?? []));
/** An Auto-Plan that moved nothing at all, so there is nothing to save or take back. */
export const planChangedNothing = (before: Trip, after: Trip): boolean => sameDays(before, after) && !before.wishlist.length && sameList(before.unplaced, after.unplaced);

const stops = (n: number) => (n === 1 ? '1 stop' : `${n} stops`);

/** What an Auto-Plan did, in one line: how many stops are on days, and how many it could not fit. */
export function planRunText(after: Trip, before?: Trip): string {
  // say so when every day stayed as it was, not that it "put" stops where they already were
  if (before && sameDays(before, after)) return after.unplaced.length ? `Auto-plan kept your days as they are. ${stops(after.unplaced.length)} did not fit.` : 'Auto-plan found nothing to change. Your days stay as they are.';
  const on = Object.values(after.days).flat().length, out = after.unplaced.length;
  return `Auto-plan put ${stops(on)} on your days.${out ? ` ${stops(out)} did not fit.` : ' Everything fits.'}`;
}
