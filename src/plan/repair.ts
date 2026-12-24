// Fixing a day that someone built by hand. Their order means something the distances do not show (drop the bags, then
// lunch, then the beach), so it is changed as little as it takes, never rebuilt from scratch.
import type { ISODate, Place } from '../types';
import { ALERTS, isLunchStop, nightPlace, troubled, type DaySim, type Row } from './schedule';

/** Works out the day for these stops in this order. */
export type SimDay = (ps: Place[]) => DaySim;

/** A stop that breaks a rule where it is. */
export const broken = (r: Row): boolean => r.problems.some((x) => !ALERTS.has(x));

/** At a silly hour: a meal well outside its time, or a stop with no set time that runs late into the night. */
function odd(r: Row, date: ISODate): boolean {
  if (r.place.fixed?.date === date) return false;
  const h = r.start / 60, name = r.place.name.trim();
  if (r.place.meal === 'lunch' || isLunchStop(r.place)) return h < 10.5 || h > 15;
  if (r.place.meal === 'dinner' || /^dinner\b/i.test(name)) return h < 16.5 || h >= 22;
  if (/^breakfast\b/i.test(name)) return h > 11;
  return r.end > 23 * 60 && !nightPlace(r.place);
}

/** How bad a day is, worst first: tickets missed, stops in trouble, stops at silly hours, minutes travelling. */
export function dayCost(sim: DaySim): number[] {
  const { rows, date } = sim;
  return [
    rows.filter((r) => broken(r) && r.place.fixed?.date === date).length,
    rows.filter(troubled(date)).length,
    rows.filter((r) => odd(r, date)).length,
    sim.moveMin,
  ];
}
/** Below zero when `a` is better. Only the first `upTo` parts count. */
export function compareCost(a: number[], b: number[], upTo = a.length): number {
  for (let i = 0; i < upTo; i++) if (a[i] !== b[i]) return a[i] - b[i];
  return 0;
}

/** Whether a new order is worth disturbing the old one for: fewer stops in trouble, and no meal or visit pushed to a
 *  silly hour to get there, unless that saves a ticket. */
export const worthIt = (next: number[], now: number[]): boolean => compareCost(next, now, 2) < 0 && (next[0] < now[0] || next[2] <= now[2]);

/** Move one stop at a time, whichever helps most, until nothing helps. A move that only saves travel or tidies up is never made: a
 *  day that works comes back as it was. The first `from` stops (already done today) keep their place. */
export function repairOrder(ps: Place[], sim: SimDay, from = 0): Place[] {
  let cur = ps, cost = dayCost(sim(cur));
  for (let pass = 0; pass < ps.length && (cost[0] || cost[1]); pass++) {
    let best: Place[] | null = null, low = cost;
    for (let i = from; i < cur.length; i++) for (let j = from; j < cur.length; j++) {
      if (i === j) continue;
      const next = cur.filter((_, k) => k !== i); next.splice(j, 0, cur[i]);
      const c = dayCost(sim(next));
      if (worthIt(c, cost) && compareCost(c, low) < 0) { best = next; low = c; }
    }
    if (!best) break;
    cur = best; cost = low;
  }
  return cur;
}

/** The best gap for a new stop between the ones already there, or null when it does not fit without spoiling the day.
 *  `late`: it may run past the usual end of the day (a ticket, a stop placed by hand, a night place). */
export function insertStop(ps: Place[], p: Place, sim: SimDay, late: boolean): Place[] | null {
  const was = sim(ps), cost = dayCost(was);
  let best: Place[] | null = null, low = Infinity;
  for (let i = 0; i <= ps.length; i++) {
    const next = [...ps.slice(0, i), p, ...ps.slice(i)], s = sim(next);
    if (!s.ok || compareCost(dayCost(s), cost, 3) > 0) continue;
    if (!late && s.backAt > Math.max(s.window.end, was.backAt)) continue;
    if (s.moveMin < low) { best = next; low = s.moveMin; }
  }
  return best;
}

/** The stops of a hand-built day that can stay on it: its own order, repaired if it has to be, and only when even that
 *  breaks a rule (closed, a ticket out of reach, a flight), the fewest stops taken off. */
export function keepDay(ps: Place[], sim: SimDay): { order: Place[]; left: Place[] } {
  let order = ps; const left: Place[] = [];
  if (!sim(order).ok) order = repairOrder(order, sim);
  for (let s = sim(order); !s.ok; s = sim(order)) {
    const badness = (x: DaySim) => [x.rows.filter((r) => broken(r) && r.place.fixed?.date === x.date).length, x.rows.filter(broken).length];
    // whichever leaves the best day; between equals, the one in trouble goes, and a ticket last
    const out = s.rows.map((r) => ({ r, c: [...badness(sim(order.filter((p) => p.id !== r.place.id))), r.place.fixed ? 1 : 0, broken(r) ? 0 : 1] }))
      .sort((a, b) => compareCost(a.c, b.c))[0].r.place;
    order = order.filter((p) => p.id !== out.id);
    left.push(ps.find((p) => p.id === out.id)!);
  }
  return { order, left };
}
