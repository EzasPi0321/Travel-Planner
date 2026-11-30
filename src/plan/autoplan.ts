// Smart Auto-Plan. Hard rules first (closed days, opening hours, ticket times, flights), then fewer minutes moving.
// The plan never drops a place silently: anything it cannot fit is returned with a reason.
import type { ISODate, LatLng, Place, Trip } from '../types';
import { toMin, tripDays } from '../dates';
import { crowKm, leg } from './geo';
import { closeMin, closedOn, dayEndpoints, dayWindow, openMin, simulateDay, type BasePoint, type Window } from './schedule';

export interface Unplaced { id: string; why: string }
export interface PlanResult { days: Record<ISODate, string[]>; unplaced: Unplaced[] }

/** Every place the user has, in the wishlist or on a day, once each. */
export function poolOf(t: Trip): string[] {
  const known = new Set(t.places.map((p) => p.id));
  const seen = new Set<string>(); const out: string[] = [];
  for (const id of [...Object.keys(t.days).sort().flatMap((d) => t.days[d]), ...t.wishlist, ...t.unplaced]) {
    if (known.has(id) && !seen.has(id)) { seen.add(id); out.push(id); }
  }
  return out;
}

function kmeans(pts: Place[], k: number, base?: LatLng): Place[][] {
  if (k <= 1) return [pts];
  const sorted = [...pts].sort((a, b) => a.id.localeCompare(b.id));
  // no start location: seed from the middle of the places instead
  if (!base) base = centroid(sorted);
  const seeds: LatLng[] = [sorted.reduce((f, p) => (crowKm(p, base) > crowKm(f, base) ? p : f), sorted[0])];
  while (seeds.length < k) {
    let best = sorted[0], bd = -1;
    for (const p of sorted) { const d = Math.min(...seeds.map((s) => crowKm(p, s))); if (d > bd) { bd = d; best = p; } }
    seeds.push(best);
  }
  let cs = seeds.map((s) => ({ lat: s.lat, lng: s.lng }));
  let asg: number[] = [];
  for (let it = 0; it < 25; it++) {
    asg = sorted.map((p) => cs.reduce((bi, c, i) => (crowKm(p, c) < crowKm(p, cs[bi]) ? i : bi), 0));
    cs = cs.map((c, i) => {
      const m = sorted.filter((_, j) => asg[j] === i);
      return m.length ? { lat: m.reduce((s, p) => s + p.lat, 0) / m.length, lng: m.reduce((s, p) => s + p.lng, 0) / m.length } : c;
    });
  }
  return cs.map((_, i) => sorted.filter((_, j) => asg[j] === i)).filter((g) => g.length);
}

const centroid = (ps: LatLng[]): LatLng => ({ lat: ps.reduce((s, p) => s + p.lat, 0) / ps.length, lng: ps.reduce((s, p) => s + p.lng, 0) / ps.length });

/** Which cluster goes on which day: fewest closed-day clashes, closest to that day's hotel endpoints and tickets, best fit for the time. */
function assign(groups: Place[][], days: ISODate[], windows: Record<ISODate, Window>, fixedOn: Record<ISODate, Place[]>, endpointsOf: (d: ISODate) => { start: BasePoint | null; end: BasePoint | null }): ISODate[] {
  const cost = (g: Place[], d: ISODate) => {
    const clash = g.filter((p) => closedOn(p, d)).length * 1000;
    const f = fixedOn[d] ?? [];
    const c = centroid(g);
    const ep = endpointsOf(d);
    const nearTicket = f.length ? crowKm(c, centroid(f)) * 10 : 0;
    const ends = [ep.start, ep.end].filter((x): x is BasePoint => !!x);
    const nearBase = ends.length ? Math.min(...ends.map((x) => crowKm(c, x))) * 4 : 0;
    const need = g.reduce((s, p) => s + p.dur + 25, 0) + f.reduce((s, p) => s + p.dur, 0);
    const room = windows[d].end - windows[d].start;
    return clash + nearTicket + nearBase + Math.max(0, need - room) / 6;
  };
  if (days.length <= 7) {
    let best: ISODate[] = [], bc = Infinity;
    const used = new Set<ISODate>();
    const pick: ISODate[] = [];
    const go = (i: number, c: number) => {
      if (c >= bc) return;
      if (i === groups.length) { bc = c; best = [...pick]; return; }
      for (const d of days) if (!used.has(d)) { used.add(d); pick.push(d); go(i + 1, c + cost(groups[i], d)); pick.pop(); used.delete(d); }
    };
    go(0, 0);
    return best;
  }
  const free = new Set(days);
  return groups.map((g) => { const d = [...free].reduce((b, x) => (cost(g, x) < cost(g, b) ? x : b)); free.delete(d); return d; });
}

/** Fill one day in time order, choosing the next stop that keeps every rule and costs the least time. */
export function buildDay(date: ISODate, cands: Place[], base: LatLng | null, w: Window, weight: 0 | 1 | 2, endBase: LatLng | null = base): { order: Place[]; left: Place[] } {
  const rest = [...cands].sort((a, b) => a.id.localeCompare(b.id));
  const order: Place[] = [];
  let t = w.start, at: LatLng | null = base;
  const fixedTime = (p: Place) => (p.fixed && p.fixed.date === date ? toMin(p.fixed.time) : null);
  for (;;) {
    let best: Place | null = null, bs = Infinity, bEnd = 0;
    for (const p of rest) {
      if (closedOn(p, date)) continue;
      const ft = fixedTime(p);
      if (p.fixed && ft === null) continue;
      if (ft !== null && ft < openMin(p)) continue;
      const arrive = t + (at ? leg(at, p, weight).min : 0);
      if (ft !== null && arrive > ft) continue;
      const start = ft !== null ? ft : Math.max(arrive, openMin(p));
      const end = start + p.dur;
      if (end > closeMin(p)) continue;
      if (end + (endBase ? leg(p, endBase, weight).min : 0) > w.end) continue;
      // keep every later ticket reachable
      if (rest.some((f) => f !== p && fixedTime(f) !== null && end + leg(p, f, weight).min > fixedTime(f)!)) continue;
      let score = start - t;
      if (p.morning && start < 11 * 60) score -= 45;
      if (p.meal === 'dinner' && start < 17 * 60) score += 240;
      if (p.meal === 'lunch' && start >= 11 * 60 && start <= 13 * 60 + 30) score -= 20;
      if (score < bs || (score === bs && best && p.id < best.id)) { best = p; bs = score; bEnd = end; }
    }
    if (!best) break;
    order.push(best); rest.splice(rest.indexOf(best), 1); t = bEnd; at = best;
  }
  return { order: improve(date, order, base, w, weight, endBase), left: rest };
}

/** 2-opt on the free stretches: reverse a run of stops when that moves less and still keeps every rule. */
function improve(date: ISODate, order: Place[], base: LatLng | null, w: Window, weight: 0 | 1 | 2, endBase: LatLng | null = base): Place[] {
  let cur = order, cost = simulateDay(date, cur, base, w, weight, false, endBase).moveMin;
  for (let pass = 0; pass < 3; pass++) {
    let better = false;
    for (let i = 0; i < cur.length - 1; i++) for (let j = i + 1; j < cur.length; j++) {
      const next = [...cur.slice(0, i), ...cur.slice(i, j + 1).reverse(), ...cur.slice(j + 1)];
      const s = simulateDay(date, next, base, w, weight, false, endBase);
      if (s.ok && s.moveMin < cost) { cur = next; cost = s.moveMin; better = true; }
    }
    if (!better) break;
  }
  return cur;
}

export function autoPlan(t: Trip, weight: 0 | 1 | 2 = t.weight): PlanResult {
  const dates = tripDays(t.start, t.end);
  const places = new Map(t.places.map((p) => [p.id, p]));
  const pool = poolOf(t).map((id) => places.get(id)!);
  const windows: Record<ISODate, Window> = Object.fromEntries(dates.map((d) => [d, dayWindow(d, t.bookings)]));
  const usable = dates.filter((d) => windows[d].end - windows[d].start >= 60);
  const days: Record<ISODate, string[]> = Object.fromEntries(dates.map((d) => [d, []]));
  const unplaced: Unplaced[] = [];
  if (!usable.length) return { days, unplaced: pool.map((p) => ({ id: p.id, why: 'No free time in these dates. Add a day.' })) };

  const fixedOn: Record<ISODate, Place[]> = {};
  const free: Place[] = [];
  for (const p of pool) {
    if (!p.fixed) { free.push(p); continue; }
    if (!usable.includes(p.fixed.date)) unplaced.push({ id: p.id, why: dates.includes(p.fixed.date) ? 'Your ticket day has no free time (flight that day).' : 'Your ticket date is outside the trip dates.' });
    else (fixedOn[p.fixed.date] ??= []).push(p);
  }

  const endpointsOf = (d: ISODate) => dayEndpoints(t, d);
  const groups = free.length ? kmeans(free, Math.min(usable.length, free.length), t.base) : [];
  const dayOf = free.length ? assign(groups, usable, windows, fixedOn, endpointsOf) : [];
  const cands: Record<ISODate, Place[]> = Object.fromEntries(usable.map((d) => [d, [...(fixedOn[d] ?? [])]]));
  groups.forEach((g, i) => cands[dayOf[i]].push(...g));

  let left: Place[] = [];
  for (const d of usable) {
    const ep = endpointsOf(d);
    const r = buildDay(d, cands[d], ep.start, windows[d], weight, ep.end);
    days[d] = r.order.map((p) => p.id); left.push(...r.left);
  }
  // second chance: try each leftover on the emptiest day where it still fits without pushing anything out
  left = left.sort((a, b) => a.id.localeCompare(b.id));
  for (const p of left) {
    const tryDays = [...usable].sort((a, b) => days[a].length - days[b].length || a.localeCompare(b));
    let placed = false;
    for (const d of tryDays) {
      const now = days[d].map((id) => places.get(id)!);
      const ep = endpointsOf(d);
      const r = buildDay(d, [...now, p], ep.start, windows[d], weight, ep.end);
      if (r.left.length === 0) { days[d] = r.order.map((x) => x.id); placed = true; break; }
    }
    if (!placed) unplaced.push({ id: p.id, why: whyNot(p, usable, windows, endpointsOf, weight) });
  }
  fillGaps(days, usable, places, windows, endpointsOf, weight);
  return { days, unplaced };
}

/** A wait this long (for an evening place to open, say) is dead time nobody would stand around for. */
export const LONG_WAIT = 60;

const waitOf = (d: ISODate, ids: string[], places: Map<string, Place>, w: Window, ep: { start: BasePoint | null; end: BasePoint | null }, weight: 0 | 1 | 2) =>
  simulateDay(d, ids.map((id) => places.get(id)!), ep.start, w, weight, false, ep.end).rows.reduce((s, r) => s + r.wait, 0);

/** Fill long waits: pull a stop from another day into a day that would otherwise stand around for an hour or more,
 *  when that cuts the waiting by more than it adds in travel, and both days still keep every rule. */
function fillGaps(days: Record<ISODate, string[]>, usable: ISODate[], places: Map<string, Place>, windows: Record<ISODate, Window>, endpointsOf: (d: ISODate) => { start: BasePoint | null; end: BasePoint | null }, weight: 0 | 1 | 2) {
  const sim = (d: ISODate, ids: string[]) => { const ep = endpointsOf(d); return simulateDay(d, ids.map((id) => places.get(id)!), ep.start, windows[d], weight, false, ep.end); };
  for (let round = 0; round < 12; round++) {
    let moved = false;
    for (const gappy of usable.filter((d) => sim(d, days[d]).rows.some((r) => r.wait >= LONG_WAIT))) {
      if (fillOne(gappy)) { moved = true; break; }
    }
    if (!moved) return;
  }
  function fillOne(gappy: ISODate): boolean {
    const ep = endpointsOf(gappy);
    const before = sim(gappy, days[gappy]);
    const wait0 = waitOf(gappy, days[gappy], places, windows[gappy], ep, weight);
    let best: { from: ISODate; id: string; to: string[]; gain: number } | null = null;
    for (const from of usable) {
      if (from === gappy || days[from].length < 2) continue;
      for (const id of days[from]) {
        const p = places.get(id)!;
        if (p.fixed) continue;
        const rest = days[from].filter((x) => x !== id);
        const donor0 = sim(from, days[from]), donor1 = sim(from, rest);
        if (!donor1.ok) continue;
        const r = buildDay(gappy, [...days[gappy].map((x) => places.get(x)!), p], ep.start, windows[gappy], weight, ep.end);
        if (r.left.length) continue;
        const to = r.order.map((x) => x.id);
        const s1 = sim(gappy, to);
        if (!s1.ok) continue;
        const waitCut = wait0 - waitOf(gappy, to, places, windows[gappy], ep, weight);
        const fromWait = waitOf(from, rest, places, windows[from], endpointsOf(from), weight) - waitOf(from, days[from], places, windows[from], endpointsOf(from), weight);
        const moreTravel = (s1.moveMin - before.moveMin) + (donor1.moveMin - donor0.moveMin);
        const gain = waitCut - fromWait - moreTravel;
        if (gain >= 30 && (!best || gain > best.gain)) best = { from, id, to, gain };
      }
    }
    if (!best) return false;
    days[best.from] = days[best.from].filter((x) => x !== best!.id);
    days[gappy] = best.to;
    return true;
  }
}

function whyNot(p: Place, usable: ISODate[], windows: Record<ISODate, Window>, endpointsOf: (d: ISODate) => { start: BasePoint | null; end: BasePoint | null }, weight: 0 | 1 | 2): string {
  if (p.fixed) {
    const d = p.fixed.date;
    const ft = toMin(p.fixed.time);
    if (!usable.includes(d)) return 'Your ticket date has no free time.';
    if (closedOn(p, d)) return 'Closed on the day of your ticket.';
    if (ft < openMin(p)) return 'Your ticket time is before it opens.';
    if (ft + p.dur > closeMin(p)) return 'Closes before your ticket visit finishes.';
    const ep = endpointsOf(d);
    if (windows[d].start + (ep.start ? leg(ep.start, p, weight).min : 0) > ft) return 'Too early for that day after your flight.';
    if (ft + p.dur + (ep.end ? leg(p, ep.end, weight).min : 0) > windows[d].end) return 'Your ticket finishes too late for that day.';
    return 'Cannot reach the ticket time from the rest of that day.';
  }
  if (usable.every((d) => { const ep = endpointsOf(d); return (ep.start ? leg(ep.start, p, weight).min : 0) + p.dur + (ep.end ? leg(p, ep.end, weight).min : 0) > windows[d].end - windows[d].start; })) {
    return 'Too far from your hotel for those days.';
  }
  if (usable.every((d) => closedOn(p, d))) return 'Closed on every free day of the trip.';
  if (usable.every((d) => Math.min(closeMin(p), windows[d].end) - Math.max(openMin(p), windows[d].start) < p.dur)) return 'Its opening hours never overlap your free time.';
  return 'No time left on any day. Add a day or remove a stop.';
}

export interface Violation { id?: string; date?: ISODate; rule: string }

/** The checker behind the must-not-break properties: any plan, auto or manual, can be checked against it. */
export function checkPlan(t: Trip, r: PlanResult, weight: 0 | 1 | 2 = t.weight): Violation[] {
  const out: Violation[] = [];
  const dates = new Set(tripDays(t.start, t.end));
  const places = new Map(t.places.map((p) => [p.id, p]));
  const seen = new Map<string, number>();
  for (const [d, ids] of Object.entries(r.days)) {
    if (!dates.has(d) && ids.length) out.push({ date: d, rule: 'day outside the trip' });
    for (const id of ids) seen.set(id, (seen.get(id) ?? 0) + 1);
    const ep = dayEndpoints(t, d);
    const sim = simulateDay(d, ids.map((id) => places.get(id)!).filter(Boolean), ep.start, dayWindow(d, t.bookings), weight, false, ep.end);
    for (const row of sim.rows) for (const pr of row.problems) out.push({ id: row.place.id, date: d, rule: pr });
    let last = -1;
    for (const row of sim.rows) { if (row.start < last) out.push({ id: row.place.id, date: d, rule: 'time went backwards' }); last = row.end; }
    const legs = sim.rows.reduce((s, x) => s + x.leg.min, 0) + (sim.back?.min ?? 0);
    if (legs !== sim.moveMin) out.push({ date: d, rule: 'moving time is not the sum of legs' });
  }
  for (const u of r.unplaced) seen.set(u.id, (seen.get(u.id) ?? 0) + 1);
  for (const id of poolOf(t)) { const n = seen.get(id) ?? 0; if (n !== 1) out.push({ id, rule: n ? `placed ${n} times` : 'lost' }); }
  for (const id of seen.keys()) if (!places.has(id)) out.push({ id, rule: 'unknown place' });
  return out;
}

/** Apply a plan result to the trip. Bookings are never touched. */
export function applyPlan(t: Trip, r: PlanResult, weight: 0 | 1 | 2): Trip {
  const before = t.planned && t.before ? t.before : { days: t.days, wishlist: t.wishlist, unplaced: t.unplaced };
  return { ...t, days: r.days, wishlist: [], unplaced: r.unplaced.map((u) => u.id), weight, planned: true, before };
}
